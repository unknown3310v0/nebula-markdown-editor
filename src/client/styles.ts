/**
 * Stylesheet for the editor panel.
 *
 * The bulk of the rules is the original Markdown 在线编辑器 page CSS, ported in
 * `panelStyles.ts` (class names prefixed `me-`, every selector scoped under
 * `.me-root`). This module only adds the few rules that page did not need:
 * the Vue mount wrapper, the loading/empty message, and the small "draft not
 * saved" badge.
 */
import { PANEL_CSS } from './panelStyles'

export const STYLE_ID = 'dsh-markdown-editor/styles'

/** Id of the renderer's own stylesheet; installed before {@link STYLE_ID}. */
export const VENDOR_STYLE_ID = 'dsh-markdown-editor/vendor'

const EXTRA_CSS = `
.me-root .me-header-title {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.me-root .me-unsaved {
  align-self: flex-start;
  color: #b45309;
  border: 1px solid currentColor;
  border-radius: 999px;
  padding: 0 8px;
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}
.me-root.dark .me-unsaved { color: #fbbf24; }
.me-root .me-vue-mount-host, .me-root .me-vue-mount {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  width: 100%;
}
.me-root .me-vue-mount > * {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
}
.me-root .me-empty {
  color: #6b7280;
  font-size: 13px;
  padding: 24px;
  text-align: center;
}
.me-root.dark .me-empty { color: #9ca3af; }
.me-root .me-hidden-input { display: none; }

/* 预览排版：markstream-vue 默认 --ms-text-body: 1rem、--ms-text-h1: 2.25rem，
 * 按根字号（通常 16px）计算，在 DSH 的 14px 内容基准下会明显偏大。
 * 这里把正文/标题 token 对齐 DSH 自己的内容字号（--dsh-content-font-size）
 * 和 markdown 标题尺度（h1 21 / h2 19 / h3 18，默认 14px）。
 * 变量必须覆盖到 renderer 根（.markstream-vue.markdown-renderer）：它在
 * 自己的 .markstream-vue 规则里重新声明了这些 token，只设在最外层容器上会被盖掉。
 * 同时覆盖内联预览与全屏预览。 */
.me-root .me-preview-scroll.markstream-vue,
.me-root .me-fullscreen-body.markstream-vue,
.me-root .me-preview-scroll .markstream-vue.markdown-renderer,
.me-root .me-fullscreen-body .markstream-vue.markdown-renderer {
  /* 字号跟随 DSH 内容字号，标题尺度对齐 DSH 自己的 markdown token */
  --ms-text-body: var(--dsh-content-font-size, 14px);
  --ms-text-h1: calc(21px + var(--dsh-content-font-delta, 0px));
  --ms-text-h2: calc(19px + var(--dsh-content-font-delta, 0px));
  --ms-text-h3: calc(18px + var(--dsh-content-font-delta, 0px));
  --ms-text-h4: var(--dsh-content-font-size, 14px);
  --ms-text-h5: var(--dsh-content-font-size, 14px);
  --ms-text-h6: var(--dsh-content-font-size, 14px);
  /* 行高对齐 DSH：正文 24px、h1 30px、h2 28px、h3 26px（随内容字号增量变化） */
  --ms-leading-body: calc(24px + var(--dsh-content-font-delta, 0px));
  --ms-leading-h1: calc(30px + var(--dsh-content-font-delta, 0px));
  --ms-leading-h2: calc(28px + var(--dsh-content-font-delta, 0px));
  --ms-leading-h3: calc(26px + var(--dsh-content-font-delta, 0px));
  /* 块间距对齐 DSH MarkdownText：段落 16、标题 32/16 或 16/16、列表 16、引用 16、代码块 16、表格 16、分隔线 32 */
  --ms-flow-paragraph-y: 16px;
  --ms-flow-heading-1-mt: 32px;
  --ms-flow-heading-1-mb: 16px;
  --ms-flow-heading-2-mt: 32px;
  --ms-flow-heading-2-mb: 16px;
  --ms-flow-heading-3-mt: 32px;
  --ms-flow-heading-3-mb: 16px;
  --ms-flow-heading-4-mt: 16px;
  --ms-flow-heading-4-mb: 16px;
  --ms-flow-heading-5-mt: 16px;
  --ms-flow-heading-5-mb: 16px;
  --ms-flow-heading-6-mt: 16px;
  --ms-flow-heading-6-mb: 16px;
  --ms-flow-list-y: 16px;
  --ms-flow-list-item-y: 6px;
  --ms-flow-list-indent: 12px;
  --ms-flow-list-indent-mobile: 12px;
  --ms-flow-blockquote-y: 16px;
  --ms-flow-blockquote-indent: 14px;
  --ms-flow-hr-y: 32px;
  --ms-flow-codeblock-y: 16px;
  --ms-flow-diagram-y: 16px;
  /* 表格自带 .table-node-wrapper（BFC），子表格的上下 margin 会变成包裹层内部空白；
   * 因此这里归零，表格与相邻块的间距由相邻块自己的 margin 提供。 */
  --ms-flow-table-y: 0px;
  --ms-flow-table-cell: 8px 12px;
}

/* h4-h6 在 markstream 里用 .heading-node 的 1.25 行高，不是 token；对齐 DSH 的 24px。 */
.me-root .me-preview-scroll .heading-4,
.me-root .me-preview-scroll .heading-5,
.me-root .me-preview-scroll .heading-6,
.me-root .me-fullscreen-body .heading-4,
.me-root .me-fullscreen-body .heading-5,
.me-root .me-fullscreen-body .heading-6 {
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
}

/* 渲染器每个块外面都有 .node-slot/.node-content 包装；首尾块的 margin 要清掉，
 * 否则首段会凭空多出 16px 顶部空白、末块也多出底部空白。 */
.me-root .me-preview-scroll .markdown-renderer > .node-slot:first-child .node-content > :first-child,
.me-root .me-fullscreen-body .markdown-renderer > .node-slot:first-child .node-content > :first-child {
  margin-top: 0 !important;
}
.me-root .me-preview-scroll .markdown-renderer > .node-slot:last-child .node-content > :last-child,
.me-root .me-fullscreen-body .markdown-renderer > .node-slot:last-child .node-content > :last-child {
  margin-bottom: 0 !important;
}

/* 引用块：浏览器 UA 样式会给 blockquote 左右各 40px margin；markstream 只写了上下
 * margin，没有清掉水平方向，所以左侧会凭空多出一大块空白。原项目的全局样式里
 * 有 blockquote 的 margin-left:0，这里补齐左右归零，并把左边框/缩进对齐 DSH 的引用样式。 */
.me-root .me-preview-scroll .blockquote,
.me-root .me-fullscreen-body .blockquote {
  margin-left: 0;
  margin-right: 0;
  border-left-width: 2px;
}

/* 嵌套列表：外层列表 16px，内层列表收紧到 DSH 的 4px。 */
.me-root .me-preview-scroll .list-item .list-node,
.me-root .me-fullscreen-body .list-item .list-node {
  margin-top: 4px;
  margin-bottom: 4px;
}

/* 移动端媒体查询里 markstream 会把列表上下 margin 设成 4/3em，统一回 16px。 */
.me-root .me-preview-scroll .list-node,
.me-root .me-fullscreen-body .list-node {
  margin-top: 16px;
  margin-bottom: 16px;
}
`

export const CSS = PANEL_CSS + EXTRA_CSS