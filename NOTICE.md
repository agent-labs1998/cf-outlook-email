# 来源与许可说明

本仓库 `agent-labs1998/cf-outlook-email` 是 [roseforyou/cf-outlook-email](https://github.com/roseforyou/cf-outlook-email) 的二开（fork）版本，保留上游来源与 Git 历史。

## 与上游的关系

- **上游基线**：`c3fd549`（2026-07-27，含 i18n / combobox / D1 分批 / 批量测试 / 安全修复）
- **本仓库增量**（在 `upstream/main` 之上）：
  - `POST /api/external/scan-verify` — 多语言验证码批量扫描 + 自动分组
  - `POST /api/external/search-mails` — 跨账号只读邮件搜索（子请求预算感知）
  - `tools/scan/`、`tools/openai-scanner/` — 配套扫描脚本
  - 邮件搜索改为 Worker 本地过滤（绕开部分账号 Graph `$search` 400）
  - 邮件页：账号分组过滤 + 精确匹配自动选中（移植到上游 combobox）
  - 文档：`docs/INDEX.md`、`docs/OPERATIONS.md`、`docs/CHANGELOG.md`

## 许可

上游采用 GPL-3.0-or-later，本仓库沿用（见 [LICENSE](./LICENSE)）。上游代码版权归原作者及贡献者所有；本仓库增量部分同样以 GPL-3.0-or-later 发布。

同步上游：`git fetch upstream && git merge upstream/main`。接口变更见 [docs/API.md](./docs/API.md)，运维入口见 [docs/INDEX.md](./docs/INDEX.md)。
