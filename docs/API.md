# 对外 API 使用文档

用 API Key 免登录拉取指定邮箱的邮件，适合脚本自动获取验证码、集成到其他系统。

> 文档入口见：[`INDEX.md`](./INDEX.md)。批量扫描脚本见：[`../tools/scan/README.md`](../tools/scan/README.md)。当前实例运维见：[`OPERATIONS.md`](./OPERATIONS.md)。

## 1. 启用 / 获取 API Key

登录后台 → **系统设置** → **对外 API** → 点「生成 API Key」。

- 生成后会显示完整 Key 和调用示例，点「复制」即可。
- 「重新生成」会让旧 Key **立即失效**；「停用」会关闭整个对外 API。
- Key 是明文存放在你自己的 D1 里，只有后台登录后能看到。

## 2. 接口

### 获取分组列表

自动化/Agent 场景先用分组定位一批邮箱：取分组 id，再传给「获取邮箱列表」的 `group_id` 过滤。

```
GET /api/external/groups
```

**鉴权**：同上。无参数，返回所有分组及各自邮箱数。

```bash
curl "https://你的域名/api/external/groups" -H "X-API-Key: 你的Key"
```

返回：

```json
{
  "success": true,
  "data": {
    "total": 2,
    "items": [
      { "id": 1, "name": "默认分组", "description": "默认邮箱分组", "color": "#2563eb", "account_count": 10 },
      { "id": 2, "name": "OpenAI", "description": "", "color": "#10b981", "account_count": 3 }
    ]
  }
}
```
### 获取邮箱列表

先列出后台已导入的邮箱，再用返回的地址去调用「获取邮件列表」，不用每次手动提供邮箱。

```
GET /api/external/accounts
```

**鉴权**：同上（`X-API-Key` 或 `?key=`）。纯数据库查询，不调用微软 Graph，无限流风险。

**参数**（全部可选）：

| 参数 | 说明 |
|------|------|
| `group_id` | 只返回该分组下的邮箱（分组 id 从「获取分组列表」拿） |
| `status` | `active` / `error` / `disabled` |
| `keyword` | 按邮箱地址模糊搜索 |
| `limit` | 每页条数，默认 50，最大 200 |
| `offset` | 分页偏移 |

```bash
curl "https://你的域名/api/external/accounts?limit=100" -H "X-API-Key: 你的Key"
```

返回：

```json
{
  "success": true,
  "data": {
    "total": 52,
    "offset": 0,
    "limit": 100,
    "has_more": false,
    "items": [
      { "email": "abc@outlook.com", "status": "active", "remark": "", "group_id": 1, "group_name": "默认分组", "created_at": "2026-06-20 12:00:00" }
    ]
  }
}
```

### 获取邮件列表

```
GET /api/external/emails
```

**鉴权**（二选一）：

- 请求头：`X-API-Key: <你的Key>`
- 或查询参数：`?key=<你的Key>`

**参数**：

| 参数 | 必填 | 说明 |
|------|:----:|------|
| `email` | ✅ | 要查询的邮箱地址（必须是后台已添加的账号） |
| `folder` | ❌ | `inbox`(默认) / `junkemail` / `deleteditems` / `all`（收件箱+垃圾箱合并） |
| `top` | ❌ | 返回条数，默认 10，最大 50 |
| `keyword` | ❌ | 搜索关键词 |
| `includeBody` | ❌ | 传 `1` 时每封邮件额外返回 `body` 字段（完整纯文本正文，不截断） |

> **关于 `bodyPreview` 截断**：`bodyPreview` 是 Microsoft Graph 固定截断到 **255 字符**的预览字段，无法配置成不截断。需要完整正文时请加 `includeBody=1`，从返回的 `body` 字段取（响应体会相应变大，建议配合较小的 `top` 使用）。

## 3. 调用示例

**浏览器 / curl（查询参数方式）**

```bash
curl "https://你的域名/api/external/emails?email=abc@outlook.com&key=你的Key&folder=all&top=5"
```

**请求头方式（更安全，Key 不出现在 URL / 日志里）**

```bash
curl "https://你的域名/api/external/emails?email=abc@outlook.com" \
  -H "X-API-Key: 你的Key"
```

**取完整正文（不截断，验证测试方法）**

```bash
# 只取最新 1 封并带完整正文；对比 bodyPreview（最多 255 字符）与 body（完整）
curl "https://你的域名/api/external/emails?email=abc@outlook.com&top=1&includeBody=1" \
  -H "X-API-Key: 你的Key"
```

预期：返回的每个 item 里同时有 `bodyPreview`（预览，≤255 字符）和 `body`（完整纯文本正文）；不传 `includeBody` 时没有 `body` 字段。

**Python（取最新验证码的典型用法）**

```python
import re, requests

resp = requests.get(
    "https://你的域名/api/external/emails",
    params={"email": "abc@outlook.com", "folder": "all", "top": 5},
    headers={"X-API-Key": "你的Key"},
)
data = resp.json()
for mail in data["data"]["items"]:
    # 从主题或正文预览里提取 6 位数字验证码
    m = re.search(r"\b(\d{6})\b", mail["subject"] + " " + mail["bodyPreview"])
    if m:
        print("验证码:", m.group(1))
        break
```

## 4. 返回格式

成功（HTTP 200）：

```json
{
  "success": true,
  "data": {
    "email": "abc@outlook.com",
    "folder": "all",
    "count": 2,
    "items": [
      {
        "id": "AAQ...",
        "subject": "Your verification code is 123456",
        "from": { "name": "Microsoft", "address": "account@microsoft.com" },
        "receivedDateTime": "2026-06-08T08:00:00Z",
        "bodyPreview": "Use code 123456 to sign in...",
        "isRead": false
      }
    ]
  }
}
```

> 加 `includeBody=1` 时，每个 item 会多一个 `"body": "完整纯文本正文..."` 字段。

失败：

```json
{ "success": false, "error": { "code": "UNAUTHORIZED", "message": "API Key 无效" } }
```

## 5. 错误码

| HTTP | code | 含义 |
|:----:|------|------|
| 403 | `API_DISABLED` | 还没生成 API Key（去系统设置生成） |
| 401 | `UNAUTHORIZED` | Key 缺失或不正确 |
| 400 | `BAD_REQUEST` | 缺少 `email` 参数 |
| 404 | `NOT_FOUND` | 该邮箱不在后台账号列表里 |
| 400 | `DISABLED` | 该账号已被停用 |
| 502 | `TOKEN_FAILED` | 该账号 Token 失效，需在后台「重新授权」 |
| 502 | `GRAPH_ERROR` | 调用 Microsoft Graph 失败 |

## 6. 批量扫描验证（scan-verify）

扫描指定分组（或全部账号）的收件箱，检测是否收到某服务的验证邮件，匹配的账号自动移入目标分组。

```
POST /api/external/scan-verify
```

**鉴权**：同上（`X-API-Key` 或 `?key=`）。

**请求体（JSON）**：

| 参数 | 必填 | 说明 |
|------|:----:|------|
| `keyword` | ✅ | 服务关键词，如 `"openai"`、`"google"`、`"microsoft"` |
| `target_group_id` | 见说明 | 目标分组 ID（dry_run=false 时必填） |
| `dry_run` | ❌ | `true` = 仅扫描不移动，`false`（默认）= 匹配后自动移入目标分组 |
| `source_group_id` | ❌ | 只扫描该分组下的账号；不填则扫描全部 |
| `offset` | ❌ | 分页偏移，默认 0 |
| `limit` | ❌ | 每批数量，默认 10，最大 15（防止微软限流，见下方说明） |
| `patterns` | ❌ | 自定义验证规则数组（正则字符串），不传则使用内置默认规则 |

**调用示例**：

```bash
# 预览模式（dry_run=true），查看哪些账号绑定了 OpenAI
curl -X POST "https://你的域名/api/external/scan-verify" \
  -H "X-API-Key: 你的Key" \
  -H "Content-Type: application/json" \
  -d '{"keyword":"openai","dry_run":true}'

# 扫描默认分组，匹配的移入分组 ID=2（OpenAI 分组）
curl -X POST "https://你的域名/api/external/scan-verify" \
  -H "X-API-Key: 你的Key" \
  -H "Content-Type: application/json" \
  -d '{"keyword":"openai","target_group_id":2,"source_group_id":1}'

# 分页扫描（offset=20, limit=10），配合脚本逐批处理
curl -X POST "https://你的域名/api/external/scan-verify" \
  -H "X-API-Key: 你的Key" \
  -H "Content-Type: application/json" \
  -d '{"keyword":"openai","target_group_id":2,"offset":20,"limit":10}'
```

**返回示例**：

```json
{
  "success": true,
  "data": {
    "keyword": "openai",
    "dry_run": false,
    "total": 52,
    "offset": 0,
    "limit": 10,
    "has_more": true,
    "next_offset": 10,
    "scanned": 10,
    "matched": 5,
    "moved": 5,
    "failed": 0,
    "rate_limited": 0,
    "delay_ms": 2000,
    "items": [
      {
        "email": "abc@outlook.com",
        "matched": true,
        "subject": "Verify your email address",
        "receivedAt": "2026-06-20T12:00:00Z",
        "moved": true
      },
      {
        "email": "xyz@outlook.com",
        "matched": false,
        "moved": false
      }
    ]
  }
}
```

**匹配规则**：

- 邮件主题或正文预览同时满足以下两个条件即判定为「已绑定」：
  1. 包含 `keyword` 关键词（不区分大小写）
  2. 包含验证码相关关键词（支持中/英/德/法/西）：`verification code`、`verify your email`、`验证码`、`Bestätigungscode`、`código de verificación` 等
- 扫描范围：每个账号最近 10 封聚合邮件（收件箱 + 垃圾箱，按时间合并排序）
- 扫描不会修改账号的 `status` 字段，Token 失败只在该条记录返回 `error`

**限流保护机制**：

为避免触发微软反滥用系统导致封号，scan-verify 内置以下保护：

| 保护措施 | 设置 | 说明 |
|---------|------|------|
| 账号间延迟 | 2 秒 | 每个账号处理完后等待 2 秒再处理下一个 |
| 批次上限 | 15 个/次 | 单次调用最多扫描 15 个账号（原 50 已降低） |
| Token 每次刷新 | — | 不缓存 access_token，但扫描量已大幅降低 |

建议调用方配合分页逐批扫描，每批 10 个账号。若遇到 `rate_limited > 0`，应主动暂停一段时间后再继续。

**错误码**（新增）：

| HTTP | code | 含义 |
|:----:|------|------|
| 400 | `BAD_REQUEST` | 缺少 `keyword` 或 `dry_run=false` 时缺少 `target_group_id` |
| 404 | `NOT_FOUND` | `target_group_id` 对应的分组不存在 |

## 7. 跨账号邮件搜索（search-mails）

跨所有账号搜索最近邮件，适合查找哪些账号收过某个发件人或关键词邮件，例如 `noreply@mail.cliproxy.net`。

```
POST /api/external/search-mails
```

**鉴权**：同上（`X-API-Key` 或 `?key=`）。

**请求体（JSON）**：

| 参数 | 必填 | 说明 |
|------|:----:|------|
| `query` | ✅ | 搜索关键词，例如发件人邮箱、主题关键词 |
| `mode` | ❌ | `any` 默认，匹配发件人/主题/正文预览；`from` 仅匹配发件人；`subject` 仅匹配主题；`body` 模糊匹配主题+正文预览 |
| `folders` | ❌ | 默认 `['inbox','junkemail','deleteditems']`；可指定其中一个或多个 |
| `top_per_folder` | ❌ | 每个文件夹每页读取最近多少封，默认 25，最大 50 |
| `pages_per_folder` | ❌ | 每个文件夹向后翻几页，默认 1，最大 5；用于更深度搜索历史邮件 |
| `source_group_id` | ❌ | 只搜索某个分组；不填则搜索全部非停用账号 |
| `offset` | ❌ | 账号分页偏移，默认 0 |
| `limit` | ❌ | 每批账号数；会根据 `folders × pages_per_folder` 动态降低，避免超过子请求预算 |

**调用示例**：

```bash
# 按发件人搜索
curl -X POST "https://你的域名/api/external/search-mails" \
  -H "X-API-Key: 你的Key" \
  -H "Content-Type: application/json" \
  -d '{"query":"noreply@mail.cliproxy.net","mode":"from","folders":["inbox","junkemail","deleteditems"],"top_per_folder":50,"pages_per_folder":4,"limit":2}'

# 按内容模糊搜索（不区分大小写，匹配主题 + 正文预览）
curl -X POST "https://你的域名/api/external/search-mails" \
  -H "X-API-Key: 你的Key" \
  -H "Content-Type: application/json" \
  -d '{"query":"cliproxy","mode":"body","folders":["inbox","junkemail","deleteditems"],"top_per_folder":50,"pages_per_folder":4,"limit":2}'
```

**返回示例**：

```json
{
  "success": true,
  "data": {
    "query": "noreply@mail.cliproxy.net",
    "mode": "from",
    "folders": ["inbox", "junkemail", "deleteditems"],
    "top_per_folder": 50,
    "pages_per_folder": 4,
    "per_account_requests": 13,
    "max_limit": 3,
    "searched_messages_hint": "最多每账号搜索 600 封邮件",
    "total": 101,
    "offset": 0,
    "limit": 5,
    "scanned": 5,
    "matched_accounts": 1,
    "failed": 0,
    "rate_limited": 0,
    "has_more": true,
    "next_offset": 5,
    "delay_ms": 2000,
    "items": [
      {
        "email": "abc@outlook.com",
        "matched": true,
        "matches": [
          {
            "folder": "junkemail",
            "id": "AAQ...",
            "subject": "Your verification code",
            "from": { "name": "Cliproxy", "address": "noreply@mail.cliproxy.net" },
            "receivedDateTime": "2026-07-07T08:00:00Z",
            "bodyPreview": "...",
            "isRead": false,
            "hasAttachments": false
          }
        ]
      }
    ]
  }
}
```

**行为与限制**：

- 只读搜索，不移动分组、不删除邮件、不把失败账号标记为 `error`。
- 每个账号会先刷新 access token；如 Microsoft 返回 rotated refresh token，会保存新 token。
- 每账号成本约为 `1 次 token 请求 + 文件夹数 × pages_per_folder 次列表请求`，所以系统会动态降低每批账号数。
- `mode=from` 只匹配发件人名称/地址；`mode=body` 只匹配主题和正文预览，适合搜索 `cliproxy` 这类内容关键词。
- 如果返回 `rate_limited > 0` 或某些账号有 `error`，建议暂停后从 `next_offset` 继续。
- 该接口搜索最近邮件，不是全量历史归档；如果要查更深历史，可提高 `top_per_folder` 并降低 `limit` 分批搜索。

## 8. 安全建议

- Key 等同于这些邮箱的读取权限，**不要写进前端代码或公开仓库**；优先用 `X-API-Key` 请求头而非 URL 参数（URL 会进日志/历史记录）。
- 怀疑泄露时，到系统设置点「重新生成」即可让旧 Key 立即作废。
- 接口只能读取**后台已添加**的邮箱，无法访问任意邮箱。
