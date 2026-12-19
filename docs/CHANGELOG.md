# 功能更新记录

本文档记录 cf-outlook-email 项目后续迭代的功能更新和改进。

> 文档入口见：[`INDEX.md`](./INDEX.md)。接口变更同步更新 [`API.md`](./API.md)，运维变更同步更新 [`OPERATIONS.md`](./OPERATIONS.md)。

---

## 2026-07-07

### 6. 跨账号邮件搜索 API

**背景**：`scan-verify` 是验证码/注册检测接口，只查最近收件箱+垃圾箱并带验证规则，无法可靠查找某个发件人是否曾给账号发过邮件。

**新增接口**：`POST /api/external/search-mails`（详见 [API.md](./API.md#7-跨账号邮件搜索search-mails)）

**改进内容**：
- 支持按 `query` 跨账号搜索邮件。
- 支持 `mode=any/from/subject/body`，其中 `body` 用于主题 + 正文预览的模糊匹配。
- 支持指定 `inbox` / `junkemail` / `deleteditems`。
- 支持 `top_per_folder` 和 `pages_per_folder` 加深每个文件夹搜索深度。
- 根据 `文件夹数 × pages_per_folder` 动态降低每批账号数，避免超出 Cloudflare 子请求预算。
- 搜索失败只在响应中返回 `error`，不会修改账号 `status`。

---

## 2026-06-26

### 5. 验证规则配置化 + 一键扫描脚本

**背景**：验证邮件匹配规则硬编码在源码里，新增语种必须改代码+部署；扫描全靠手动 curl 分批打，容易漏且无进度显示。

**改进内容**：

#### 5a. 配置文件 `tools/scan/verify-patterns.json`
- 验证邮件匹配规则抽离为 JSON 配置，支持 12 个语种（英/中/德/法/西/意/葡/俄/日/韩/阿拉伯/土耳其）
- 新增语种只需在配置文件加一行，无需改代码
- scan-verify API 新增可选 `patterns` 参数，支持调用时传入自定义规则（完全向后兼容）
- Worker 端内置默认规则作为兜底，传了 patterns 则覆盖

#### 5b. 一键扫描脚本 `tools/scan/scan.js`
- Node.js 脚本，放在 `tools/scan/` 目录
- 自动读取 `tools/scan/verify-patterns.json` 配置
- 自动分页（每批 10 个），循环直到全部扫完
- 实时进度显示：`[3/14] 已扫描 30/70，匹配 12，移动 12`
- 最后输出汇总表格（匹配/未匹配/失败数量 + 匹配账号列表）
- 支持 `--dry-run` 预览模式
- 支持代理（通过 `ALL_PROXY` 或 `HTTPS_PROXY` 环境变量）

**使用方式**：
```bash
# 设置代理（国内网络必须）
export ALL_PROXY=socks5h://127.0.0.1:10808

# 预览扫描
node tools/scan/scan.js --api-key <key> --keyword openai --dry-run

# 执行移动
node tools/scan/scan.js --api-key <key> --keyword openai --target-group 2

# 指定源分组 + 自定义配置
node tools/scan/scan.js --api-key <key> --keyword google --target-group 4 --source-group 1 --config ./tools/scan/verify-patterns.json
```

**修正历史**：
- 首版扫描漏掉了 4 个意大利语 OpenAI 账号（`verifica` 词根未覆盖）
- 配置化后再次扫描，47 → 48 个匹配（新增 1 个葡萄牙语账号）

---

## 2026-06-21

### 1. 批量扫描验证 API（scan-verify）

**背景**：需要批量检测哪些 Outlook 账号已注册/绑定了某个服务（如 OpenAI），并将已绑定的账号自动归类到指定分组。

**新增接口**：`POST /api/external/scan-verify`（详见 [API.md](./API.md#6-批量扫描验证scan-verify)）

**技术细节**：
- 多语言验证码检测（英/中/德/法/西），覆盖 `verification code`、`验证码`、`Bestätigungscode` 等
- 支持 `dry_run` 预览模式，先看结果再决定是否移动
- 分页机制（offset/limit），适配 Cloudflare Worker 子请求限制（~50 次/次调用）
- 扫描不修改账号 `status`，避免临时网络故障误伤账号状态

**修正历史**：
- 首版实现曾误将 Token 失败的账号标记为 `error`，导致 53 个账号异常，已修复

---

### 1b. scan-verify 限流保护

**背景**：并发批量扫描可能触发微软反滥用系统，导致账号被限流甚至封号。Cloudflare Worker 共享出口 IP，大量请求集中发出风险更高。

**保护措施**：
- 账号间延迟 2 秒，逐个串行处理（不并发）
- 单批上限从 50 降至 15，默认 10
- 扫描冷却 3 分钟，防止短时间内重复触发
- 返回新增 `rate_limited` 和 `delay_ms` 字段，方便调用方感知限流情况
- 每个账号拉取邮件数从 20 降至 10，减少单账号的 Graph API 负载

**推荐调用节奏**：每批 10 个、间隔 3 分钟以上，70 个账号约 15 分钟完成

---

### 2. 修复 Graph API $search 400 错误

**问题**：部分账号使用 Microsoft Graph API 的 `$search` 参数时返回 HTTP 400，导致邮件列表加载失败。

**原因**：Graph API 的 `$search` 对某些账号/文件夹不稳定，可能因索引未完成、权限差异等原因报错。

**修复方案**：
- 移除 `$search` 参数，改为本地过滤
- 搜索时先拉取 3 倍结果（最少 50 条），在服务端对 `subject`、`bodyPreview`、`from` 字段做关键词匹配
- 影响范围：所有邮件查询接口（内部 + 外部 API）

**修改文件**：`src/graph.ts`（fetchEmails 函数）

---

### 3. 邮件查看 UI 改进

**背景**：账号数量多（70+）时，原生 `<select>` 下拉框需要手动滚动查找，效率极低。

**改进内容**：

#### 3a. 账号搜索自动完成
- 将账号 `<select>` 替换为可搜索的输入框
- 输入时实时过滤匹配（支持邮箱地址模糊匹配）
- 粘贴完整邮箱地址后 400ms 自动匹配并加载邮件
- 按 Enter 键立即匹配

#### 3b. 分组筛选
- 新增「全部分组」下拉框，可先按分组过滤账号列表
- 选择分组后，账号搜索只在该分组内匹配
- 切换分组自动清空当前选择

**修改文件**：`public/assets/app.js`（renderEmails、新增 onAccountInputChange、onEmailGroupFilterChange 等函数）、`public/assets/style.css`（新增 `.email-account-dropdown` 样式）

---

### 4. Playwright 浏览器代理调试

**背景**：在中国大陆无法直接访问 Cloudflare Workers 和 Outlook，需要代理。

**解决方案**：
- 启动 Chrome 时指定 `--proxy-server=socks5://127.0.0.1:7897`
- 通过 CDP 远程调试端口（`--remote-debugging-port=9222`）连接 playwright-cli
- 环境变量方式（ALL_PROXY）对 Chromium 无效，必须用启动参数

**使用方式**：
```bash
# 启动带代理的 Chrome
chrome.exe --proxy-server="socks5://127.0.0.1:7897" --remote-debugging-port=9222

# 连接 playwright-cli
playwright-cli attach --cdp=http://localhost:9222
```
