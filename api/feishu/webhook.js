/**
 * Vercel Serverless Function
 * Path: /api/feishu/webhook
 *
 * Supports:
 * - Feishu event subscription challenge
 * - im.message.receive_v1: reply with OpenAI summary
 * - If message includes "写成飞书文档" / "写入飞书文档": create a doc and reply with link
 *
 * Notes:
 * - This version assumes Feishu "event encryption" is OFF. If you enable encryption later,
 *   we will add decrypt/verify code (keep it simple first).
 */

const FEISHU_APP_ID = process.env.FEISHU_APP_ID;
const FEISHU_APP_SECRET = process.env.FEISHU_APP_SECRET;
const FEISHU_VERIFICATION_TOKEN = process.env.FEISHU_VERIFICATION_TOKEN;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4.1-mini";

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return { _raw: raw };
  }
}

async function getTenantAccessToken() {
  if (!FEISHU_APP_ID || !FEISHU_APP_SECRET) {
    throw new Error("Missing FEISHU_APP_ID/FEISHU_APP_SECRET");
  }
  const resp = await fetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      app_id: FEISHU_APP_ID,
      app_secret: FEISHU_APP_SECRET
    })
  });
  const data = await resp.json();
  if (data.code !== 0) throw new Error(`Feishu token error: ${data.code} ${data.msg}`);
  return data.tenant_access_token;
}

async function sendTextMessage({ token, chatId, text }) {
  const resp = await fetch(
    `https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        receive_id: chatId,
        msg_type: "text",
        content: JSON.stringify({ text })
      })
    }
  );
  const data = await resp.json();
  if (data.code !== 0) throw new Error(`Feishu send msg error: ${data.code} ${data.msg}`);
  return data;
}

async function createDocx({ token, title }) {
  const resp = await fetch("https://open.feishu.cn/open-apis/docx/v1/documents", {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      title: title || "AI生成文档",
      folder_token: ""
    })
  });
  const data = await resp.json();
  if (data.code !== 0) throw new Error(`Feishu create doc error: ${data.code} ${data.msg}`);
  return data.data.document;
}

async function writeDocxText({ token, documentId, text }) {
  // Simplest approach: insert plain text paragraph blocks at document start.
  // Docs API needs a "block_id" to insert before/after. We'll fetch root blocks first.
  const rootResp = await fetch(`https://open.feishu.cn/open-apis/docx/v1/documents/${documentId}/blocks`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` }
  });
  const rootData = await rootResp.json();
  if (rootData.code !== 0) throw new Error(`Feishu list blocks error: ${rootData.code} ${rootData.msg}`);
  const children = rootData.data?.items || [];
  const firstBlockId = children[0]?.block_id;
  if (!firstBlockId) {
    // Document empty; we still try insert with document root block id if present
    throw new Error("Cannot find a block to insert into (doc blocks empty).");
  }

  const lines = String(text || "").split("\n").filter(Boolean).slice(0, 120);
  const blocks = lines.map((line) => ({
    block_type: 2, // paragraph
    paragraph: {
      elements: [
        {
          text_run: {
            content: line
          }
        }
      ]
    }
  }));

  const insertResp = await fetch(
    `https://open.feishu.cn/open-apis/docx/v1/documents/${documentId}/blocks/${firstBlockId}/children`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ children: blocks })
    }
  );
  const insertData = await insertResp.json();
  if (insertData.code !== 0) throw new Error(`Feishu write doc error: ${insertData.code} ${insertData.msg}`);
  return insertData;
}

async function openaiChat({ userText }) {
  if (!OPENAI_API_KEY) throw new Error("Missing OPENAI_API_KEY");
  const system = `你是一个飞书群里的AI同事。你的输出要短、可执行、像有经验的业务助理。`;
  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      temperature: 0.2,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userText }
      ]
    })
  });
  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error("OpenAI empty response");
  return content.trim();
}

function extractTextFromEvent(event) {
  // For message.receive_v1, text is in event.message.content (JSON string) like {"text":"..."}
  try {
    const content = JSON.parse(event.message?.content || "{}");
    return content.text || "";
  } catch {
    return "";
  }
}

function shouldWriteDoc(text) {
  const t = String(text || "");
  return t.includes("写成飞书文档") || t.includes("写入飞书文档") || t.includes("写成文档") || t.includes("写文档");
}

export default async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "POST only" });

  const body = await readBody(req);

  // 1) Feishu URL verification challenge
  if (body?.type === "url_verification" && body?.challenge) {
    if (FEISHU_VERIFICATION_TOKEN && body.token && body.token !== FEISHU_VERIFICATION_TOKEN) {
      return json(res, 403, { ok: false, error: "Bad verification token" });
    }
    return json(res, 200, { challenge: body.challenge });
  }

  // 2) Event callback
  const header = body?.header || {};
  const event = body?.event || {};

  // Token validation (simple; encryption/signature not handled in MVP)
  if (FEISHU_VERIFICATION_TOKEN && body?.token && body.token !== FEISHU_VERIFICATION_TOKEN) {
    return json(res, 403, { ok: false, error: "Bad event token" });
  }

  if (header.event_type !== "im.message.receive_v1") {
    return json(res, 200, { ok: true, ignored: true, event_type: header.event_type || null });
  }

  // Ignore messages from bots (avoid loops)
  if (event.sender?.sender_type === "bot") return json(res, 200, { ok: true, ignored: "bot" });

  const chatId = event.message?.chat_id;
  const text = extractTextFromEvent(event).trim();
  if (!chatId || !text) return json(res, 200, { ok: true, ignored: "no text/chat" });

  // Quick ack to Feishu (avoid timeout). We'll do async-like but still within function.
  // (Feishu supports 3s-5s timeouts; keep it short.)
  try {
    const token = await getTenantAccessToken();
    const answer = await openaiChat({ userText: text });

    if (shouldWriteDoc(text)) {
      const doc = await createDocx({ token, title: "AI生成交付文档" });
      try {
        await writeDocxText({ token, documentId: doc.document_id, text: answer });
      } catch (e) {
        // If doc write fails, still return link
      }
      const docUrl = `https://open.feishu.cn/document/${doc.document_id}`;
      await sendTextMessage({
        token,
        chatId,
        text: `已生成文档：${docUrl}\n\n（如果文档内容为空：通常是文档写入权限未开或block接口限制；先把链接用起来，后面我再帮你修写入。）`
      });
    } else {
      await sendTextMessage({ token, chatId, text: answer });
    }

    return json(res, 200, { ok: true });
  } catch (err) {
    // Send error to group if possible
    try {
      const token = await getTenantAccessToken();
      await sendTextMessage({
        token,
        chatId: event.message?.chat_id,
        text: `机器人出错：${String(err?.message || err)}`
      });
    } catch {
      // ignore
    }
    return json(res, 200, { ok: false, error: String(err?.message || err) });
  }
}

