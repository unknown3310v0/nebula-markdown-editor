/**
 * DOM-side enhancements for the rendered Markdown preview.
 *
 * These mirror the original Markdown 在线编辑器 page: citation markers become
 * numbered buttons, the outline (目录) is built from the *rendered* headings and
 * matched back to editor offsets, PlantUML blocks get a preview button,
 * and Mermaid failures turn into a readable message. The renderer is Vue but
 * the DOM is plain HTML, so these helpers are framework-free and testable.
 */
import type { Heading } from './textEdits'

export type CatalogueItem = {
  anchor: string
  title: string
  level: number
  sourceOffset: number | null
}

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6'
const CITATION_PATTERN = /\[citation:(\d+)\]/g

export function normalizeHeadingText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function insideSkippedCitationContainer(node: Node): boolean {
  const element = node.parentElement
  if (element === null) return false
  return element.closest('pre, code, script, style, textarea, .tooltip[data-citation]') !== null
}

/**
 * Replace `[citation:n]` text with the original numbered button + tooltip.
 * Built with DOM nodes (not innerHTML) so text that merely looks like HTML is
 * never parsed. Text inside code blocks is left alone.
 */
export function renderCitations(container: HTMLElement): void {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []
  let current = walker.nextNode()
  while (current !== null) {
    const text = current.textContent ?? ''
    if (text.includes('[citation:') && !insideSkippedCitationContainer(current)) {
      textNodes.push(current as Text)
    }
    current = walker.nextNode()
  }
  for (const textNode of textNodes) {
    const text = textNode.textContent ?? ''
    CITATION_PATTERN.lastIndex = 0
    if (!CITATION_PATTERN.test(text)) continue
    CITATION_PATTERN.lastIndex = 0
    const fragment = document.createDocumentFragment()
    let lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = CITATION_PATTERN.exec(text)) !== null) {
      if (match.index > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, match.index)))
      }
      const tooltip = document.createElement('span')
      tooltip.className = 'tooltip'
      tooltip.dataset.citation = match[1]
      const button = document.createElement('button')
      button.className = 'circle-button'
      button.type = 'button'
      button.textContent = match[1]
      const hint = document.createElement('span')
      hint.className = 'tooltiptext'
      hint.textContent = '点击查看引用来源'
      tooltip.append(button, hint)
      fragment.appendChild(tooltip)
      lastIndex = match.index + match[0].length
    }
    if (lastIndex < text.length) fragment.appendChild(document.createTextNode(text.slice(lastIndex)))
    textNode.parentNode?.replaceChild(fragment, textNode)
  }
}

/** Find `language-*` on an element (the renderer puts it on `<pre>` or `<code>`). */
function languageOf(element: Element | null): string | null {
  if (element === null) return null
  for (const cls of Array.from(element.classList)) {
    if (cls.startsWith('language-')) return cls.slice('language-'.length).toLowerCase()
  }
  return null
}

/** Language of one code-block slot, as the original detector understood it. */
export function detectCodeBlockLang(slot: Element): string {
  if (slot.querySelector('.mermaid-block-container') !== null) return 'mermaid'
  const header = slot.querySelector('.code-block-header')
  if (header !== null) {
    for (const span of Array.from(header.querySelectorAll('span'))) {
      const label = (span.textContent ?? '').trim().toLowerCase()
      if (label === 'mermaid') return 'mermaid'
      if (label === 'plantuml' || label === 'puml') return 'plantuml'
    }
  }
  const fromMarkup = languageOf(slot.querySelector('pre')) ?? languageOf(slot.querySelector('code'))
  if (fromMarkup !== null) {
    if (fromMarkup === 'puml') return 'plantuml'
    return fromMarkup
  }
  const headerText = (header?.textContent ?? '').trim().toLowerCase()
  if (headerText.includes('mermaid')) return 'mermaid'
  if (headerText.includes('plantuml') || headerText.includes('puml')) return 'plantuml'
  return ''
}

/** All PlantUML fences in source order (original `extractAllPlantUMLCodes`). */
export function extractAllPlantUmlCodes(markdownText: string): string[] {
  const pattern = /```(?:plantuml|puml)\s*\r?\n([\s\S]*?)\r?\n?```/g
  const result: string[] = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(markdownText || '')) !== null) {
    result.push(match[1].trim())
  }
  return result
}

/**
 * Build the outline from rendered headings, matching each back to the source
 * heading of the same level/title (the k-th occurrence matches the k-th).
 * Assigns `data-md-anchor` so the outline can scroll the right element.
 */
export function buildCatalogue(container: HTMLElement, sourceHeadings: Heading[]): CatalogueItem[] {
  const byKey = new Map<string, Heading[]>()
  for (const heading of sourceHeadings) {
    const key = `${heading.level}_${normalizeHeadingText(heading.title)}`
    const list = byKey.get(key)
    if (list === undefined) byKey.set(key, [heading])
    else list.push(heading)
  }
  const counters = new Map<string, number>()
  const items: CatalogueItem[] = []
  const headings = Array.from(container.querySelectorAll<HTMLElement>(HEADING_SELECTOR))
  headings.forEach((element, index) => {
    const title = normalizeHeadingText(element.textContent ?? '')
    if (title.length === 0) return
    const level = Number(element.tagName.slice(1)) || 1
    const key = `${level}_${title}`
    const matches = byKey.get(key) ?? []
    const occurrence = counters.get(key) ?? 0
    counters.set(key, occurrence + 1)
    const anchor = `toc_${index}`
    element.dataset.mdAnchor = anchor
    const heading = matches[occurrence]
    items.push({ anchor, title, level, sourceOffset: heading === undefined ? null : heading.offset })
  })
  return items
}

/** Give a second preview container (fullscreen) the same anchors as the outline. */
export function syncAnchors(container: HTMLElement, items: CatalogueItem[]): void {
  const byKey = new Map<string, HTMLElement[]>()
  for (const element of Array.from(container.querySelectorAll<HTMLElement>(HEADING_SELECTOR))) {
    const title = normalizeHeadingText(element.textContent ?? '')
    const level = Number(element.tagName.slice(1))
    if (title.length === 0 || !level) continue
    const key = `${level}_${title}`
    const list = byKey.get(key)
    if (list === undefined) byKey.set(key, [element])
    else list.push(element)
  }
  const counters = new Map<string, number>()
  for (const item of items) {
    const key = `${item.level}_${item.title}`
    const elements = byKey.get(key) ?? []
    const occurrence = counters.get(key) ?? 0
    counters.set(key, occurrence + 1)
    const element = elements[occurrence]
    if (element !== undefined) element.dataset.mdAnchor = item.anchor
  }
}

/** The Mermaid renderer's error message, replacing an empty diagram container. */
export function checkMermaidRenderStatus(container: HTMLElement): void {
  const blocks = Array.from(container.querySelectorAll<HTMLElement>('div._mermaid'))
  for (const block of blocks) {
    if (block.dataset.checkScheduled === 'true') continue
    // markstream 2.x renders diagrams lazily: a block below the fold stays in
    // "pending" mode with no SVG yet. Treating that as a failure would paint an
    // error over a diagram that simply has not been scheduled. Only a block
    // that has actually attempted a preview can be diagnosed as broken.
    const owner = block.closest('.mermaid-block-container')
    if (owner !== null) {
      const mode = owner.getAttribute('data-markstream-mode')
      if (mode === 'pending' || owner.hasAttribute('data-markstream-pending') || owner.classList.contains('is-rendering')) continue
    }
    block.dataset.checkScheduled = 'true'
    window.setTimeout(() => {
      if (block.dataset.mermaidErrorProcessed === 'true') return
      if (block.querySelector('svg') !== null) return
      block.dataset.mermaidErrorProcessed = 'true'
      const error = document.createElement('div')
      error.className = 'mermaid-render-error'
      error.style.display = 'flex'
      error.style.flexDirection = 'column'
      error.style.alignItems = 'center'
      error.style.justifyContent = 'center'
      error.style.padding = '20px'
      const icon = document.createElement('span')
      icon.textContent = '⚠'
      icon.style.fontSize = '32px'
      icon.style.color = '#a52a2a'
      const message = document.createElement('p')
      message.style.marginTop = '8px'
      message.style.fontWeight = '500'
      message.style.fontSize = '14px'
      message.textContent = '渲染失败：代码可能存在格式错误。'
      error.append(icon, message)
      block.replaceChildren(error)
    }, 800)
  }
}

/** Remove overflow clipping around Mermaid headers, as the original page did. */
export function unclipMermaidBlocks(container: HTMLElement): void {
  for (const header of Array.from(container.querySelectorAll('.mermaid-block-header'))) {
    const parent = header.parentElement
    if (parent?.classList.contains('overflow-hidden')) parent.classList.remove('overflow-hidden')
  }
}

/** Helper for the click handler: find a rendered heading for an outline item. */
export function findHeadingElement(container: HTMLElement, item: { anchor: string; title: string; level: number }): HTMLElement | null {
  const byAnchor = container.querySelector<HTMLElement>(`[data-md-anchor="${item.anchor}"]`)
  if (byAnchor !== null) return byAnchor
  const candidates = container.querySelectorAll<HTMLElement>(`h${item.level}`)
  for (const candidate of Array.from(candidates)) {
    if (normalizeHeadingText(candidate.textContent ?? '') === item.title) return candidate
  }
  return null
}

/** Normalize a `#hash` title link the way the original page matched anchors. */
export function normalizeAnchorCompareText(text: string): string {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, '-')
}

/** Language of a bare `<pre>` fallback block (renderer puts language-* on pre/code). */
export function detectPreLanguage(pre: Element): string {
  const language = languageOf(pre) ?? languageOf(pre.querySelector('code'))
  if (language === null) return ''
  return language === 'puml' ? 'plantuml' : language
}
