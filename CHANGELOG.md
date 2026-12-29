# Changelog

本文件记录 `nebula-markdown-editor` 的版本变更。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.1.3] - 2026-12-29

### Added

- GitHub Actions CI：构建、生成文件一致性、单元测试与 `npm pack --dry-run`。
- issue/feature issue 模板、PR 模板与 Dependabot 配置。
- `CONTRIBUTING.md`、`docs/MARKET.md` 和插件市场卡片图标 `assets/icon-180.png`。

### Changed

- `engines.dsh` 上界放宽为 `<0.5.0-0`，覆盖 DSH 0.4.x 及其预发布版本；已在 0.4.0-rc.1 上验证插件装载与编辑器面板渲染。
- 重构 README：增加功能概览、兼容性、旧包名迁移、插件市场入口和维护文档链接。
- 补充 `awesome-dsh-plugin` 收录所需的条目 YAML 与提交前检查清单。
- `package-lock.json` 的 tarball 地址改为公网 npm 源，确保 GitHub Actions 和外部贡献者可直接 `npm ci`。

## [0.1.2] - 2026-12-17

### Changed

- `engines.dsh` 放宽为 `>=0.2.0-rc.1 <0.4.0-0`，覆盖 DSH 0.2.x / 0.3.x 及其预发布版本。
- README 增加 DSH 版本兼容说明；核对 0.2.0-rc.1 起使用的 `theme` / 槽位 API。

## [0.1.1] - 2026-12-16

### Changed

- 同步 README、详情文档与中英文插件描述，说明插件与星云门户 / 中兴 co-claw 同款 Markdown 编辑器的来源关系。

## [0.1.0] - 2026-12-16

### Added

- 首个发布版本：DSH 侧边栏 Markdown 在线编辑器、分栏实时预览、Citation 引用、悬浮目录、全屏预览、图片/PlantUML 弹窗、导入/导出与撤销重做。
