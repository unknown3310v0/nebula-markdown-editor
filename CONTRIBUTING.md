# 贡献与维护指南

感谢参与 `nebula-markdown-editor`。本文档规范后续更新、兼容性维护、文档同步和发布流程，提交 issue/PR 前请先阅读。

## 开发环境

- Node.js 24+（与当前 DSH 的运行要求保持一致）
- npm（仓库使用 `package-lock.json`）
- 一个可运行的 DSH Web profile，用于手动验证编辑器面板

```bash
npm ci
npm run build
npm test
npm pack --dry-run
```

## 代码约定

- `src/client/markstreamStyles.ts` 和 `lib/` 是生成文件；修改样式请改 `node_modules` 升级/同步脚本或源文件后重新 `npm run build`，不要手改。
- 面板样式从原 `MarkdownEditorView.vue` 的 scoped CSS 转换而来，类名使用 `me-` 前缀并限定在 `.me-root` 下；新增样式避免泄漏到宿主全局。
- `src/client/previewDom.ts` 依赖 markstream-vue 的 DOM 类名和结构；升级渲染器时请重点检查 Citation、目录锚点、PlantUML 按钮和 Mermaid 状态检查。
- 编辑行为集中在 `textEdits.ts`，撤销栈集中在 `history.ts`；修改选区/快捷键/撤销逻辑时同步补充 `tests/`。
- 不新增不必要的大体积运行时依赖；Mermaid / PlantUML 引擎继续复用宿主提供的运行时或代理。
- `package-lock.json` 的 `resolved` 地址必须指向公网 `https://registry.npmjs.org/`；不要提交指向内网 registry 的锁文件。
- 用户可见的默认示例文档保持与原项目一致，修改前确认是产品决定而非顺手编辑。

## 分支、提交与 PR

- 分支建议：`feat/...`、`fix/...`、`docs/...`、`chore/...`、`release/...`。
- 提交信息建议使用 `type(scope): summary`，例如：
  - `feat(editor): add ...`
  - `fix(preview): handle ...`
  - `docs(market): update ...`
  - `chore(ci): ...`
  - `release: v0.1.3`
- 一个 PR 只处理一个主题；不要在同一 PR 里混入无关重构。
- PR 描述请说明变更内容、验证方式和兼容性影响；直接使用仓库的 PR 模板。
- 合并前必须通过 CI；涉及 UI 的变更还需要在 DSH 中手动验证主要路径。

## 提交前检查

- [ ] `npm test` 通过
- [ ] `npm run build` 成功，且生成文件与提交一致
- [ ] `npm pack --dry-run` 清单正常
- [ ] 新增/修改的功能有测试或明确的手动验证记录
- [ ] README、`docs/DETAIL.md`、`locale/*.json`、`docs/MARKET.md` 与实现一致
- [ ] `CHANGELOG.md` 的 `Unreleased` 已更新
- [ ] 兼容版本范围有依据；不要凭感觉扩宽 `engines.dsh`

## DSH 兼容性维护

当前声明：

```json
"dsh": ">=0.2.0-rc.1 <0.5.0-0"
```

当前已在 DSH 0.4.0-rc.1 上验证插件装载与编辑器面板渲染。DSH 的安装检查使用 `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`，所以范围中的 `-0` 用于排除下一个主/次版本的预发布版本。扩宽或收窄范围前：

1. 核对目标版本中 `theme.setTheme`、`sidebar.panellist`、`main` 槽位以及主题 DOM 属性是否存在；
2. 在目标 DSH 版本中实际安装并打开面板，验证基本编辑、预览、主题和目录；
3. 更新 README / `docs/MARKET.md` / `CHANGELOG.md` 的兼容说明。

## 文档维护

- **README.md**：安装、兼容性、迁移、市场入口和仓库导航。
- **docs/DETAIL.md**：功能与限制，面向插件详情页和用户。
- **docs/MARKET.md**：awesome-dsh-plugin 的市场条目与提交检查。
- **locale/zh.json / locale/en.json**：插件标题、描述和详情路径；中英文描述都要更新。
- **CHANGELOG.md**：每次发布前把 `Unreleased` 归入对应版本。

文档中的功能声明必须与代码一致；不要写“未来会支持”当成已有功能。

## 发布流程

1. 在 `main` 上确保工作区干净，运行完整检查：

   ```bash
   npm test
   npm run build
   npm pack --dry-run
   ```

2. 更新版本号（`package.json` 与 `package-lock.json`），并更新 `CHANGELOG.md`。
3. 提交并打 tag：

   ```bash
   git add -A
   git commit -m 'release: vX.Y.Z'
   git tag -a vX.Y.Z -m 'Release X.Y.Z'
   git push origin main --tags
   ```

4. 登录公网 npm 并发布：

   ```bash
   npm login --registry=https://registry.npmjs.org/
   npm publish --registry=https://registry.npmjs.org/
   ```

   按提示完成 2FA/OTP。发布后核对：

   ```bash
   npm view nebula-markdown-editor version --registry=https://registry.npmjs.org/
   ```

5. 新包首次发布时可能出现 npm 的 `0.0.0-stage` 占位版本；等待处理完成并确认 `latest` 为目标版本。
6. 建议在 GitHub 基于 tag 创建 Release，并注明本次变更。
7. 如果本次改了名称、图标、仓库地址或对外描述，同步更新 `docs/MARKET.md` 并提交 awesome-dsh-plugin 更新。

注意：pnpm 可能跳过发布不足 24 小时的新版本；立即安装/验证时请写精确版本号。

## GitHub 设置与维护

- 仓库公开、描述准确；并添加 GitHub topic `dsh-plugin`。
- 启用 CI（`.github/workflows/ci.yml`），并建议把 `main` 分支保护设为必须通过 CI、禁止直接/强制推送。
- 使用 `.github/ISSUE_TEMPLATE/` 的 bug/feature 模板收集复现信息。
- `.github/dependabot.yml` 会按周检查 npm 和 GitHub Actions 更新；涉及 markstream-vue 的 PR 必须重新构建并确认生成 CSS。
- 长期不维护的功能或失效条目要及时从 README 和市场条目里移除，而不是留下误导性说明。

## 安全问题

如果发现可能导致数据丢失、凭据泄露或其他安全问题，请不要在公开 issue 中贴出利用细节；请先通过 GitHub 仓库的私密漏洞报告渠道联系维护者，待修复后再公开说明。
