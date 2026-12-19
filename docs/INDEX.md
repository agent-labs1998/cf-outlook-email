# 文档索引

> 这是 `cf-outlook-email` 的文档入口。后续开发、部署、运维、排障都先从这里判断该读哪份文档，避免 README、部署教程、运营手册和历史 issue 相互混用。

---

## 一、先读哪一份？

| 你要做什么 | 应该阅读 | 说明 |
|---|---|---|
| 快速了解项目 | [`../README.md`](../README.md) / [`../README_EN.md`](../README_EN.md) | 项目概览、功能列表、文档入口。README 只放总览，不放长篇运维细节。 |
| 从零部署一个新实例 | [`GUIDE.md`](./GUIDE.md) | 面向普通部署者的完整教程：Cloudflare、D1、Secrets、OAuth、常见错误。 |
| 维护当前这个实例 | [`OPERATIONS.md`](./OPERATIONS.md) | 面向接手工程师/Agent 的运营手册：本实例 URL、D1、分组、部署、备份、故障排查。 |
| 调用外部接口 | [`API.md`](./API.md) | 对外 API 的鉴权、参数、返回格式、错误码和脚本调用示例。 |
| 查看最近改过什么 | [`CHANGELOG.md`](./CHANGELOG.md) | 按日期记录功能变更、背景、风险和文档链接。 |
| 批量扫描账号 | [`../tools/scan/README.md`](../tools/scan/README.md) | `tools/scan/scan.js` 的使用方式、参数和验证规则配置。 |
| 排查历史坑 | [`../issues/`](../issues/) | 历史故障复盘。只作为背景资料，当前行为仍以代码和主文档为准。 |

---

## 二、文档分工

### 1. README：项目门面

**文件**：[`../README.md`](../README.md)、[`../README_EN.md`](../README_EN.md)

README 只回答：

- 这个项目是什么；
- 主要功能有哪些；
- 技术栈是什么；
- 快速部署入口在哪里；
- 详细文档去哪里看。

README 不应该记录：

- 当前实例的 Cloudflare Account ID / Database ID；
- API Key、Token、密码、Secrets；
- 长篇故障复盘；
- 大量命令细节。

---

### 2. GUIDE：通用部署教程

**文件**：[`GUIDE.md`](./GUIDE.md)

`GUIDE.md` 面向“新用户从零部署自己的实例”。它应该保持通用，不绑定当前 `tempmail16` 实例。

应该写：

- 安装 Node.js / pnpm；
- 创建 D1；
- 配置 `wrangler.toml`；
- 设置 `ADMIN_PASSWORD` / `COOKIE_SECRET`；
- 执行 migrations；
- 部署；
- 添加 Outlook 账号；
- OAuth / Client ID 说明；
- 常见部署错误。

不应该写：

- 当前实例分组 ID；
- 当前 Worker URL；
- 当前 Cloudflare Account ID；
- 本机专用路径和本机私有凭据。

---

### 3. OPERATIONS：当前实例运营手册

**文件**：[`OPERATIONS.md`](./OPERATIONS.md)

`OPERATIONS.md` 面向“接手当前实例的人”。它可以记录当前部署实例的信息，但仍不能记录任何密钥值。

应该写：

- 当前 Worker URL；
- 当前 D1 database name / id；
- 本实例分组 ID；
- 日常部署命令；
- 数据备份命令；
- 故障排查流程；
- Agent 接手注意事项；
- 本地项目路径和本项目特有约定。

必须遵守：

- 不读取、不展示 `.dev.vars` 内容；
- 不写入 API Key、Refresh Token、Bot Token、Cookie Secret、管理员密码；
- Cloudflare CLI 命令遵守上级 `A:/cloudflare/CLAUDE.md` 中的规则。

---

### 4. API：接口契约

**文件**：[`API.md`](./API.md)

`API.md` 只记录对外 API：

- 鉴权方式；
- 请求路径；
- 参数；
- 返回 JSON；
- 错误码；
- curl / Python 示例；
- 安全建议。

如果代码里的接口变了，必须同步更新 `API.md`。

---

### 5. CHANGELOG：变更记录

**文件**：[`CHANGELOG.md`](./CHANGELOG.md)

`CHANGELOG.md` 用来回答：

- 为什么加这个功能；
- 改了哪些文件；
- 对用户/运维有什么影响；
- 有没有历史坑；
- 需要同步看哪份文档。

建议以后按日期写：

```md
## YYYY-MM-DD

### Added
- ...

### Changed
- ...

### Fixed
- ...

### Operational Notes
- ...
```

---

### 6. issues：历史故障复盘

**目录**：[`../issues/`](../issues/)

`issues/` 不是主文档入口，而是历史上下文。里面的结论可能已经被后续代码或文档修正。

已有记录：

- [`2026-06-08-cf-deploy-button-fails.md`](../issues/2026-06-08-cf-deploy-button-fails.md)：Cloudflare 一键部署按钮为什么失败；
- [`2026-06-08-oauth-redirect-uri-invalid.md`](../issues/2026-06-08-oauth-redirect-uri-invalid.md)：默认 Thunderbird Client ID 和 Worker 回调地址不匹配；
- [`2026-06-08-prod-500-login.md`](../issues/2026-06-08-prod-500-login.md)：生产登录 500 的排查和修复。

阅读历史 issue 时要注意：**当前事实以代码、migrations、`wrangler.toml` 和主文档为准。**

---

## 三、后续写文档的规则

### 规则 1：代码事实优先

文档和代码冲突时，先核对：

- `src/index.ts`
- `src/routes/*`
- `src/cron.ts`
- `src/graph.ts`
- `migrations/*`
- `wrangler.toml`

然后再修改文档。

### 规则 2：新功能必须同步文档

新增或修改功能时，至少检查：

- 是否影响 README 的功能列表；
- 是否影响 `GUIDE.md` 的使用方式；
- 是否影响 `API.md` 的接口契约；
- 是否影响 `OPERATIONS.md` 的运维流程；
- 是否需要写入 `CHANGELOG.md`。

### 规则 3：开源通用文档和当前实例文档分开

- 通用部署和使用：写 `README` / `GUIDE.md` / `API.md`。
- 当前线上实例维护：写 `OPERATIONS.md`。
- 历史排障原因：写 `issues/*.md`。

### 规则 4：敏感信息永不入文档

禁止写入：

- `.dev.vars` 实际内容；
- API Key；
- Refresh Token；
- Telegram Bot Token；
- Cookie Secret；
- 管理员密码。

可以写变量名、Secret 名称、设置命令和检查思路，但不能打印或记录真实值。

---

## 四、当前已整理的历史差异

这些是接手时发现并已在文档中标注/修正的文档与代码差异：

1. `README_EN.md` 曾把 Telegram push 写成 planned；当前代码已实现，README 已更新。
2. `GUIDE.md` 中部分 Cron 描述曾按“每 5 分钟”书写，而旧 `wrangler.toml` 是每 6 小时；当前已统一为建议基准 **每 15 分钟**，兼顾推送延迟、Cloudflare 免费额度和微软风控。
3. `API.md` 曾提到 scan-verify 三分钟 cooldown；当前代码没有全局 cooldown，只有限批和账号间延迟，API 文档已修正。
4. `CHANGELOG.md` 曾记录旧路径 `config/verify-patterns.json` / `tools/scan.js`；当前实际路径是 `tools/scan/verify-patterns.json` / `tools/scan/scan.js`，已修正。
5. `OPERATIONS.md` 的目录结构已按当前文件树更新；项目根目录当前没有 `CLAUDE.md` / `AGENTS.md`。
