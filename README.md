# benlay tools — 自动登录 / 自动填充 Chrome 扩展

一个 Manifest V3 的 Chrome 扩展，用于自动化常见登录与验证码填充流程：

- **Makeshop 验证码自动填充** —— 从 Gmail（只读权限）读取 Makeshop 发来的验证码并自动填入表单
- **自动登录** —— 支持 Freee / AWS / kintone（生产 + 开发）的用户名、密码、TOTP 两步验证码自动填充
- **PTK 自动插入** —— 按域名映射自动插入 PTK 值
- **统一自动登录系统** —— 通过弹窗(popup)配置任意网站的自动登录规则
- 所有功能均可在扩展弹窗中通过开关单独启用/禁用

## ⚠️ 安全须知（请先阅读）

- **不要把任何真实密码 / OTP 密钥硬编码进源码并提交。** 本仓库已将凭据清空，所有账号信息应通过扩展弹窗填入，保存在浏览器本地的 `chrome.storage` 中。
- `.gitignore` 已排除 `.secrets-backup/`、`*.local.js` 等可能含敏感信息的路径。
- TOTP 种子（OTP 密钥）等同于长期密码，请妥善保管。

## 安装（开发者模式加载）

1. 打开 `chrome://extensions/`
2. 右上角开启「开发者模式」
3. 点击「加载已解压的扩展程序」，选择本项目文件夹
4. 首次使用 Gmail 验证码功能时会触发 Google OAuth 授权（仅 `gmail.readonly`）

> `manifest.json` 中的 `oauth2.client_id` 为该扩展自己的 OAuth 客户端 ID。若你 fork 后自行发布，请替换为你自己的 Google Cloud OAuth 客户端 ID。

## 配置

打开扩展弹窗，填入对应账号的用户名 / 密码 / OTP 密钥（Base32 格式）。详见 [CONFIG_GUIDE.md](CONFIG_GUIDE.md)。

- 安装与初始设置：[SETUP.md](SETUP.md)
- 调试说明：[DEBUG.md](DEBUG.md)

## 文件结构

| 文件 | 说明 |
|------|------|
| `manifest.json` | 扩展清单（MV3） |
| `background.js` | Service worker，负责 Gmail API 调用与读取验证码 |
| `content.js` | 内容脚本，负责检测页面并填充表单 / 自动登录 |
| `otp.js` | TOTP（基于时间的一次性密码）生成 |
| `popup.html` / `popup.js` | 扩展弹窗 UI 与配置逻辑 |
| `icon16/48/128.png` | 扩展图标 |
| `create-icons.html` | 生成图标的辅助页面 |

## 权限说明

- `activeTab` / `scripting`：在当前页面注入并执行填充逻辑
- `storage`：本地保存账号配置与开关状态
- `identity` + `host_permissions: googleapis.com`：通过 OAuth 读取 Gmail 中的验证码邮件（只读）

## 许可

尚未指定开源许可。如需对外开放，请在仓库中添加 `LICENSE` 文件（例如 MIT）。
