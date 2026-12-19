# OpenAI 账户自动扫描工具

深度扫描非 OpenAI 分组的账户，自动找出注册了 OpenAI 的账户并移动到 OpenAI 分组。

## 与 tools/scan/ 的区别

| 特性 | tools/scan/scan.js | tools/openai-scanner/scan.js |
|---|---|---|
| 扫描深度 | 最近 10 封邮件 | 每文件夹 50 封 × 4 页 = 600 封 |
| 漏检风险 | 高（大量邀请邮件会挤出验证邮件） | 低 |
| 速度 | 快 | 慢（深度扫描） |
| 适用场景 | 快速扫描、账户少 | 全盘扫描、账户多 |

## 文件说明

```
tools/openai-scanner/
├── README.md           # 本文档
├── scan.js             # 深度扫描脚本
├── move.js             # 批量移动脚本
├── execute-move.js     # 执行 SQL 移动
├── run.ps1             # PowerShell 一键脚本
└── to-move.txt         # 扫描生成的待移动列表（运行后产生）
```

## 前置条件

- Node.js >= 18
- 网络代理（国内环境，通过 `ALL_PROXY` 设置）
- 已在后台「系统设置」生成对外 API Key

## 使用方法

### 方式一：PowerShell 一键脚本（推荐）

```powershell
# 设置代理
$env:ALL_PROXY = "socks5h://127.0.0.1:10808"

# 预览扫描
.\tools\openai-scanner\run.ps1 -ApiKey <your-key> -DryRun

# 执行扫描并移动
.\tools\openai-scanner\run.ps1 -ApiKey <your-key>

# 指定每批数量
.\tools\openai-scanner\run.ps1 -ApiKey <your-key> -BatchSize 5
```

### 方式二：Node.js 脚本

```powershell
# 设置代理
$env:ALL_PROXY = "socks5h://127.0.0.1:10808"

# 预览扫描（全部账户，包括已在 OpenAI 分组的）
node tools/openai-scanner/scan.js --api-key <your-key> --dry-run

# 执行扫描
node tools/openai-scanner/scan.js --api-key <your-key>

# 批量移动（扫描后）
node tools/openai-scanner/move.js --api-key <your-key> --file tools/openai-scanner/to-move.txt

# 执行 SQL
node tools/openai-scanner/execute-move.js --sql-file tools/openai-scanner/move.sql
```

### 方式三：只扫描非 OpenAI 分组（推荐用于日常）

```powershell
# 1. 先查询非 OpenAI 分组的账户
$env:CLOUDFLARE_API_KEY = (Get-Content A:/cloudflare/.dev.vars | Where-Object { $_ -match '^CLOUDFLARE_API_KEY=' } | ForEach-Object { $_ -replace 'CLOUDFLARE_API_KEY=', '' })
$env:CLOUDFLARE_EMAIL = (Get-Content A:/cloudflare/.dev.vars | Where-Object { $_ -match '^CLOUDFLARE_EMAIL=' } | ForEach-Object { $_ -replace 'CLOUDFLARE_EMAIL=', '' })

npx wrangler d1 execute outlook-email-db --remote --command "SELECT email FROM accounts WHERE group_id != 2 ORDER BY id"

# 2. 用 search-mails 扫描指定账户
# （需要修改脚本支持 --accounts 参数）
```

## 参数说明

### scan.js

| 参数 | 必填 | 默认值 | 说明 |
|------|:----:|--------|------|
| `--api-key` | 是 | - | 外部 API Key |
| `--dry-run` | 否 | false | 预览模式，不实际移动 |
| `--batch-size` | 否 | 3 | 每批扫描账户数（最大 10） |
| `--api-url` | 否 | workers.dev 地址 | API 地址 |
| `--openai-group` | 否 | 2 | OpenAI 分组 ID |
| `--top` | 否 | 50 | 每文件夹每页邮件数（最大 50） |
| `--pages` | 否 | 4 | 每文件夹翻页数（最大 5） |

### move.js

| 参数 | 必填 | 说明 |
|------|:----:|------|
| `--api-key` | 是 | 外部 API Key |
| `--file` | 见说明 | 账户列表文件（每行一个邮箱） |
| `--emails` | 见说明 | 逗号分隔的邮箱列表 |
| `--dry-run` | 否 | 预览模式 |

## 运行效果

```
=== OpenAI 账户深度扫描工具 ===
模式: 预览（不移动）
每批: 5 个账户
扫描深度: 50 封/文件夹 × 4 页
目标分组: OpenAI (ID=2)
API: https://outlook-email.tempmail16.workers.dev

[1/4] 获取账户列表...
[170/170] 100% | 匹配: 136 | 失败: 10 | 431.4s

[2/4] 过滤已在 OpenAI 分组的账户...
匹配 OpenAI: 136 个账户
提示: 部分账户可能已在 OpenAI 分组，SQL UPDATE 会自动跳过

[3/4] 预览模式，跳过移动

[4/4] 扫描完成

════════════════════════════════════════════════════════════
扫描完成 — 共 170 个账户，431.4 秒
════════════════════════════════════════════════════════════
  总账户: 170
  已扫描: 170
  匹配 OpenAI: 136
  需移动: 136
  失败: 10
════════════════════════════════════════════════════════════

失败的账户（401 Token 失效）:
  ✗ uifw5344591@outlook.com
  ✗ wrwxs9647552@outlook.com
  ...
```

## 注意事项

1. **扫描范围**：脚本会扫描所有 170 个账户，包括已在 OpenAI 分组的。SQL UPDATE 是幂等的，已在 OpenAI 分组的账户不会受影响。

2. **失败账户**：401 错误表示 Token 失效，需要在 Web UI 中重新授权。

3. **扫描时间**：170 个账户约需 7-8 分钟（每账户 13 次 API 请求）。

4. **日常使用建议**：
   - 新账户导入后，运行一次完整扫描
   - 之后每周运行一次，检查新注册的 OpenAI 账户
   - 401 失败的账户需要手动重新授权

## 定期执行建议

```powershell
# 每周自动扫描（Windows 任务计划程序）
schtasks /create /tn "OpenAI Weekly Scanner" /tr "powershell -File A:\cloudflare\cf-outlook-email\tools\openai-scanner\run.ps1 -ApiKey <your-key>" /sc weekly /d SUN /st 02:00
```

## 故障排查

| 问题 | 原因 | 解决方案 |
|------|------|----------|
| 401 错误 | Token 失效 | Web UI 编辑账户 → 重新授权 |
| 扫描很慢 | 深度扫描每账户 13 次请求 | 减少 `--batch-size` 或 `--pages` |
| 匹配数为 0 | API Key 错误或未启用 | 检查系统设置中的 API Key |
| 代理错误 | 代理未启动 | 检查 `ALL_PROXY` 环境变量 |
