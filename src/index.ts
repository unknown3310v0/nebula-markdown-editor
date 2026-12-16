/**
 * Host half: the editor is a pure browser-side surface, so the Host only
 * declares the plugin identity. No route, no file access, no background work.
 */
export const name = 'nebula-markdown-editor'

export function apply() {
  console.log('[nebula-markdown-editor] host half loaded')
}
