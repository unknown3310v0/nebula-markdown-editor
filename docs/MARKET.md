# DSH 插件市场上架说明

DSH 插件市场（[dsh-market](https://github.com/dsh-market/dsh-market) / `dshmarket`）的目录来源是社区精选列表 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)。插件需要在那个仓库提交一个 PR 才能被市场收录。

## 已准备好的市场资料

- 插件包名：`nebula-markdown-editor`
- npm 上架版本：`0.1.2`
- 仓库：[unknown3310v0/nebula-markdown-editor](https://github.com/unknown3310v0/nebula-markdown-editor)
- 分类：`docs`（Docs & Rendering）
- 市场卡片图标： [`assets/icon-180.png`](../assets/icon-180.png)（180×180，PNG；市场只接受 GitHub 图床上的位图）
- 仓库需添加的 GitHub topic：`dsh-plugin`

## 提交 PR 所需文件

在 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 的 `data/plugins/` 下新建文件：

`data/plugins/unknown3310v0__nebula-markdown-editor.yml`

内容如下（不要加入注释）：

```yaml
url: https://github.com/unknown3310v0/nebula-markdown-editor
name: unknown3310v0/nebula-markdown-editor
category: docs
description:
  en: DSH sidebar Markdown editor ported from Nebula Portal and ZTE co-claw, with live preview, citations, floating outline, fullscreen preview, and image and PlantUML dialogs.
  zh: 移植自星云门户与中兴 co-claw 的 DSH 侧边栏 Markdown 编辑器，支持实时预览、Citation 引用、悬浮目录、全屏预览、图片与 PlantUML 弹窗。
icon: https://raw.githubusercontent.com/unknown3310v0/nebula-markdown-editor/main/assets/icon-180.png
```

## 提交前检查清单

- [ ] 仓库是公开的，且创建已满 1 天（本仓库创建于 2026-12-16 17:01 CST，2026-12-17 17:01 后满足）。
- [ ] `package.json` 声明了 `dsh.bundle.patch`，且 `cordis.patch.yml` 存在。
- [ ] 当前 `package.json` 与 npm `latest` 都能安装：`dsh plugin --profile <profile> add nebula-markdown-editor@0.1.2`。
- [ ] 仓库已添加 GitHub topic `dsh-plugin`（在仓库主页 About 里编辑）。
- [ ] 市场描述只陈述真实功能，不包含最高级或营销词。
- [ ] `assets/icon-180.png` 能在 GitHub raw 地址公开访问。
- [ ] 已了解发布 24 小时内的版本可能不会被 pnpm 自动解析；立即验证时请指定精确版本号。

## 提交步骤

1. Fork [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)。
2. 添加上面的 YAML 文件（文件名必须与 `url` 生成的 slug 一致）。
3. 提交 PR，标题可以是 `Add nebula-markdown-editor`。
4. 等待 CI 和人工维护者检查；CI 通过不等同于收录，维护者仍会核对代码与描述是否相符。

## 说明

- 市场卡片图标不使用 `icon.svg`：`awesome-dsh-plugin` 只接受 GitHub 托管的位图，`assets/icon-180.png` 已从插件图标生成。
- `0.1.2` 于 2026-12-17 发布；发布满 24 小时前，pnpm 可能静默解析到更旧的 `0.1.1`。市场审核或安装验证请写精确版本 `nebula-markdown-editor@0.1.2`，并建议等 `0.1.2` 发布满 24 小时再提交条目。
- 收录不代表安全审查；README 中的功能声明应保持真实、可核对。
- 以后功能、名称、图标或仓库地址变化时，同步更新本文件、`README.md`、`locale/*.json` 和市场条目。

