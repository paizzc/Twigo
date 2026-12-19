# 贡献指南

使用 Node.js 24，直接加载 extension 目录。网页适配器位于 chatgpt-page.js，分支规则见 thread.mjs，坐标匹配见 layout.mjs，侧栏入口为 panel.mjs。

提交前运行 npm test 和 npm run build。修改图标后运行 npm run icons。使用合成数据编写回归测试，禁止提交私人对话、导出文件和本机路径。新增权限需说明理由并同步更新隐私文档。

发布时同步 package.json、manifest.json 的 version 与 version_name、版本记录和下载链接。在干净目录构建，将 dist 中对应的 ZIP 和 SHA-256 一并复制到 downloads，核对校验值，执行[人工验收](docs/qa.md)。不要覆盖已发布的同名版本。
