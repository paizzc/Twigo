<img src="extension/icon128.png" width="64" alt="Twigo">

# Twigo

[English](README.en.md) · [使用指南](docs/guide.md) · [隐私说明](PRIVACY.md) · [反馈问题](https://github.com/paizzc/Twigo/issues)

Twigo 是用于 Microsoft Edge 桌面版的 ChatGPT 对话地图扩展。你可以从较早的回答继续提问，在同一张图上保留多条思路，再从节点跳回网页原文。

![分支示意图，围绕同一篇论文分别追问实验与结论](docs/map.svg)

## 安装 1.0.0-beta.2

1. 下载 [Twigo-Edge-1.0.0-beta.2.zip](https://github.com/paizzc/Twigo/raw/main/downloads/Twigo-Edge-1.0.0-beta.2.zip)（[SHA-256](downloads/Twigo-Edge-1.0.0-beta.2.zip.sha256)）。解压到准备长期保留的位置。
2. 在 Edge 地址栏打开 `edge://extensions/`，启用开发人员模式，点击「加载解压缩的扩展」，选择含有 manifest.json 的 Twigo 文件夹。下载整个源码仓库的用户请选择 extension 文件夹。
3. 打开 ChatGPT 会话，点击工具栏中的 Twigo。建议先看示例，再连接网页。只想看图时，在地图视图中勾选「仅浏览，禁用网页发送」。

这是通过 GitHub 手动分发的测试版。升级前备份布局，在原目录更新文件并重新加载扩展。换目录或移除扩展可能导致本地布局无法访问。

## 在地图里工作

- 点击节点定位原文、全屏阅读或新建分支。拖动节点调整布局，横向和纵向分别保存。
- 用当前路径、仅看提问、问答组等视图浏览长对话。可关闭阅读位置跟随。
- 导入本地 JSON，制作卡片和标注，按节点、分支或会话导出。关闭前请自行导出要保留的内容。

**分支会在原网页留下消息。** Twigo 在同一聊天末尾追加带标记的问题，切换分支时只额外引用上一轮原提问，发送前可以检查全文。不会编辑旧消息、创建新聊天或调用额外付费 API。所有分支共享 ChatGPT 上下文，模型可能受到旁支影响。仅切换查看节点不会发送。

## 开发

使用 Node.js 24，无需安装依赖。在仓库根目录运行以下命令。

~~~sh
npm test
npm run build
~~~

产物位于 dist 目录。详见[贡献指南](CONTRIBUTING.md)、[验收清单](docs/qa.md)和[版本记录](CHANGELOG.md)。

[MIT](LICENSE) · [使用说明与限制](TERMS.md) · [安全反馈](SECURITY.md)。本项目由社区独立开发，与 OpenAI 和 Microsoft 无隶属关系。
