# AI 求职助手浏览器插件

面向 BOSS 直聘的 Chromium 浏览器求职沟通辅助插件。插件可读取岗位 JD 和聊天记录、在浏览器本地保存简历，并通过用户配置的 AI 服务生成求职沟通内容。

本项目不会自动发送消息、批量投递或绕过平台风控，生成内容始终由用户确认后使用。

## 核心功能

- 原生 DOM 右下角悬浮面板
- 读取 BOSS 直聘岗位详情文本
- 使用 `chrome.storage.local` 保存简历和 AI 配置
- 通过 OpenAI Chat Completions 兼容接口生成话术
- 内置阿里云百炼、DeepSeek、OpenAI 服务商预设
- 未配置 API Key 或调用失败时自动使用 Mock 结果
- API Key 密码输入、保存后不回显完整内容

## 技术栈

- Chromium Extension Manifest V3
- TypeScript
- Vite 单入口构建
- 原生 DOM Content Script
- `chrome.storage.local`
- Fetch API
- Clipboard API

## 项目结构

```text
src/
  content.ts
manifest.json
vite.config.ts
package.json
```

生产构建：

```bash
pnpm install
pnpm build
```

构建完成后，`dist/` 仅包含：

```text
manifest.json
content.js
```

## 安装插件

### Google Chrome

1. 打开 `chrome://extensions/`。
2. 开启“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择项目的 `dist/` 文件夹。（在release中附有dist文件夹的安装包可进行下载）

### Microsoft Edge

1. 打开 `edge://extensions/`。
2. 开启“开发人员模式”。
3. 点击“加载解压缩的扩展”。
4. 选择项目的 `dist/` 文件夹。（在release中附有dist文件夹的安装包可进行下载）

加载后打开或刷新 BOSS 直聘页面，点击悬浮的“AI 求职助手”按钮。

## 浏览器兼容性

已测试：

- Google Chrome
- Microsoft Edge

理论兼容：

- 其他 Chromium 内核浏览器

暂未适配：

- Firefox
- Safari

项目使用 Manifest V3、Content Script、`chrome.storage.local`、Fetch API、Clipboard API 和 `host_permissions`。这些能力在当前 Chrome 与 Edge 中均可用。其他 Chromium 浏览器可能存在版本或权限策略差异，本项目不承诺全部浏览器均能正常运行。

## 支持的 AI 服务商

当前预设：

- 阿里云百炼
- DeepSeek
- OpenAI
- 自定义 OpenAI 兼容接口

项目统一使用 OpenAI Chat Completions 兼容格式，理论上可接入支持该格式的其他服务商。自定义接口可能受浏览器扩展权限限制；如果请求失败，请确认接口域名权限或改用已支持的预设服务商。

默认配置为阿里云百炼：

```text
API Base URL: https://dashscope.aliyuncs.com/compatible-mode/v1
Model: qwen-plus
API Key: 请在插件面板中填写自己的阿里云百炼 API Key
```

用户可以在插件设置中切换服务商，也可以手动修改 Base URL 和 Model。API Key 由用户自行填写，不应提交到 GitHub。

## 隐私与密钥安全

- API Key 默认值为空，不写入源码、Manifest、README 或构建产物。
- API Key 只保存到 `chrome.storage.local`，保存后不会在输入框中回显。
- 简历默认保存在浏览器本地。
- 只有用户主动点击生成时，简历、岗位 JD 或聊天记录才会发送到用户配置的 API。
- 源码不会通过 console 输出 API Key、简历、岗位 JD 或完整请求体。
- 正式公开发布时，建议通过后端代理管理 API Key。

## 风控说明

- 不自动点击发送按钮。
- 不进行批量自动投递。
- 不尝试绕过招聘平台风控。
- AI 生成内容仅供辅助，使用前应由用户自行确认。
