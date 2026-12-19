# 批量扫描验证工具

批量扫描 Outlook 邮箱账号，检测是否注册了某个服务（如 OpenAI、Google 等），匹配的账号自动移入指定分组。

> 文档入口见：[`../../docs/INDEX.md`](../../docs/INDEX.md)。扫描接口契约见：[`../../docs/API.md`](../../docs/API.md#6-批量扫描验证scan-verify)。

## 文件说明

```
tools/scan/
├── README.md               # 本文档
├── scan.js                 # 扫描脚本（Node.js，零外部依赖）
└── verify-patterns.json    # 验证邮件匹配规则配置（12 语种）
```

## 前置条件

- Node.js >= 18
- 网络代理（国内环境需要，通过 `ALL_PROXY` 环境变量设置）
- 已在后台「系统设置」生成对外 API Key

## 使用方法

### 基本命令

```bash
cd A:/cloudflare/cf-outlook-email

# 设置代理（国内必须）
export ALL_PROXY=socks5h://127.0.0.1:7897

# 预览扫描（只看结果，不移动账号）
node tools/scan/scan.js --api-key <你的Key> --keyword openai --dry-run

# 执行移动（匹配的账号移入分组 2）
node tools/scan/scan.js --api-key <你的Key> --keyword openai --target-group 2
```

### 全部参数

| 参数 | 必填 | 默认值 | 说明 |
|------|:----:|--------|------|
| `--api-key` | 是 | - | 外部 API Key（后台「系统设置」获取） |
| `--keyword` | 是 | - | 搜索关键词，如 `openai`、`google`、`microsoft` |
| `--target-group` | 见说明 | - | 目标分组 ID（dry-run 模式可省略） |
| `--source-group` | 否 | 全部 | 只扫描该分组下的账号 |
| `--dry-run` | 否 | false | 预览模式，不实际移动账号 |
| `--config` | 否 | `verify-patterns.json` | 配置文件路径 |
| `--api-url` | 否 | `https://outlook-email.tempmail16.workers.dev` | API 地址 |
| `--batch-size` | 否 | 10 | 每批数量（最大 15） |

### 常用示例

```bash
# 扫描 OpenAI（预览）
node tools/scan/scan.js --api-key abc123 --keyword openai --dry-run

# 扫描 OpenAI（移动到分组 2）
node tools/scan/scan.js --api-key abc123 --keyword openai --target-group 2

# 只扫描默认分组（分组 1），匹配的移到分组 4
node tools/scan/scan.js --api-key abc123 --keyword google --target-group 4 --source-group 1

# 扫描 Google，使用自定义配置
node tools/scan/scan.js --api-key abc123 --keyword google --target-group 5 --config ./my-patterns.json
```

## 运行效果

```
代理: socks5h://127.0.0.1:7897
已加载 16 条匹配规则（12 个语种）

关键词: openai
目标分组: 2
源分组: 全部
模式: 执行移动
每批: 10 个账号
API: https://outlook-email.tempmail16.workers.dev

[7] 已扫描 70/70 (100%) | 匹配 48 | 移动 48 | 失败 0 | 208.2s

════════════════════════════════════════════════════════════
扫描完成 — 共 70 个账号，208.2 秒
════════════════════════════════════════════════════════════
  匹配: 48
  移动: 48
  未匹配: 22
  失败: 0
════════════════════════════════════════════════════════════

匹配的账号：
────────────────────────────────────────────────────────────────────────────────
邮箱                                      主题                            状态
────────────────────────────────────────────────────────────────────────────────
ZappavignaIvonne149@outlook.com         Your temporary OpenAI verifi  ✓ 已移动
HayaDalton55@outlook.com                Tu código temporal de verifi  ✓ 已移动
LanglandsBeckers91@outlook.com          你的 OpenAI 临时验证码               ✓ 已移动
PhilippaYorks0250@outlook.com           Il tuo codice di verifica te  ✓ 已移动
...
```

## 配置文件说明

`verify-patterns.json` 控制验证邮件的匹配规则。新增语种只需加一行：

```json
{
  "patterns": [
    { "lang": "en", "re": "verif(y|ication)\\s*code" },
    { "lang": "zh", "re": "验证码" },
    { "lang": "de", "re": "bestätigungscode|verifizierungscode" },
    { "lang": "it", "re": "codice di verifica|codice.*temporaneo" }
  ]
}
```

- `lang`：语种标识（仅供阅读，不影响匹配逻辑）
- `re`：正则表达式字符串，用于匹配邮件主题 + 正文预览（不区分大小写）
- 添加新语种：找到该语言"验证码"的关键词，写成正则加到数组里即可
- 规则按顺序逐条匹配，命中任意一条即判定为验证邮件

### 内置支持的语种

| 语种 | 匹配关键词示例 |
|------|---------------|
| 英语 | verification code, verify your email, temporary code |
| 中文 | 验证码 |
| 德语 | Bestätigungscode, Verifizierungscode |
| 法语 | code de vérification, code temporaire |
| 西班牙语 | código de verificación |
| 意大利语 | codice di verifica, codice temporaneo |
| 葡萄牙语 | código de verificação |
| 俄语 | код подтвержден |
| 日语 | 認証コード, 確認コード |
| 韩语 | 인증 코드 |
| 阿拉伯语 | رمز التحقق |
| 土耳其语 | doğrulama kodu |

## 注意事项

- 脚本每批扫描 10 个账号，每个账号间隔 2 秒（Worker 端控制），70 个账号约 3.5 分钟
- 同一个关键词重复扫描是安全的，已移动的账号不会被重复操作
- 先用 `--dry-run` 预览，确认无误后再执行移动
- API Key 等同于邮箱读取权限，不要分享给他人
