# cf-outlook-email 运营手册（SOP）

> 当前实例的维护入口。新 Agent / 接手工程师先读 [`docs/INDEX.md`](./INDEX.md)，再读本文。
>
> 通用从零部署教程见 [`docs/GUIDE.md`](./GUIDE.md)，对外接口见 [`docs/API.md`](./API.md)，批量扫描工具见 [`../tools/scan/README.md`](../tools/scan/README.md)。

---

## 0. 使用原则

本文只服务于当前实例的日常运维，不替代通用部署教程。

- **通用用户部署**：看 [`GUIDE.md`](./GUIDE.md)。
- **脚本/API 调用**：看 [`API.md`](./API.md)。
- **当前实例维护**：看本文。
- **历史问题背景**：看 [`../issues/`](../issues/)。

维护时以代码和配置为准，重点核对：

- `src/index.ts`
- `src/routes/*`
- `src/cron.ts`
- `src/graph.ts`
- `migrations/*`
- `wrangler.toml`

---

## 1. 当前实例信息

### 1.1 路径与服务

| 项 | 值 |
|---|---|
| 本地项目路径 | `A:/cloudflare/cf-outlook-email` |
| Worker 地址 | `https://outlook-email.tempmail16.workers.dev` |
| Worker Name | `outlook-email` |
| Cloudflare Account ID | `049aa1532285c9efc68d1c8270393ac9` |
| D1 Database Name | `outlook-email-db` |
| D1 Database ID | `115729a9-9d12-4585-ae04-f1a53a29b978` |
| Wrangler 配置 | `wrangler.toml` |
| Migrations | `migrations/` |

### 1.2 当前 Cron 策略

`wrangler.toml` 当前基准频率：

```toml
[triggers]
crons = ["*/15 * * * *"]
```

含义：Cloudflare 每 15 分钟唤醒一次 Worker 的 `scheduled` handler。

注意：Cron 只是**基准唤醒频率**，不是每次都刷新所有账号。

实际任务由系统设置继续节流：

- Token 刷新：由 `token_refresh_enabled`、`token_refresh_interval_hours`、`token_refresh_batch` 控制。
- Telegram 推送：由 `telegram_push_enabled`、`telegram_push_interval_minutes` 控制。

推荐策略：

| 功能 | 推荐值 | 原因 |
|---|---:|---|
| Cron 基准 | 15 分钟 | 兼顾验证码提醒、免费额度、风控 |
| Token 刷新间隔 | 24 小时 | 默认足够，不建议低于 12 小时 |
| Token 每批 | 20 | 保守轮换；代码硬上限 40 |
| Telegram 推送间隔 | 15~30 分钟 | 账号较多时更稳 |
| 低频提醒 | 60 分钟以上 | 减少 Graph / Telegram 请求 |

### 1.3 当前分组 ID

| ID | 名称 | 用途 |
|---:|---|---|
| 1 | 默认分组 | 新账号默认归属 |
| 2 | OpenAI | 已注册 OpenAI 的账号 |
| 3 | 6/21 | 6 月 21 日批量导入 |
| 4 | 6/27 | 6 月 27 日批量导入 |
| 5 | k12 | 教师用途 |
| 6 | 7/3 | 7 月 3 日批量导入 |

---

## 2. 安全红线

本项目处理邮箱账号、refresh token、API Key、Telegram Bot Token，安全优先级高。

### 2.1 绝对禁止

- **禁止读取、cat、打印、展示 `.dev.vars` 的实际内容**。
- 禁止把 API Key、Refresh Token、Telegram Bot Token、Cookie Secret、管理员密码写入代码或文档。
- 禁止把 `.dev.vars` 复制到子项目目录。
- 禁止提交 `.dev.vars`、`DEPLOY.md`、备份数据、日志输出、临时调试目录。
- 禁止在聊天或文档中展示任何真实密钥值。

### 2.2 凭据使用规则

上级规则文件：`A:/cloudflare/CLAUDE.md`。

`.dev.vars` 位于：

```text
A:/cloudflare/.dev.vars
```

只允许通过环境变量方式加载，不允许查看内容。

非 `wrangler dev` 的 Cloudflare CLI 命令，使用模式：

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler <command>
```

### 2.3 可公开记录的信息

可以记录：

- Worker 名称；
- Worker URL；
- D1 database name / id；
- Cloudflare Account ID；
- Secret 名称；
- 环境变量名称；
- 设置命令。

不可记录：

- Secret 值；
- `.dev.vars` 内容；
- API Key 值；
- refresh token；
- 邮箱密码；
- Telegram Bot Token。

---

## 3. 项目结构速览

```text
cf-outlook-email/
├── src/
│   ├── index.ts              # Hono 入口、路由注册、scheduled cron entry
│   ├── auth.ts               # session cookie、密码校验
│   ├── db.ts                 # D1 helper
│   ├── graph.ts              # Microsoft Graph token / mail / attachment / delete
│   ├── cron.ts               # token refresh + Telegram push
│   ├── telegram.ts           # Telegram Bot API client
│   ├── response.ts           # 统一 JSON 响应
│   ├── types.ts              # 类型定义
│   ├── routes/
│   │   ├── auth.ts           # /api/auth
│   │   ├── accounts.ts       # /api/accounts
│   │   ├── emails.ts         # /api/accounts/:id/emails
│   │   ├── groups.ts         # /api/groups
│   │   ├── tags.ts           # /api/tags
│   │   ├── settings.ts       # /api/settings
│   │   ├── oauth.ts          # /api/oauth
│   │   ├── external.ts       # /api/external
│   │   └── tempEmails.ts     # /api/temp-emails
│   └── utils/
│       ├── crypto.ts
│       └── validation.ts
├── public/                   # 前端 SPA：HTML/CSS/JS
├── migrations/               # D1 数据库迁移
├── docs/                     # 项目文档
├── issues/                   # 历史问题复盘
├── tools/scan/               # 批量扫描脚本
├── wrangler.toml             # 当前实例 Cloudflare 配置（已 gitignore）
├── README.md
├── README_EN.md
└── package.json
```

当前项目目录没有单独的 `CLAUDE.md` / `AGENTS.md`；Agent 规则来自上级 `A:/cloudflare/CLAUDE.md`。

---

## 4. 日常运维任务

### 每日

- [ ] 访问 Worker 页面，确认 Web UI 可打开。
- [ ] 检查是否有需要处理的新邮件。
- [ ] 如果 Telegram 推送开启，检查最近一次推送摘要是否正常。

### 每周

- [ ] 运行一次目标服务扫描，例如 OpenAI 账号归类。
- [ ] 检查系统设置中的 Token 刷新结果。
- [ ] 抽查几个账号的 Graph 连接和邮件读取。

### 每月

- [ ] 备份一次 D1 关键数据。
- [ ] 检查 `docs/` 是否与当前代码一致。
- [ ] 检查不需要的临时邮箱和失效账号。
- [ ] 检查 Cloudflare 用量是否异常。

---

## 5. 部署 SOP

### 5.1 适用场景

- 文档或代码修改后发布到当前 Worker；
- 修改 `wrangler.toml` 后注册新配置；
- 新增 Cron / Assets / D1 binding 配置后发布。

### 5.2 部署前检查

- [ ] `git status` 已查看，清楚哪些改动属于本次任务。
- [ ] 没有读取或提交 `.dev.vars`。
- [ ] 没有把 backup、日志、临时目录纳入提交。
- [ ] 如有 migration，已先执行数据库迁移。
- [ ] 如改了 Cron，确认 `wrangler.toml` 和文档一致。

### 5.3 日常部署命令

使用 API Key 认证部署：

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler deploy
```

如果已通过 OAuth 登录，也可：

```bash
cd A:/cloudflare/cf-outlook-email && npx wrangler deploy
```

### 5.4 部署后验证

- [ ] 打开 `https://outlook-email.tempmail16.workers.dev`。
- [ ] 登录页能加载。
- [ ] 登录后账号列表能加载。
- [ ] 邮件查看页面能选择账号。
- [ ] 系统设置页面能读取配置。
- [ ] 如改了 Cron，确认 Cloudflare Dashboard 中触发器已更新。

---

## 6. 数据库迁移 SOP

### 6.1 适用场景

- 新增 `migrations/*.sql`；
- 线上报 `DB_NOT_READY`、`no such table`、`no such column`；
- 新功能依赖新表或新字段。

### 6.2 查看迁移状态

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 migrations list outlook-email-db --remote
```

### 6.3 执行远程迁移

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 migrations apply outlook-email-db --remote
```

### 6.4 迁移后验证

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 execute outlook-email-db --remote --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```

注意：不要在查询中输出 refresh token、邮箱密码、API Key 等敏感值。

---

## 7. 数据备份 SOP

### 7.1 备份原则

D1 中的 `accounts` 表包含邮箱、密码字段、client_id、refresh_token。备份属于敏感数据。

- 备份文件不得提交。
- 备份目录应保持在 `.gitignore` 中。
- 分享前必须脱敏。

### 7.2 常用非敏感统计

查看账号状态分布：

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 execute outlook-email-db --remote --command "SELECT status, COUNT(*) AS count FROM accounts GROUP BY status"
```

查看分组分布：

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 execute outlook-email-db --remote --command "SELECT g.id, g.name, COUNT(a.id) AS count FROM groups g LEFT JOIN accounts a ON a.group_id = g.id GROUP BY g.id, g.name ORDER BY g.id"
```

### 7.3 敏感备份

如需导出账号凭据，只在明确需要备份时执行，并保存到本地受控目录，禁止贴到聊天或文档中。

示例 SQL 仅供本地运维使用：

```sql
SELECT email,password,client_id,refresh_token,group_id FROM accounts ORDER BY group_id,id;
```

---

## 8. Token 刷新 SOP

### 8.1 推荐配置

在系统设置页面配置：

| 项 | 推荐值 |
|---|---:|
| 启用定时刷新 | 开启 |
| 间隔（小时） | 24 |
| 每批数量 | 20 |

不要低于 12 小时。账号多时靠分批轮换，不要一次全量刷新。

### 8.2 工作原理

- Cron 每 15 分钟唤醒 Worker。
- `runTokenRefresh` 先检查 `token_refresh_enabled`。
- 再检查 `token_refresh_interval_hours` 和 `token_refresh_last_run`。
- 未到间隔则跳过。
- 到间隔后按 `updated_at ASC` 选择最久未更新账号。
- 每账号用 refresh token 换 access token。
- 如 Microsoft 返回新 refresh token，则保存。

### 8.3 手动刷新一批

Web UI：系统设置 → 定时刷新 Token → 立即刷新一批。

API：

```text
POST /api/settings/refresh-now
```

需要登录 cookie。

### 8.4 风控说明

- refresh token 频繁轮换可能触发 Microsoft 风控。
- Cloudflare Worker 共享出口 IP，批量账号更应保守。
- 单次外部子请求有限，代码硬上限 40，建议默认 20。

---

## 9. Telegram 推送 SOP

### 9.1 推荐配置

| 项 | 推荐值 |
|---|---:|
| 启用推送 | 按需开启 |
| 推送间隔 | 15~30 分钟 |
| 低频提醒 | 60 分钟以上 |

### 9.2 配置步骤

1. 用 @BotFather 创建 Telegram Bot，获取 Bot Token。
2. 给 Bot 发一条消息。
3. 用 Telegram `getUpdates` 或可靠 bot 获取 Chat ID。
4. 系统设置里填写 Bot Token 和 Chat ID。
5. 勾选启用推送。
6. 点击“发送测试消息”。
7. 点击“立即推送一轮”观察结果摘要。

### 9.3 行为说明

- 这是 Cron 轮询，不是 Microsoft webhook。
- 首轮只记录水位，不补推历史邮件。
- 每轮最多扫描 8 个账号。
- 每账号最多推 3 条。
- 账号多时需要多轮覆盖。
- Bot Token 保存后再次显示会脱敏；如果输入框仍是 `***`，后端不会覆盖原值。

### 9.4 常见问题

| 问题 | 处理 |
|---|---|
| 测试消息失败 | 检查 Bot Token / Chat ID |
| 启用后没收到历史邮件 | 正常，首轮不补推历史 |
| 新邮件延迟 | Cron 轮询 + 账号轮换导致，等待下一轮或手动推送 |
| 自建 Bot 不回复 | 正常，自建 Bot 没有后端逻辑，只需先给它发消息激活对话 |

---

## 10. 批量扫描 SOP

用于检测账号是否收到某服务的验证邮件，如 OpenAI，并把命中的账号移动到目标分组。

### 10.1 获取 API Key

Web UI：系统设置 → 对外 API → 生成 API Key。

API Key 等同邮箱读取权限，禁止分享和写入仓库。

### 10.2 推荐节奏

- 先 dry-run。
- 每批 10 个账号。
- 最大 15 个账号。
- 如果遇到 `rate_limited > 0`，暂停后再继续。
- 扫描会查收件箱 + 垃圾箱聚合邮件。

### 10.3 Node 脚本

```bash
cd A:/cloudflare/cf-outlook-email

# 代理按本机实际端口设置
export ALL_PROXY=socks5h://127.0.0.1:10808

# 预览扫描
node tools/scan/scan.js --api-key <API_KEY> --keyword openai --dry-run

# 执行移动到 OpenAI 分组
node tools/scan/scan.js --api-key <API_KEY> --keyword openai --target-group 2
```

### 10.4 PowerShell 直接调用 API

```powershell
$body = '{"keyword":"openai","target_group_id":2,"limit":10}'
$headers = @{"X-API-Key"="<API_KEY>"}
Invoke-RestMethod -Uri "https://outlook-email.tempmail16.workers.dev/api/external/scan-verify" `
  -Method Post -ContentType "application/json" -Headers $headers -Body $body `
  -Proxy "http://127.0.0.1:10808"
```

### 10.5 跨账号邮件搜索

用于查找哪些账号收到/涉及某个发件人或关键词邮件，不移动分组、不修改账号状态。

按发件人搜索：

```powershell
$body = '{"query":"noreply@mail.cliproxy.net","mode":"from","folders":["inbox","junkemail","deleteditems"],"top_per_folder":50,"pages_per_folder":4,"limit":2}'
$headers = @{"X-API-Key"="<API_KEY>"}
Invoke-RestMethod -Uri "https://outlook-email.tempmail16.workers.dev/api/external/search-mails" `
  -Method Post -ContentType "application/json" -Headers $headers -Body $body `
  -Proxy "http://127.0.0.1:10808"
```

按内容模糊搜索（不区分大小写，匹配主题 + 正文预览）：

```powershell
$body = '{"query":"cliproxy","mode":"body","folders":["inbox","junkemail","deleteditems"],"top_per_folder":50,"pages_per_folder":4,"limit":2}'
$headers = @{"X-API-Key"="<API_KEY>"}
Invoke-RestMethod -Uri "https://outlook-email.tempmail16.workers.dev/api/external/search-mails" `
  -Method Post -ContentType "application/json" -Headers $headers -Body $body `
  -Proxy "http://127.0.0.1:10808"
```

建议：深度搜索用 `top_per_folder=50`、`pages_per_folder=4`、`limit=2~3`。页数越深，每账号 Graph 请求越多，接口会动态限制每批账号数。遇到 `rate_limited > 0` 或账号 `error` 时暂停后从 `next_offset` 继续。

---

## 11. 故障排查

### 11.1 500 / DB_NOT_READY

常见原因：

- 远程 D1 未迁移；
- `database_id` 配错；
- 表或字段不存在；
- Secrets 未设置。

处理：

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 migrations apply outlook-email-db --remote
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler deploy
```

### 11.2 邮件读取 401

原因：账号 token 权限不对，常见于只授权了 IMAP 或旧的只读权限。

处理：Web UI 编辑该账号 → 重新授权，确保使用 `Mail.ReadWrite offline_access`。

### 11.3 邮件读取为空

常见原因：邮件进了垃圾箱。

处理：确认文件夹选择为“全部（收件箱 + 垃圾箱）”。

### 11.4 删除邮件 403

原因：账号只有只读权限。

处理：重新授权获取 `Mail.ReadWrite` 权限。

### 11.5 too many SQL variables

历史问题：账号列表查 tags 时 SQL 参数过多。

当前状态：代码已按每批 50 个账号分批查询。若再次出现，检查 `src/routes/accounts.ts` 的 tag batch 逻辑。

### 11.6 Wrangler 认证失败

可重新 OAuth 登录：

```bash
npx wrangler login
```

或使用 API Key 环境变量模式：

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler whoami
```

### 11.7 Wrangler tail 超时

国内网络下 `wrangler tail` 可能长连接失败。

可尝试：

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && HTTPS_PROXY=http://127.0.0.1:10808 npx wrangler tail
```

或用 Cloudflare Dashboard → Worker → Logs → Begin log stream。

---

## 12. 发布前检查清单

发布前逐项确认：

- [ ] 已查看 `git status`。
- [ ] 已区分本次改动和历史未提交改动。
- [ ] 未读取或展示 `.dev.vars` 内容。
- [ ] 未新增真实密钥、token、密码到源码或文档。
- [ ] 如改了 API，已更新 [`API.md`](./API.md)。
- [ ] 如改了部署/运维流程，已更新本文。
- [ ] 如改了用户使用方式，已更新 [`GUIDE.md`](./GUIDE.md)。
- [ ] 如改了功能列表，已更新 README。
- [ ] 如新增数据库结构，已新增 migration 并准备远程迁移。
- [ ] 如改了 Cron，已同步 `wrangler.toml`、`GUIDE.md`、本文。
- [ ] `pnpm build` 已通过，或明确记录未执行原因。
- [ ] `pnpm test` 已通过，或明确记录未执行原因。
- [ ] 部署后已验证登录、账号列表、邮件读取、设置页。

---

## 13. 接手 Agent Checklist

新 Agent 接手时：

- [ ] 先读 [`docs/INDEX.md`](./INDEX.md)。
- [ ] 再读本文。
- [ ] 读取上级 `A:/cloudflare/CLAUDE.md` 的安全规则。
- [ ] 不读取 `.dev.vars`。
- [ ] 先看 `git status`，不要误把历史改动当成本次改动。
- [ ] 修改前先判断是“代码事实过期”还是“文档过期”。
- [ ] 涉及 Cloudflare CLI 时使用 `npx wrangler`。
- [ ] 非 `wrangler dev` 命令按规则从 `A:/cloudflare/.dev.vars` 加载环境变量，但不打印值。
- [ ] 不把 backup、日志、临时目录加入提交。
- [ ] 完成后说明改了哪些文档、哪些命令未执行。

---

## 14. 常用命令速查

### 部署

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler deploy
```

### 迁移

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 migrations apply outlook-email-db --remote
```

### 查看迁移

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 migrations list outlook-email-db --remote
```

### 查看日志

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler tail
```

### 查询数据库（非敏感统计示例）

```bash
set -a && source A:/cloudflare/.dev.vars && set +a && cd A:/cloudflare/cf-outlook-email && npx wrangler d1 execute outlook-email-db --remote --command "SELECT status, COUNT(*) FROM accounts GROUP BY status"
```

### 批量扫描

```bash
node tools/scan/scan.js --api-key <KEY> --keyword openai --target-group 2
```

---

*最后更新：2026-07-07*
