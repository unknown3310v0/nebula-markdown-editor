/**
 * Mermaid engine discovery.
 *
 * markstream-vue renders a ```mermaid fence by calling whatever loader was
 * registered through `setMermaidLoader`. Left alone it `import()`s the bare
 * specifier `mermaid`, which always fails in a browser bundle: there is no bare-
 * specifier resolver here, and bundling a second 3 MB copy of the engine to
 * serve an editor that may never show a diagram is not worth it.
 *
 * The application ships the engine at a fixed same-origin path, but it is a
 * *classic* script, not a module: the diagram plugin rewrites the vendored ESM
 * tail into `window.mermaid = <engine default export>`. A dynamic `import()` of
 * that URL therefore yields an empty namespace (the trailing `export{}` only
 * names internal bindings), which is how a first fix here produced
 * "Failed to render diagram: e.render is not a function". The working contract
 * is: insert a <script>, then read the page global.
 *
 * Discovery is lazy and cached: the first mermaid fence triggers it, and a
 * failure is remembered so a broken engine costs one failed request, not one
 * per fence.
 */

/** Same-origin path the application serves the engine from. */
export const MERMAID_VENDOR_URL = '/nebula-mermaid/vendor/mermaid.js'

/** The little of the Mermaid API this module relies on. */
type MermaidEngine = { initialize?: (config: Record<string, unknown>) => void }

let enginePromise: Promise<unknown> | null = null

function pageEngine(): MermaidEngine | null {
  if (typeof window === 'undefined') return null
  const scope = window as unknown as Record<string, unknown>
  const candidate = scope.mermaid ?? scope.__mermaid
  return candidate !== null && typeof candidate === 'object' ? (candidate as MermaidEngine) : null
}

/** Load one classic script; resolves when it has run, rejects on error. */
function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = url
    tag.async = true
    tag.onload = () => resolve()
    tag.onerror = () => reject(new Error(`无法加载 ${url}`))
    document.head.appendChild(tag)
  })
}

/**
 * Load the engine once per page.
 *
 * Resolves to the shape markstream's default loader produced for
 * `import('mermaid')` — a namespace whose `default` is the engine — so the
 * block renderer needs no special case.
 */
export function loadMermaidEngine(): Promise<unknown> {
  if (enginePromise !== null) return enginePromise
  enginePromise = (async () => {
    const existing = pageEngine()
    if (existing !== null) return { default: existing }
    await loadScript(MERMAID_VENDOR_URL)
    const loaded = pageEngine()
    if (loaded === null) {
      throw new Error('Mermaid 引擎脚本已加载但没有挂上 window.mermaid')
    }
    return { default: loaded }
  })().catch((error: unknown) => {
    // Keep the rejection stable for the page's lifetime instead of retrying per
    // fence; the message names the URL so the console warning is actionable.
    const stable = Promise.reject(error)
    stable.catch(() => {})
    enginePromise = stable
    throw error
  })
  return enginePromise
}

/** Reset the cache; for tests and for a host that swaps the engine at runtime. */
export function resetMermaidEngine(): void {
  enginePromise = null
}
