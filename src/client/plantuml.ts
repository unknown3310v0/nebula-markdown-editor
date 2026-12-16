/**
 * PlantUML preview rendering.
 *
 * The original page rendered PlantUML locally with @plantuml/core. In DSH the
 * PlantUML diagram plugin already owns that job and exposes a same-origin proxy
 * at /nebula-plantuml/render (so the browser never talks to an internal server
 * directly). Reusing it keeps this plugin small; the dialog falls back to the
 * original error message when the proxy is unavailable.
 */

export const PLANTUML_RENDER_ENDPOINT = '/nebula-plantuml/render'

function base64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function withDefaultFont(code: string): string {
  if (/skinparam\s+defaultFontName/i.test(code)) return code
  const font = '\nskinparam defaultFontName "Microsoft YaHei,SimHei,Arial Unicode MS"\n'
  return code.replace(/(@startuml[^\n]*)/i, '$1' + font)
}

/**
 * Render PlantUML source and return an image URL (data URL or served URL).
 * The proxy accepts base64 UTF-8 text and answers { code: 200, data: ... }.
 */
export async function renderPlantUmlToImageUrl(code: string): Promise<string> {
  const response = await fetch(PLANTUML_RENDER_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ encoded: base64Utf8(withDefaultFont(code)) }),
  })
  if (response.status === 404 || response.status === 405) {
    throw new Error('渲染代理未启用：请设置 NEBULA_PLANTUML_URL 后重启 DSH')
  }
  if (response.status === 413) {
    const text = await response.text()
    let message = ''
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? ''
    } catch {
      // keep the default message below
    }
    throw new Error(message || '图表源码过大，请拆分成多个图')
  }
  if (!response.ok) throw new Error(`渲染代理返回 ${response.status}`)
  const text = await response.text()
  if (text.length === 0) throw new Error('渲染代理返回空响应')
  let body: { code?: number; message?: string; data?: string }
  try {
    body = JSON.parse(text) as { code?: number; message?: string; data?: string }
  } catch {
    throw new Error('渲染代理返回了非 JSON 内容')
  }
  if (body.code !== 200 || !body.data) throw new Error(body.message || '渲染服务未返回图片')
  const data = String(body.data)
  return data.startsWith('data:image') ? data : `data:image/png;base64,${data}`
}
