/**
 * Bridge that mounts a single Vue component (markstream-vue's `MarkdownRender`)
 * inside the React panel.
 *
 * Why a bridge instead of a full Vue rewrite: the reference implementation and
 * every style rule it ships are written against markstream-vue, which is a Vue
 * package. Keeping the renderer as-is preserves that work; the panel itself
 * stays React, which is what the host slot system expects.
 *
 * Implementation notes:
 * - `createApp` is imported from the *same* `vue` copy that markstream-vue was
 *   bundled against, so the two share one reactivity system.
 * - The Vue app owns a detached element that React mounts once; props flow
 *   through a reactive proxy so re-renders never recreate the app.
 * - Unmounting disposes the app, releasing every component effect it created.
 */
import * as Vue from 'vue'
import { loadMermaidEngine } from './mermaidEngine'

export type RendererApi = {
  MarkdownRender: any
  enableKatex: () => void
  enableMermaid: (loader?: () => Promise<unknown> | unknown) => void
  setDefaultMathOptions: (options: Record<string, unknown>) => void
}

/** Props handed to markstream's `MarkdownRender` on every update. */
export type RendererProps = {
  content: string
  isDark: boolean
  /** Scopes custom components / styles, as the original page did (chat / chat-fullscreen). */
  customId?: string
  /** Stable per-node key prefix, matching the original page's message keys. */
  indexKey?: string | number
  final?: boolean
}

let apiPromise: Promise<RendererApi> | null = null

/**
 * Load markstream-vue lazily.
 *
 * The renderer pulls in the syntax highlighter and its grammars, which is far
 * heavier than the panel chrome. Loading it only when the panel first renders
 * keeps the module table free of that weight for users who never open it.
 */
export function loadRenderer(): Promise<RendererApi> {
  if (apiPromise === null) {
    apiPromise = import('markstream-vue').then((mod: any) => {
      const api: RendererApi = {
        MarkdownRender: mod.MarkdownRender ?? mod.default,
        enableKatex: mod.enableKatex ?? (() => {}),
        enableMermaid: mod.enableMermaid ?? (() => {}),
        setDefaultMathOptions: mod.setDefaultMathOptions ?? (() => {}),
      }
      // Optional peers are enabled once per page; both calls are idempotent.
      api.enableKatex()
      // The engine is passed explicitly: markstream's default loader would
      // `import('mermaid')`, which cannot resolve in this bundle.
      api.enableMermaid(() => loadMermaidEngine())
      // Same math options as the original page: a standalone `!` must not be
      // escaped (factorials), and incomplete delimiters are tolerated while
      // the writer is still typing.
      api.setDefaultMathOptions({ escapeExclamation: false, strictDelimiters: false })
      return api
    })
  }
  return apiPromise
}

export type VueHost = {
  props: Vue.ShallowRef<RendererProps>
  mount: (container: HTMLElement) => void
  unmount: () => void
}

/** Convert a plain props object into the prop names Vue expects. */
function toVueProps(props: RendererProps): Record<string, unknown> {
  return {
    content: props.content,
    final: props.final ?? true,
    isDark: props.isDark,
    // Match the original editor's <MarkdownRender> bindings:
    // custom-id / index-key (chat surfaces), no live-node cap, no typewriter,
    // streaming code blocks on, code rendered by the renderer rather than <pre>,
    // settled final content and no fade.
    customId: props.customId,
    indexKey: props.indexKey,
    maxLiveNodes: 0,
    typewriter: false,
    fade: false,
    batchRendering: false,
    codeBlockStream: true,
    renderCodeBlocksAsPre: false,
    themes: ['vitesse-dark', 'vitesse-light'],
    enableMermaid: true,
    codeBlockDarkTheme: 'vitesse-dark',
    codeBlockLightTheme: 'vitesse-light',
  }
}

/** Create the host state; the caller mounts it into a DOM node. */
export async function createVueHost(initial: RendererProps): Promise<VueHost> {
  const api = await loadRenderer()
  const props = Vue.shallowRef<RendererProps>(initial)

  let app: Vue.App | null = null
  let container: HTMLElement | null = null

  return {
    props,
    mount(target: HTMLElement) {
      if (app !== null) return
      container = document.createElement('div')
      container.className = 'me-vue-mount'
      target.appendChild(container)
      app = Vue.createApp({
        render() {
          return Vue.h(api.MarkdownRender, toVueProps(props.value))
        },
      })
      app.mount(container)
    },
    unmount() {
      if (app !== null) {
        app.unmount()
        app = null
      }
      if (container !== null) {
        container.remove()
        container = null
      }
    },
  }
}
