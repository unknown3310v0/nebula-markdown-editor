/**
 * Client half: registers the editor as a sidebar panel.
 *
 * Two registrations share one id, which is how the shell ties a navigation row
 * to a main-column panel:
 *   - `sidebar.panellist` list entry `markdown-editor` -> the icon + label row
 *   - `main` keyed entry `markdown-editor`             -> the panel body
 * Selecting the panel is owned by the shell, so no imperative navigation call
 * is needed here.
 */
import * as React from 'react'
import { EditorPanel } from './EditorPanel'
import { CSS, STYLE_ID, VENDOR_STYLE_ID } from './styles'
import { STYLESHEET } from './markstreamStyles'

const h = React.createElement

/** Panel id shared by the sidebar row and the main-column key. */
const PANEL_ID = 'markdown-editor'

type IconProps = { size?: number; active?: boolean }
type SlotRegistration = {
  name: string
  id?: string
  key?: string
  order?: number
  label?: string | (() => string)
}
type SlotsService = {
  inject: (key: string, callback: () => () => void) => () => void
  register: (options: SlotRegistration, component: (props: never) => React.ReactNode) => () => void
}
type ThemeService = { setTheme?: (id: string) => void }
type ClientContext = {
  slots: SlotsService
  effect: (fn: () => void | (() => void), label?: string) => void
  theme?: ThemeService
}

/**
 * Install the panel stylesheets once and hand back their remover.
 *
 * Order matters: markstream's own stylesheet must land before our theme
 * overrides, because the overrides are equal-specificity and win only by
 * coming later. The renderer's CSS is a static import rather than a runtime
 * fetch of `markstream-vue/dist/index.css`: the client bundle is a frozen
 * module with no bare-specifier resolution at runtime, so the build folds it
 * in (see the generated `markstreamStyles.ts`).
 */
function ensureStyles(): () => void {
  if (typeof document === 'undefined') return () => {}
  const tags: HTMLStyleElement[] = []
  const install = (id: string, css: string) => {
    if (document.getElementById(id) !== null) return
    const tag = document.createElement('style')
    tag.id = id
    tag.dataset.plugin = 'nebula-markdown-editor'
    tag.textContent = css
    document.head.appendChild(tag)
    tags.push(tag)
  }
  install(VENDOR_STYLE_ID, STYLESHEET)
  install(STYLE_ID, CSS)
  return () => {
    for (const tag of tags) tag.remove()
  }
}

/**
 * Sidebar glyph: a document outline with a pen nib, drawn with `currentColor`
 * so it follows the row's own colour in both themes and in the active state.
 */
function PanelIcon(props: IconProps): React.ReactElement {
  const size = props.size ?? 18
  const color = props.active ? 'var(--dsw-alias-brand-primary)' : 'currentColor'
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: color,
      strokeWidth: 1.6,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      style: { display: 'block' },
    },
    h('rect', { x: 3.5, y: 3, width: 12, height: 18, rx: 2 }),
    h('path', { d: 'M6.5 8h6M6.5 12h6M6.5 16h3.5' }),
    h('path', { d: 'M17.5 21l-2.2-2.2 3.9-3.9 2.2 2.2z', fill: color, strokeWidth: 1.2 }),
  )
}

export const name = 'nebula-markdown-editor'
export const inject = ['slots', 'theme']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ensureStyles(), 'markdown-editor: styles')

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      { name: 'sidebar.panellist', id: PANEL_ID, order: 70, label: () => 'Markdown 在线编辑器' },
      PanelIcon as (props: never) => React.ReactNode,
    ),
  )

  // The editor's 深色/浅色 button drives the host theme, as the original page
  // drove Vuetify's theme; pass the theme service so the panel can call it.
  const theme = ctx.theme
  const Panel = () => h(EditorPanel, { theme })
  ctx.slots.inject('main', () =>
    ctx.slots.register(
      { name: 'main', key: PANEL_ID },
      Panel as (props: never) => React.ReactNode,
    ),
  )
}
