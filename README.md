# nebula-markdown-editor

DSH 侧边栏 Markdown 在线编辑器插件：左编辑、右预览，界面和功能还原自原项目的 Markdown 在线编辑器页面（分栏、Citation 引用、浮动目录、全屏预览、图片/PlantUML 图表弹窗、撤销重做）。

功能说明见 [`docs/DETAIL.md`](docs/DETAIL.md)。

## 来源与原项目

本插件是 **星云门户**（[Nebula 门户](https://nebulacoder.dev.zte.com.cn/)）以及 **中兴 co-claw** 上同款「Markdown 在线编辑器」的 DSH 侧边栏版本。界面、交互和默认示例文档均以原项目为基准；本仓库将其移植为 DSH 插件，保留分栏编辑/预览、Citation 引用、浮动目录、全屏预览、图片与 PlantUML 图表弹窗、主题切换等能力。

在线入口：[星云门户](https://nebulacoder.dev.zte.com.cn/)

## 目录结构

```
nebula-markdown-editor/
├── package.json          # bundle + client 清单
├── cordis.patch.yml      # 插入的插件行（行名必须为裸包名）
├── build.mjs             # esbuild 构建：Host ESM + Client 冻结模块
├── scripts/
│   └── sync-renderer-css.mjs # 把 markstream-vue 的 CSS 生成进 src（构建前自动跑）
├── tests/                # 纯函数回归测试（node --test）
├── icon.svg              # 侧栏图标与插件列表图标
├── locale/{zh,en}.json   # 插件标题/描述/详情
├── docs/DETAIL.md        # 插件详情页正文
├── src/
│   ├── index.ts          # Host 半（仅声明身份）
│   └── client/
│       ├── index.tsx         # 注册 sidebar.panellist + main
│       ├── EditorPanel.tsx   # 面板：顶栏、分栏、快捷栏、Citation、目录、全屏与各类弹窗
│       ├── vueHost.ts        # 把 Vue 组件（markstream-vue）挂进 React
│       ├── mermaidEngine.ts  # 从应用取得 Mermaid 引擎并交给渲染器
│       ├── previewDom.ts     # 预览 DOM 增强：Citation、目录锚点、图表按钮、Mermaid 状态检查
│       ├── plantuml.ts       # 通过应用 PlantUML 渲染代理生成预览图
│       ├── panelStyles.ts    # 从原页面 CSS 转换来的面板样式（me- 前缀、me-root 作用域）
│       ├── markstreamStyles.ts # 生成的渲染器样式表（勿手改）
│       ├── textEdits.ts      # 纯函数：加粗/标题/引用/代码块等编辑操作
│       ├── history.ts        # 纯函数：撤销/重做栈（连续输入合并、内存上限）
│       ├── styles.ts         # 面板额外样式 + 原页面样式入口
│       └── defaultMarkdown.ts# 首屏示例文档
└── lib/                  # 构建产物（不提交修改）
```

## 开发

```bash
npm install
npm run build           # 同步渲染器 CSS，产出 lib/index.js 与 lib/client.js
npm test                # 纯函数回归测试
```

升级 `markstream-vue` 后必须重新 `npm run build`：它的样式表被生成进
`src/client/markstreamStyles.ts` 并随构建一起刷新，否则升级只换 JS、不换 CSS。

改完客户端代码后，刷新页面即可（构建产物由 Client 模块系统按 mtime 重新组合）。

## 安装

本地开发目录安装：

```bash
dsh plugin --profile <profile> add /path/to/nebula-markdown-editor
```

发布到 npm 后：

```bash
dsh plugin --profile <profile> add nebula-markdown-editor
```

或在应用内 **插件 → 添加插件 → 本地目录**。

兼容性：`engines.dsh` 声明支持 `>=0.2.0-rc.1 <0.4.0-0`（覆盖 DSH 0.2.x / 0.3.x 及其预发布版本）。

## 设计要点

- **渲染内核锁定 markstream-vue（Vue 3）**，通过 `vueHost.ts` 挂在 React 面板里。
  这样现有的渲染与样式经验可以继续用，而面板本身仍是宿主期望的 React 组件。
- **样式对齐原页面**：`panelStyles.ts` 直接从原 `MarkdownEditorView.vue` 的 scoped CSS 转换而来（类名加 `me-` 前缀、全部限定在 `.me-root` 下），保留原页面的浅/深色配色与布局；面板根节点随应用主题加 `dark` 类。
- **主题切换走宿主服务**：插件 `inject` 增加 `theme`，顶栏「深色/浅色」调用 `theme.setTheme(...)` 切换应用主题；同时监听 DSH 的 `body[data-ds-dark-theme]` 属性同步明暗。
- **预览排版跟随 DSH**：在 `styles.ts` 里覆盖 markstream-vue 的 `--ms-text-*` / `--ms-leading-*` / `--ms-flow-*` 变量（定义在 renderer 根 `.markstream-vue.markdown-renderer` 上，内联与全屏都覆盖），正文/标题字号和块间距对齐 DSH 内容字号与 Markdown 排版尺度；表格的 `--ms-flow-table-y` 归零，因为它的 `.table-node-wrapper`（BFC）会把内部表格 margin 变成额外空白。
- **预览增强沿用原页面的 DOM 后处理**：Citation 编号按钮、PlantUML 预览按钮、目录锚点和 Mermaid 错误提示，都由 `previewDom.ts` 在渲染后注入（用 `data-*` 标记保证幂等，MutationObserver 合并到每帧一次），与 markstream-vue 的内部类名耦合，升级渲染器时需要复核。
- **Mermaid 引擎向应用借**：渲染器默认 `import('mermaid')`，浏览器 bundle 里没有裸模块解析，
  必然失败。这里通过 `enableMermaid(loader)` 注入 `/nebula-mermaid/vendor/mermaid.js`
  （由图表插件提供的经典脚本，执行后挂到 `window.mermaid`），页面已有 `window.mermaid` 时直接复用；
  不在包里再塞一份 3MB 运行时。缺失时如实显示源码/错误提示。
- **PlantUML 复用应用渲染代理**：不自带 TeaVM 引擎，弹窗通过同源 `POST /nebula-plantuml/render`
  （DSH PlantUML 图表插件提供，地址由 `NEBULA_PLANTUML_URL` 配置）取图；代理不可用时在弹窗里显示错误原因。
- **渲染器的 CSS 必须先于覆盖样式落地**：`index.css` 通过生成模块静态引入并先插入 `<head>`，
  否则面板只剩覆盖规则，图表/代码块布局是坏的。
- **编辑操作都是纯函数**（`textEdits.ts`），行为与原文页面一致（选区规则、空选区占位、代码块模板、标题文本整段选中），`tests/` 覆盖快捷键转换与目录提取的边界。
- **撤销栈自己维护**：受控 textarea 整体替换 `value` 会丢掉浏览器的原生撤销栈，所以
  `history.ts` 记录 `{text, selection}` 快照；快捷栏操作、粘贴、导入各算一步，连续打字合并成一步
  （只有同方向的单字符编辑才合并）。`Ctrl/Cmd+Z`、`Ctrl/Cmd+Shift+Z`（或 `Ctrl+Y`）由面板接管，
  右键菜单的撤销通过 `beforeinput` 的 `historyUndo/historyRedo` 走同一套栈。
- **草稿写入失败必须可见**：配额满或隐私模式下列表里存在旧草稿，静默失败意味着下一次刷新
  用旧内容覆盖新内容。失败时顶栏显示「未保存」并拦截刷新。
- **图表按钮的注入是幂等的**：原页面按 `node-slot[data-node-type="code_block"]`、`pre` 等结构找代码块；markstream-vue 2.x 会复用或替换 header，因此每次增强都检查按钮是否已存在于当前 header，而不是只信 `data-*` 标记。

## 已知限制

见 [`docs/DETAIL.md`](docs/DETAIL.md#已知限制)：本版只读（不落盘）、草稿存 `localStorage`、Mermaid 依赖应用里的图表插件、PlantUML 依赖应用的渲染代理。

预览在输入停顿约 0.2 秒后刷新（持续输入时最长 0.5 秒），每次仍是全量渲染；
大文档（数千行以上）的首次渲染和滚动会比中等文档慢。
