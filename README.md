# 飞书机器人 + OpenAI（Vercel版）最短跑通指南

目标（今晚先跑通这两个）：
1. 在飞书群里 @机器人：机器人用 OpenAI 回复总结/行动项（A）
2. 机器人把结果写成飞书文档并回链接（B）

> 你是个人版飞书：通常不需要管理员审批，但仍需要在飞书开放平台创建应用并开权限。

---

## 一、你需要准备什么

1) 一个 Vercel 账号（用 GitHub 登录最省事）  
2) 飞书开放平台账号（创建一个“企业自建应用”/“自建应用”）  
3) OpenAI API Key

---

## 二、在飞书开放平台创建应用（一步一步来）

### 1）创建应用
- 进入飞书开放平台 → 控制台 → 创建应用
- 应用类型选“企业自建应用/自建应用”（个人也能创建）

### 2）拿到 4 个关键参数（后面要填到 Vercel）
- `APP_ID`
- `APP_SECRET`
- `VERIFICATION_TOKEN`（事件订阅里有）
- `ENCRYPT_KEY`（如果你没开“加密”，可以先不填；后面再开）

### 3）开权限（先开最少）
先开这些（A 阶段必需）：
- 读取消息事件（接收群消息）
- 发送消息（回复）

再开这些（B 阶段：写文档必需）：
- 创建/编辑云文档（docx）

> 飞书权限名称在后台可能不是完全一样，但关键词一般是“消息 / im / docx / 文档”。

### 4）把机器人拉进群
- 在应用里启用“机器人”
- 建一个测试群：`CC-测试`
- 把机器人拉进群

---

## 三、把代码部署到 Vercel（最省事）

### 方式A：你会GitHub（推荐）
1. 把 `feishu_openai_bot/` 这个文件夹推到你的 GitHub 仓库（或我也可以在你当前仓库里直接用）
2. Vercel → New Project → Import 你的仓库
3. Framework 选 “Other”（默认即可）

### 方式B：你不想管Git
你也可以在 Vercel 里新建项目后，把这几个文件手动上传（不推荐，但也能跑通）。

---

## 四、在 Vercel 配环境变量（复制粘贴）

在 Vercel 项目 → Settings → Environment Variables，添加：

- `FEISHU_APP_ID` = 你的 `APP_ID`
- `FEISHU_APP_SECRET` = 你的 `APP_SECRET`
- `FEISHU_VERIFICATION_TOKEN` = 你的 `VERIFICATION_TOKEN`
- `FEISHU_ENCRYPT_KEY` = 你的 `ENCRYPT_KEY`（如果你没开加密可留空）
- `OPENAI_API_KEY` = 你的 OpenAI Key
- `OPENAI_MODEL` = `gpt-4.1-mini`（或你自己改）

部署后你会得到一个 URL，比如：
`https://xxx.vercel.app`

---

## 五、在飞书配置“事件订阅”回调地址

飞书开放平台 → 事件订阅：
- 请求地址填：
`https://xxx.vercel.app/api/feishu/webhook`

如果飞书提示“校验失败”：
1) 先确认 Vercel 环境变量里 `FEISHU_VERIFICATION_TOKEN` 填对了  
2) 确认飞书事件订阅里填的 token 与这里一致  

> 先不打开“加密”，等跑通后再开。

---

## 六、如何测试（你只要复制到群里发）

### A：问答/总结
在 `CC-测试` 群里发：
- `@机器人 把下面内容总结成3条行动项 + 1句话结论：……`

### B：写文档并回链接
发：
- `@机器人 把下面内容整理成“交付文档”：背景/目标/问题/建议/7天动作表，并写成飞书文档给我链接：……`

---

## 七、常见问题（你只看这3条就够）

1) 群里@了机器人没反应  
   - 多半是机器人没进群 / 事件订阅没生效 / 权限没开

2) Vercel 里返回 401/403  
   - 多半是飞书 `APP_ID/SECRET` 或权限没开

3) 文档创建失败  
   - 多半是 docx 权限没开，或账号没授权

