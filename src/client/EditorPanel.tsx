/**
 * The Markdown editor panel.
 *
 * This is the React/DSH port of the original "Markdown 在线编辑器" page
 * (MarkdownEditorView.vue): same layout, toolbar, citation configuration,
 * floating catalogue, fullscreen preview, image/PlantUML/Mermaid dialogs and
 * exported file naming. The rendering kernel is still markstream-vue mounted
 * through `vueHost.ts`; the panel chrome is React.
 *
 * Kept from the previous port because they fix real failures rather than change
 * the target design: the undo/redo history for the controlled textarea, visible
 * "未保存" feedback when a draft write fails, the local Mermaid engine loader,
 * and the renderer stylesheet injection.
 */
import * as React from 'react'
import { createVueHost, type VueHost } from './vueHost'
import {
  extractHeadings,
  insertAtCursor,
  insertCodeBlock,
  insertHeading,
  insertImage,
  insertLink,
  positionOf,
  prefixSelectedLines,
  revealLine,
  wrapSelection,
  type EditResult,
  type Selection,
} from './textEdits'
import { DEFAULT_MARKDOWN, LEGACY_DEFAULT_MARKDOWN } from './defaultMarkdown'
import {
  createHistory,
  currentSnapshot,
  classifyChange,
  record,
  redo as redoHistory,
  undo as undoHistory,
  withSelection,
  type HistoryState,
} from './history'
import {
  buildCatalogue,
  checkMermaidRenderStatus,
  detectCodeBlockLang,
  detectPreLanguage,
  extractAllPlantUmlCodes,
  findHeadingElement,
  normalizeAnchorCompareText,
  renderCitations,
  syncAnchors,
  unclipMermaidBlocks,
  type CatalogueItem,
} from './previewDom'
import { renderPlantUmlToImageUrl } from './plantuml'

const { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } = React

const STORAGE_KEY = 'dsh-markdown-editor:draft'
const SPLIT_STORAGE_KEY = 'markdown-editor-split-pct'
const CATALOGUE_SHOW_KEY = 'catalogueShow'
const CATALOGUE_PINNED_KEY = 'cataloguePinned'
const DEFAULT_CITATION_MAP = 'https://nebulacoder.dev.zte.com.cn/\nhttps://www.npmjs.com/package/markstream-vue'

const SPLITTER_PX = 6
const MIN_SPLIT_PCT = 16
const MAX_SPLIT_PCT = 84
const NARROW_BREAKPOINT = 1024

type ThemeService = { setTheme?: (id: string) => void }
export type EditorPanelProps = { theme?: ThemeService }

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): string | null {
  try {
    window.localStorage.setItem(key, value)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function readStoredBool(key: string): boolean {
  return readStorage(key) === 'true'
}

function clampSplit(value: number): number {
  return Math.min(MAX_SPLIT_PCT, Math.max(MIN_SPLIT_PCT, Math.round(value * 10) / 10))
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function readHostDark(): boolean {
  if (typeof document === 'undefined') return false
  const body = document.body
  if (body !== null && body.hasAttribute('data-ds-dark-theme')) return true
  const root = document.documentElement
  const source = root.getAttribute('data-ds-theme-source')
  if (source === 'dark') return true
  if (source === 'light') return false
  const attr = root.getAttribute('data-theme') ?? root.getAttribute('data-color-scheme')
  if (attr === 'dark') return true
  if (attr === 'light') return false
  if ((body !== null && body.classList.contains('dark')) || root.classList.contains('dark')) return true
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false
}

/** Follow the host's dark/light mode (DSH uses body[data-ds-dark-theme]). */
function useHostTheme(): boolean {
  const [dark, setDark] = useState(readHostDark)
  useEffect(() => {
    const sync = () => setDark(readHostDark())
    const root = document.documentElement
    const body = document.body
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-color-scheme', 'class', 'data-ds-theme-source'] })
    if (body !== null) observer.observe(body, { attributes: true, attributeFilter: ['class', 'data-ds-dark-theme'] })
    const media = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
    media?.addEventListener?.('change', sync)
    sync()
    return () => {
      observer.disconnect()
      media?.removeEventListener?.('change', sync)
    }
  }, [])
  return dark
}

/** Debounce, but never defer past `maxWait`, so the preview keeps moving while typing. */
function useDebouncedValue<T>(value: T, delay: number, maxWait: number): T {
  const [debounced, setDebounced] = useState<T>(value)
  const firstPending = useRef<number | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    const now = Date.now()
    if (firstPending.current === null) firstPending.current = now
    const remaining = firstPending.current + maxWait - now
    const wait = Math.max(0, Math.min(delay, remaining))
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      timer.current = null
      firstPending.current = null
      setDebounced(value)
    }, wait)
  }, [value, delay, maxWait])

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
  }, [])

  return debounced
}

function sameCatalogue(a: CatalogueItem[], b: CatalogueItem[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].anchor !== b[i].anchor || a[i].title !== b[i].title || a[i].level !== b[i].level || a[i].sourceOffset !== b[i].sourceOffset) return false
  }
  return true
}

/** Preview pane that owns one Vue renderer instance (inline or fullscreen). */
function Preview(props: {
  content: string
  dark: boolean
  customId: string
  indexKey: string
  className: string
  scrollRef: React.RefObject<HTMLDivElement | null>
  onScroll: () => void
  onClick: (event: React.MouseEvent<HTMLDivElement>) => void
}): React.ReactElement {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const hostRef = useRef<VueHost | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    let host: VueHost | null = null
    createVueHost({
      content: props.content,
      isDark: props.dark,
      customId: props.customId,
      indexKey: props.indexKey,
    })
      .then(created => {
        if (disposed) {
          created.unmount()
          return
        }
        host = created
        hostRef.current = created
        if (mountRef.current !== null) created.mount(mountRef.current)
        setReady(true)
      })
      .catch((error: unknown) => {
        if (!disposed) setFailed(error instanceof Error ? error.message : String(error))
      })
    return () => {
      disposed = true
      hostRef.current = null
      host?.unmount()
    }
    // Mount once; content/theme updates flow through the host below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (host === null) return
    host.props.value = {
      content: props.content,
      isDark: props.dark,
      customId: props.customId,
      indexKey: props.indexKey,
    }
  }, [props.content, props.dark, props.customId, props.indexKey])

  return (
    <div className={props.className} ref={props.scrollRef} onScroll={props.onScroll} onClick={props.onClick}>
      {failed !== null ? <div className="me-empty">预览渲染器加载失败：{failed}</div> : null}
      {!ready && failed === null ? <div className="me-empty">正在加载预览渲染器…</div> : null}
      <div ref={mountRef} className="me-vue-mount-host" />
    </div>
  )
}

export function EditorPanel(props: EditorPanelProps): React.ReactElement {
  const { theme } = props
  const hostDark = useHostTheme()
  const [localDark, setLocalDark] = useState<boolean | null>(null)
  const dark = localDark === null ? hostDark : localDark

  const [text, setText] = useState<string>(() => {
    const stored = readStorage(STORAGE_KEY)
    if (stored === null) return DEFAULT_MARKDOWN
    // Upgrade an already-saved copy of the old starter document; only an exact
    // match is touched so any real draft (even one derived from the example)
    // is left alone.
    return stored === LEGACY_DEFAULT_MARKDOWN ? DEFAULT_MARKDOWN : stored
  })
  const [currentFilePath, setCurrentFilePath] = useState('')
  const [citationMapRaw, setCitationMapRaw] = useState(DEFAULT_CITATION_MAP)
  const [splitPct, setSplitPctState] = useState<number>(() => {
    const raw = readStorage(SPLIT_STORAGE_KEY)
    const parsed = raw === null ? NaN : Number(raw)
    return Number.isFinite(parsed) ? clampSplit(parsed) : 50
  })
  const [splitDragging, setSplitDragging] = useState(false)
  const [windowWidth, setWindowWidth] = useState<number>(() => (typeof window !== 'undefined' ? window.innerWidth : 1200))
  const [toast, setToast] = useState<string | null>(null)
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([])
  const [currentAnchor, setCurrentAnchor] = useState('')
  const [catalogueShow, setCatalogueShow] = useState<boolean>(() => readStoredBool(CATALOGUE_SHOW_KEY))
  const [cataloguePinned, setCataloguePinned] = useState<boolean>(() => readStoredBool(CATALOGUE_PINNED_KEY))
  const [showFullscreenPreview, setShowFullscreenPreview] = useState(false)
  const [showUmlDialog, setShowUmlDialog] = useState(false)
  const [umlDialogTitle, setUmlDialogTitle] = useState('PlantUML 图表预览')
  const [currentUmlImageUrl, setCurrentUmlImageUrl] = useState('')
  const [isLoadingUml, setIsLoadingUml] = useState(false)
  const [umlError, setUmlError] = useState('')
  const [umlZoomLevel, setUmlZoomLevel] = useState(1)
  const [umlPosition, setUmlPosition] = useState({ x: 0, y: 0 })
  const [isDraggingUml, setIsDraggingUml] = useState(false)
  const [showImageDialog, setShowImageDialog] = useState(false)
  const [currentImageUrl, setCurrentImageUrl] = useState('')
  const [imageZoomLevel, setImageZoomLevel] = useState(1)
  const [imagePosition, setImagePosition] = useState({ x: 0, y: 0 })
  const [imageDragging, setImageDragging] = useState(false)
  const [unsaved, setUnsaved] = useState<string | null>(null)

  const editorRef = useRef<HTMLTextAreaElement | null>(null)
  const previewScrollRef = useRef<HTMLDivElement | null>(null)
  const fullscreenBodyRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const toastTimer = useRef<number | null>(null)
  const mainRef = useRef<HTMLDivElement | null>(null)
  const composingRef = useRef(false)
  const splitDragStart = useRef({ x: 0, pct: 50 })
  const umlDragStart = useRef({ x: 0, y: 0 })
  const imageDragStart = useRef({ x: 0, y: 0 })
  const enhanceRef = useRef<(container: HTMLElement | null) => void>(() => {})
  const textRef = useRef(text)
  textRef.current = text
  const darkRef = useRef(dark)
  darkRef.current = dark
  const citationLinksRef = useRef<string[]>([])
  const catalogueRef = useRef<CatalogueItem[]>([])
  catalogueRef.current = catalogue
  const showFullscreenRef = useRef(showFullscreenPreview)
  showFullscreenRef.current = showFullscreenPreview

  const historyRef = useRef<HistoryState | null>(null)
  if (historyRef.current === null) {
    historyRef.current = createHistory({ text, selection: { start: text.length, end: text.length } })
  }

  const previewText = useDebouncedValue(text, 180, 500)
  const deferredText = useDeferredValue(text)
  const sourceHeadings = useMemo(() => extractHeadings(deferredText), [deferredText])
  const sourceHeadingsRef = useRef(sourceHeadings)
  sourceHeadingsRef.current = sourceHeadings
  const lineCount = text.split('\n').length
  const citationLinks = useMemo(
    () => citationMapRaw.split('\n').map(line => line.trim()).filter(Boolean),
    [citationMapRaw],
  )
  citationLinksRef.current = citationLinks
  const isNarrowLayout = windowWidth <= NARROW_BREAKPOINT

  const notify = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2600)
  }, [])

  /** Cache the current selection on the history tip so undo restores the caret. */
  const trackCaret = useCallback(() => {
    const el = editorRef.current
    if (el === null) return
    const history = historyRef.current
    if (history !== null) {
      historyRef.current = withSelection(history, { start: el.selectionStart, end: el.selectionEnd })
    }
  }, [])

  const selection = (): Selection => {
    const el = editorRef.current
    if (el === null) return { start: text.length, end: text.length }
    return { start: el.selectionStart, end: el.selectionEnd }
  }

  const restoreText = useCallback((next: { text: string; selection: Selection }) => {
    setText(next.text)
    const el = editorRef.current
    if (el === null) return
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(next.selection.start, next.selection.end)
      revealLine(el, positionOf(next.text, next.selection.start).line)
    })
  }, [])

  const apply = useCallback((result: EditResult) => {
    const history = historyRef.current
    if (history !== null) {
      historyRef.current = record(
        history,
        { text: result.text, selection: result.selection },
        { kind: 'edit', at: Date.now() },
      )
    }
    restoreText(result)
  }, [restoreText])

  const run = useCallback((fn: (text: string, sel: Selection) => EditResult) => {
    apply(fn(text, selection()))
  }, [apply, text])

  const performUndo = useCallback(() => {
    const history = historyRef.current
    if (history === null) return
    const stepped = undoHistory(history)
    if (stepped === null) return
    historyRef.current = stepped.history
    restoreText(stepped.snapshot)
  }, [restoreText])

  const performRedo = useCallback(() => {
    const history = historyRef.current
    if (history === null) return
    const stepped = redoHistory(history)
    if (stepped === null) return
    historyRef.current = stepped.history
    restoreText(stepped.snapshot)
  }, [restoreText])

  const handleChange = useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextText = event.target.value
    const nextSelection = { start: event.target.selectionStart, end: event.target.selectionEnd }
    const composing = (event.nativeEvent as unknown as { isComposing?: boolean }).isComposing === true
    if (!composing) {
      const history = historyRef.current
      if (history !== null) {
        const previousText = currentSnapshot(history).text
        const inputType = (event.nativeEvent as unknown as { inputType?: string }).inputType
        historyRef.current = record(
          history,
          { text: nextText, selection: nextSelection },
          { kind: classifyChange(previousText, nextText, inputType), at: Date.now() },
        )
      }
    }
    setText(nextText)
  }, [])

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (composingRef.current || event.nativeEvent.isComposing) return
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return
    const key = event.key.toLowerCase()
    if (key === 'z') {
      event.preventDefault()
      if (event.shiftKey) performRedo()
      else performUndo()
    } else if (key === 'y' && event.ctrlKey) {
      event.preventDefault()
      performRedo()
    }
  }, [performRedo, performUndo])

  const copyAll = useCallback(async () => {
    const value = textRef.current
    if (!value) {
      notify('当前没有可复制的内容')
      return
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
      } else {
        const area = document.createElement('textarea')
        area.value = value
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.left = '-9999px'
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        document.body.removeChild(area)
      }
      notify('已复制到剪贴板')
    } catch {
      notify('复制失败，请检查权限或浏览器设置')
    }
  }, [notify])

  const exportFile = useCallback(() => {
    const value = textRef.current
    if (!value) {
      notify('当前没有可导出的内容')
      return
    }
    const now = new Date()
    const name = `markdown-${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}.md`
    const blob = new Blob([value], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    notify(`已导出 ${name}`)
  }, [notify])

  const importFile = useCallback((file: File) => {
    const validTypes = ['md', 'markdown', 'mdx', 'txt']
    const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
    if (!validTypes.includes(ext)) {
      notify('不支持的文件类型，请选择 .md, .markdown, .mdx 或 .txt 文件')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const next = typeof reader.result === 'string' ? reader.result : ''
      const history = historyRef.current
      if (history !== null) {
        historyRef.current = record(
          history,
          { text: next, selection: { start: 0, end: 0 } },
          { kind: 'edit', at: Date.now() },
        )
      }
      setCurrentFilePath(file.name)
      restoreText({ text: next, selection: { start: 0, end: 0 } })
      notify(`已加载文件：${file.name}`)
    }
    reader.onerror = () => notify('读取文件失败')
    reader.readAsText(file, 'UTF-8')
  }, [notify, restoreText])

  /* ----- image lightbox ----- */
  const resetImageView = useCallback(() => {
    setImageZoomLevel(1)
    setImagePosition({ x: 0, y: 0 })
  }, [])
  const imageZoomIn = useCallback(() => setImageZoomLevel(value => Math.min(6, value + 0.2)), [])
  const imageZoomOut = useCallback(() => setImageZoomLevel(value => Math.max(0.2, value - 0.2)), [])
  const handleImageWheel = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault()
    setImageZoomLevel(value => Math.max(0.2, Math.min(6, value + (event.deltaY > 0 ? -0.1 : 0.1))))
  }, [])
  const startImageDrag = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!currentImageUrl) return
    setImageDragging(true)
    imageDragStart.current = { x: event.clientX - imagePosition.x, y: event.clientY - imagePosition.y }
  }, [currentImageUrl, imagePosition])
  const onImageDrag = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!imageDragging) return
    setImagePosition({ x: event.clientX - imageDragStart.current.x, y: event.clientY - imageDragStart.current.y })
  }, [imageDragging])
  const stopImageDrag = useCallback(() => setImageDragging(false), [])
  const downloadImage = useCallback(() => {
    if (!currentImageUrl) return
    const link = document.createElement('a')
    link.href = currentImageUrl
    link.download = 'markdown-image-preview'
    link.click()
  }, [currentImageUrl])

  /* ----- PlantUML / Mermaid/ diagram dialog ----- */
  const resetUmlView = useCallback(() => {
    setUmlZoomLevel(1)
    setUmlPosition({ x: 0, y: 0 })
  }, [])
  const zoomInUml = useCallback(() => setUmlZoomLevel(value => Math.min(5, value + 0.2)), [])
  const zoomOutUml = useCallback(() => setUmlZoomLevel(value => Math.max(0.3, value - 0.2)), [])
  const handleUmlWheel = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault()
    setUmlZoomLevel(value => Math.max(0.3, Math.min(5, value + (event.deltaY > 0 ? -0.1 : 0.1))))
  }, [])
  const startUmlDrag = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!currentUmlImageUrl || isLoadingUml || umlError) return
    setIsDraggingUml(true)
    umlDragStart.current = { x: event.clientX - umlPosition.x, y: event.clientY - umlPosition.y }
  }, [currentUmlImageUrl, isLoadingUml, umlError, umlPosition])
  const onUmlDrag = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!isDraggingUml) return
    setUmlPosition({ x: event.clientX - umlDragStart.current.x, y: event.clientY - umlDragStart.current.y })
  }, [isDraggingUml])
  const stopUmlDrag = useCallback(() => setIsDraggingUml(false), [])
  const copyUmlImage = useCallback(async () => {
    try {
      if (!currentUmlImageUrl) return
      if (!navigator.clipboard || !navigator.clipboard.write) return
      const response = await fetch(currentUmlImageUrl)
      const blob = await response.blob()
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])
    } catch {
      // clipboard permission or http context: silent like the original page
    }
  }, [currentUmlImageUrl])
  const downloadUml = useCallback(() => {
    if (!currentUmlImageUrl) return
    const link = document.createElement('a')
    link.href = currentUmlImageUrl
    link.download = currentUmlImageUrl.startsWith('data:image/png') ? 'plantuml-diagram.png' : 'plantuml-diagram.svg'
    link.click()
  }, [currentUmlImageUrl])

  const openPlantUmlDialog = useCallback(async (code: string) => {
    setUmlDialogTitle('PlantUML 图表预览')
    setUmlError('')
    setCurrentUmlImageUrl('')
    resetUmlView()
    setShowUmlDialog(true)
    setIsLoadingUml(true)
    try {
      const url = await renderPlantUmlToImageUrl(code)
      setCurrentUmlImageUrl(url)
    } catch (error) {
      const message = error instanceof Error ? error.message : '本地渲染失败'
      setUmlError(`失败信息：${message}，错误码：unknown。`)
    } finally {
      setIsLoadingUml(false)
    }
  }, [resetUmlView])

  const scrollEditorToOffset = useCallback((offset: number) => {
    const el = editorRef.current
    if (el === null) return
    const value = textRef.current
    const safeOffset = Math.max(0, Math.min(offset, value.length))
    const before = value.slice(0, safeOffset)
    const line = before.split('\n').length - 1
    const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight || '24') || 24
    const targetTop = Math.max(0, line * lineHeight - lineHeight * 2)
    el.focus()
    el.setSelectionRange(safeOffset, safeOffset)
    const history = historyRef.current
    if (history !== null) {
      historyRef.current = withSelection(history, { start: safeOffset, end: safeOffset })
    }
    requestAnimationFrame(() => {
      el.scrollTop = targetTop
      el.setSelectionRange(safeOffset, safeOffset)
    })
  }, [])

  const scrollToCatalogueItem = useCallback((item: CatalogueItem, containerOverride?: HTMLElement | null) => {
    const container = containerOverride ?? (showFullscreenRef.current ? fullscreenBodyRef.current : previewScrollRef.current)
    if (container === null) return
    const target = findHeadingElement(container, item)
    if (target === null) return
    // Scroll the preview container directly: we own that scroll box, and this
    // keeps jump behaviour identical for the inline and fullscreen previews.
    const offset = target.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
    container.scrollTo({ top: Math.max(0, offset), behavior: 'smooth' })
    setCurrentAnchor(item.anchor)
    if (item.sourceOffset !== null) scrollEditorToOffset(item.sourceOffset)
  }, [scrollEditorToOffset])

  const scrollToHashAnchor = useCallback((hash: string, container: HTMLElement): boolean => {
    const raw = String(hash).replace(/^#/, '').trim()
    if (!raw) return false
    let decoded = raw
    try {
      decoded = decodeURIComponent(raw)
    } catch {
      // keep raw
    }
    const normalized = normalizeAnchorCompareText(decoded)
    const fromCatalogue = catalogueRef.current.find(item => {
      const candidate = normalizeAnchorCompareText(item.title)
      return candidate === normalized || candidate === normalized.replace(/-/g, ' ')
    })
    if (fromCatalogue !== undefined) {
      scrollToCatalogueItem(fromCatalogue, container)
      return true
    }
    let target: Element | null = null
    try {
      target = container.querySelector(`#${CSS.escape(decoded)}`)
        ?? container.querySelector(`[name="${decoded}"]`)
        ?? container.querySelector(`#${CSS.escape(raw)}`)
        ?? container.querySelector(`[name="${raw}"]`)
    } catch {
      target = container.querySelector(`[id="${decoded}"], [name="${decoded}"], [id="${raw}"], [name="${raw}"]`)
    }
    if (target === null) return false
    const offsetTop = target.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 8
    container.scrollTo({ top: Math.max(0, offsetTop), behavior: 'smooth' })
    const anchorEl = target.closest('[data-md-anchor]') as HTMLElement | null
    const anchorId = anchorEl?.dataset.mdAnchor
    if (anchorId) setCurrentAnchor(anchorId)
    return true
  }, [scrollToCatalogueItem])

  const handlePreviewClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element | null
    if (target === null) return
    const link = target.closest('a')
    if (link !== null) {
      const href = (link.getAttribute('href') ?? '').trim()
      if (href.startsWith('#')) {
        event.preventDefault()
        event.stopPropagation()
        scrollToHashAnchor(href, event.currentTarget)
        return
      }
    }
    const button = target.closest('.circle-button')
    if (button !== null) {
      const tooltip = button.closest('.tooltip[data-citation]')
      const n = tooltip?.getAttribute('data-citation')
      if (!n) return
      const url = citationLinksRef.current[Number(n) - 1]
      if (url === undefined || url === '') {
        notify('暂未获取到引用的网站！请稍等！')
        return
      }
      window.open(url, '_blank')
      return
    }
    const image = target.closest('img')
    if (image !== null) {
      const src = image.getAttribute('src')
      if (src) {
        setCurrentImageUrl(src)
        resetImageView()
        setShowImageDialog(true)
      }
    }
  }, [notify, resetImageView, scrollToHashAnchor])

  const enhanceContainer = useCallback((container: HTMLElement | null) => {
    if (container === null) return
    renderCitations(container)

    for (const slot of Array.from(container.querySelectorAll<HTMLElement>('.node-slot[data-node-type="code_block"]'))) {
      // Only PlantUML gets an injected preview button. Mermaid is rendered
      // directly by the renderer (its own header/controls stay untouched),
      // matching what the original page actually showed.
      if (detectCodeBlockLang(slot) !== 'plantuml') continue
      const header = slot.querySelector<HTMLElement>('.code-block-header')
      if (header === null) continue
      if (header.querySelector('.plantuml-preview-btn') !== null) continue
      slot.dataset.plantumlProcessed = 'true'
      const label = header.firstElementChild ?? header
      const button = document.createElement('button')
      button.className = 'plantuml-preview-btn'
      button.type = 'button'
      const icon = document.createElement('span')
      icon.className = 'btn-icon'
      icon.textContent = '📊'
      const text = document.createElement('span')
      text.className = 'btn-text'
      text.textContent = '预览图表'
      button.append(icon, text)
      button.addEventListener('click', async event => {
        event.stopPropagation()
        const codes = extractAllPlantUmlCodes(textRef.current)
        const plantSlots = Array.from(container.querySelectorAll('.node-slot[data-node-type="code_block"][data-plantuml-processed="true"]'))
        const index = plantSlots.indexOf(slot)
        if (index < 0 || !codes[index]) return
        await openPlantUmlDialog(codes[index])
      })
      label.appendChild(button)
    }

    // Bare <pre> fallbacks (when a fence was rendered as a plain pre block).
    for (const pre of Array.from(container.querySelectorAll<HTMLElement>('pre'))) {
      if (detectPreLanguage(pre) !== 'plantuml') continue
      if (pre.closest('.node-slot[data-plantuml-processed="true"]') !== null) continue
      if (pre.dataset.plantumlPlainProcessed === 'true') continue
      pre.dataset.plantumlPlainProcessed = 'true'
      const actions = document.createElement('div')
      actions.className = 'plain-code-actions'
      const button = document.createElement('button')
      button.className = 'plantuml-preview-btn'
      button.type = 'button'
      const icon = document.createElement('span')
      icon.className = 'btn-icon'
      icon.textContent = '📊'
      const text = document.createElement('span')
      text.className = 'btn-text'
      text.textContent = '预览图表'
      button.append(icon, text)
      button.addEventListener('click', async event => {
        event.stopPropagation()
        const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
        if (!code.trim()) return
        await openPlantUmlDialog(code)
      })
      actions.appendChild(button)
      pre.parentElement?.insertBefore(actions, pre)
    }

    unclipMermaidBlocks(container)
    checkMermaidRenderStatus(container)

    if (container === previewScrollRef.current) {
      const next = buildCatalogue(container, sourceHeadingsRef.current)
      setCatalogue(previous => (sameCatalogue(previous, next) ? previous : next))
    } else if (container === fullscreenBodyRef.current) {
      syncAnchors(container, catalogueRef.current)
    }
  }, [openPlantUmlDialog])
  enhanceRef.current = enhanceContainer

  /* ----- effects ----- */
  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
  }, [])

  // If the host theme changes (settings, another plugin, system switch), drop the
  // local optimistic override so the panel follows the application again.
  const previousHostDark = useRef(hostDark)
  useEffect(() => {
    if (previousHostDark.current === hostDark) return
    previousHostDark.current = hostDark
    setLocalDark(null)
  }, [hostDark])

  // Persist the draft after a pause; a failed write is surfaced, never swallowed.
  useEffect(() => {
    const id = window.setTimeout(() => setUnsaved(writeStorage(STORAGE_KEY, text)), 400)
    return () => window.clearTimeout(id)
  }, [text])

  useEffect(() => { if (unsaved === null) return; const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }; window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard) }, [unsaved])
  useEffect(() => { if (unsaved !== null) notify('草稿无法保存到本地，请用「导出」保留内容') }, [notify, unsaved])

  useEffect(() => {
    const value = typeof splitPct === 'number' ? String(splitPct) : '50'
    writeStorage(SPLIT_STORAGE_KEY, value)
  }, [splitPct])

  useEffect(() => {
    writeStorage(CATALOGUE_SHOW_KEY, String(catalogueShow))
  }, [catalogueShow])
  useEffect(() => {
    writeStorage(CATALOGUE_PINNED_KEY, String(cataloguePinned))
    if (cataloguePinned) setCatalogueShow(true)
  }, [cataloguePinned])

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth)
    window.addEventListener('resize', onResize, { passive: true })
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    if (!splitDragging) return
    const move = (event: PointerEvent) => {
      if (isNarrowLayout) return
      const box = mainRef.current?.getBoundingClientRect()
      if (box === undefined || box.width <= 0) return
      const usable = box.width - SPLITTER_PX
      if (usable <= 0) return
      const delta = event.clientX - splitDragStart.current.x
      setSplitPctState(clampSplit(splitDragStart.current.pct + (delta / usable) * 100))
    }
    const stop = () => setSplitDragging(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
    }
  }, [splitDragging, isNarrowLayout])

  useEffect(() => {
    const el = editorRef.current
    if (el === null) return
    const onBeforeInput = (event: InputEvent) => {
      if (event.inputType === 'historyUndo') {
        event.preventDefault()
        performUndo()
      } else if (event.inputType === 'historyRedo') {
        event.preventDefault()
        performRedo()
      }
    }
    el.addEventListener('beforeinput', onBeforeInput)
    return () => el.removeEventListener('beforeinput', onBeforeInput)
  }, [performRedo, performUndo])

  useEffect(() => {
    setCurrentAnchor(previous => {
      if (catalogue.length === 0) return ''
      if (previous !== '' && catalogue.some(item => item.anchor === previous)) return previous
      return catalogue[0]?.anchor ?? ''
    })
  }, [catalogue])

  // Inline preview observer: re-run enhancements after any Vue render/mutation.
  useEffect(() => {
    const container = previewScrollRef.current
    if (container === null) return
    let frame: number | null = null
    const schedule = () => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        enhanceRef.current(container)
      })
    }
    const observer = new MutationObserver(schedule)
    observer.observe(container, { childList: true, subtree: true, characterData: true })
    enhanceRef.current(container)
    schedule()
    return () => {
      observer.disconnect()
      if (frame !== null) window.cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    const id = window.setTimeout(() => {
      enhanceRef.current(previewScrollRef.current)
      if (showFullscreenRef.current) enhanceRef.current(fullscreenBodyRef.current)
    }, 80)
    return () => window.clearTimeout(id)
  }, [previewText, dark, sourceHeadings])

  // Fullscreen preview gets its own observer while it is open.
  useEffect(() => {
    if (!showFullscreenPreview) return
    const container = fullscreenBodyRef.current
    if (container === null) return
    let frame: number | null = null
    const schedule = () => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        enhanceRef.current(container)
      })
    }
    const observer = new MutationObserver(schedule)
    observer.observe(container, { childList: true, subtree: true, characterData: true })
    const early = window.setTimeout(() => enhanceRef.current(container), 300)
    const late = window.setTimeout(() => enhanceRef.current(container), 800)
    enhanceRef.current(container)
    schedule()
    return () => {
      observer.disconnect()
      if (frame !== null) window.cancelAnimationFrame(frame)
      window.clearTimeout(early)
      window.clearTimeout(late)
    }
  }, [showFullscreenPreview])

  /* ----- catalogue / scroll helpers ----- */
  const syncAnchorFromContainer = useCallback((container: HTMLElement | null) => {
    const items = catalogueRef.current
    if (container === null || items.length === 0) return
    let active = items[0]?.anchor ?? ''
    // Headings near the bottom cannot always reach the exact top (scrollTop hits
    // its maximum); tolerate a small offset so the clicked section still wins.
    const anchorThreshold = 100
    for (const item of items) {
      const element = container.querySelector<HTMLElement>(`[data-md-anchor="${item.anchor}"]`)
      if (element === null) continue
      const top = element.getBoundingClientRect().top - container.getBoundingClientRect().top
      if (top <= anchorThreshold) active = item.anchor
      else break
    }
    setCurrentAnchor(previous => (previous === active ? previous : active))
  }, [])
  const handleInlineScroll = useCallback(() => syncAnchorFromContainer(previewScrollRef.current), [syncAnchorFromContainer])
  const handleFullscreenScroll = useCallback(() => syncAnchorFromContainer(fullscreenBodyRef.current), [syncAnchorFromContainer])

  const handleCatalogueEnter = useCallback(() => { if (!cataloguePinned) setCatalogueShow(true) }, [cataloguePinned])
  const handleCatalogueLeave = useCallback(() => { if (!cataloguePinned) setCatalogueShow(false) }, [cataloguePinned])
  const toggleCataloguePinned = useCallback(() => {
    setCataloguePinned(pinned => {
      const next = !pinned
      if (next) setCatalogueShow(true)
      return next
    })
  }, [])

  const toggleTheme = useCallback(() => {
    const next = darkRef.current ? 'light' : 'dark'
    // Optimistic local state so the button flips immediately; the host theme
    // change clears this override once the DOM confirms it.
    setLocalDark(next === 'dark')
    theme?.setTheme?.(next)
  }, [theme])

  const setSplitPct = useCallback((value: number) => setSplitPctState(clampSplit(value)), [])
  const bumpSplit = useCallback((delta: number) => setSplitPctState(value => clampSplit(value + delta)), [])
  const resetSplit = useCallback(() => setSplitPctState(50), [])
  const handleFileChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file !== undefined) importFile(file)
    event.target.value = ''
  }, [importFile])

  const gridStyle: React.CSSProperties = isNarrowLayout
    ? {}
    : { gridTemplateColumns: `${splitPct}fr ${SPLITTER_PX}px ${100 - splitPct}fr` }

  const renderCatalogue = (extraClass: string) => (
    <div
      className={`me-catalogue${extraClass}${cataloguePinned ? ' me-catalogue--pinned' : ''}`}
      onMouseEnter={handleCatalogueEnter}
      onMouseLeave={handleCatalogueLeave}
    >
      <button type="button" className="me-toc-icon" onClick={() => setCatalogueShow(open => !open)}>目录</button>
      <div className={`me-catalogue-list${(catalogueShow || cataloguePinned) ? ' show' : ''}`}>
        <div className="me-catalogue-head">
          <span className="me-catalogue-head-title">目录</span>
          <div className="me-catalogue-head-actions">
            <button type="button" className="me-catalogue-mini-btn" onClick={toggleCataloguePinned}>
              {cataloguePinned ? '改为悬浮' : '常驻'}
            </button>
            <button
              type="button"
              className="me-catalogue-mini-btn me-catalogue-mini-btn--close"
              onClick={() => { setCataloguePinned(false); setCatalogueShow(false) }}
            >
              ×
            </button>
          </div>
        </div>
        {catalogue.map(item => (
          <button
            key={item.anchor}
            type="button"
            className={`me-catalogue-item${currentAnchor === item.anchor ? ' active' : ''}`}
            style={{ paddingInlineStart: `${6 * item.level}px` }}
            onClick={() => scrollToCatalogueItem(item)}
          >
            <span className={`me-catalogue-item-title${currentAnchor === item.anchor ? ' current' : ''}`}>{item.title}</span>
          </button>
        ))}
      </div>
    </div>
  )

  const shortcut = (label: React.ReactNode, onClick: () => void) => (
    <button type="button" className="me-shortcut" onClick={onClick}>{label}</button>
  )

  return (
    <div className={`me-root${dark ? ' dark' : ''}`}>
      <header className="me-header">
        <div className="me-header-title">
          <h1>Markdown 在线编辑器</h1>
          {currentFilePath ? <p className="me-current-file-path">当前文件: {currentFilePath}</p> : null}
          {unsaved !== null ? <span className="me-unsaved" role="status" title={unsaved}>未保存</span> : null}
        </div>
        <div className="me-header-actions">
          <button type="button" className="me-btn" onClick={() => fileInputRef.current?.click()}>导入</button>
          <button type="button" className="me-btn" onClick={() => { void copyAll() }}>复制</button>
          <button type="button" className="me-btn" onClick={exportFile}>导出</button>
          <button type="button" className="me-btn" onClick={toggleTheme}>{dark ? '浅色' : '深色'}</button>
          <button type="button" className="me-btn" onClick={() => setShowFullscreenPreview(true)}>全屏预览</button>
        </div>
      </header>

      <main
        ref={mainRef}
        className={`me-main${isNarrowLayout ? ' me-main--narrow' : ''}${splitDragging ? ' me-main--resizing' : ''}`}
        style={gridStyle}
      >
        <section className="me-panel me-panel--editor">
          <div className="me-panel-title">
            <h2>Markdown 输入</h2>
            <span>字数 {text.length} / 行数 {lineCount}</span>
          </div>
          <div
            className="me-shortcuts"
            role="toolbar"
            aria-label="Markdown 快捷操作"
            onMouseDown={event => event.preventDefault()}
          >
            {shortcut('H1', () => run((value, range) => insertHeading(value, range, 1)))}
            {shortcut('H2', () => run((value, range) => insertHeading(value, range, 2)))}
            {shortcut(<strong>B</strong>, () => run((value, range) => wrapSelection(value, range, '**', '**')))}
            {shortcut(<em>I</em>, () => run((value, range) => wrapSelection(value, range, '*', '*')))}
            {shortcut(<u>U</u>, () => run((value, range) => wrapSelection(value, range, '<u>', '</u>')))}
            {shortcut(<code>code</code>, () => run((value, range) => wrapSelection(value, range, '`', '`')))}
            {shortcut('代码块', () => run((value, range) => insertCodeBlock(value, range)))}
            {shortcut('引用', () => run((value, range) => prefixSelectedLines(value, range, '> ')))}
            {shortcut('列表', () => run((value, range) => prefixSelectedLines(value, range, '- ')))}
            {shortcut('待办', () => run((value, range) => prefixSelectedLines(value, range, '- [ ] ')))}
            {shortcut('链接', () => run(insertLink))}
            {shortcut('图片', () => run(insertImage))}
            {shortcut('分割线', () => run((value, range) => insertAtCursor(value, range, '\n---\n', '')))}
          </div>
          <textarea
            ref={editorRef}
            className="me-editor"
            value={text}
            placeholder="输入 Markdown 内容..."
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => { composingRef.current = true }}
            onCompositionEnd={() => { composingRef.current = false }}
            onKeyUp={trackCaret}
            onClick={trackCaret}
            onSelect={trackCaret}
          />
          <div className="me-citation-config">
            <label htmlFor="me-citation-map">Citation 来源配置（每行一个 URL，对应 [citation:1]、[citation:2]...）</label>
            <textarea
              id="me-citation-map"
              className="me-citation-editor"
              value={citationMapRaw}
              onChange={event => setCitationMapRaw(event.target.value)}
              placeholder={'https://example.com/1\nhttps://example.com/2'}
            />
          </div>
        </section>

        <div
          className="me-splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label="拖拽调整编辑区与预览区宽度"
          aria-valuenow={Math.round(splitPct)}
          aria-valuemin={MIN_SPLIT_PCT}
          aria-valuemax={MAX_SPLIT_PCT}
          tabIndex={0}
          title="拖拽调整宽度比（双击恢复 50:50）"
          onPointerDown={event => {
            if (isNarrowLayout) return
            event.preventDefault()
            splitDragStart.current = { x: event.clientX, pct: splitPct }
            setSplitDragging(true)
          }}
          onDoubleClick={resetSplit}
          onKeyDown={event => {
            if (event.key === 'ArrowLeft') { event.preventDefault(); bumpSplit(-2) }
            else if (event.key === 'ArrowRight') { event.preventDefault(); bumpSplit(2) }
            else if (event.key === 'Home') { event.preventDefault(); setSplitPct(MIN_SPLIT_PCT) }
            else if (event.key === 'End') { event.preventDefault(); setSplitPct(MAX_SPLIT_PCT) }
          }}
        />

        <section className="me-panel me-panel--preview">
          <div className="me-panel-title">
            <h2>实时预览</h2>
            <span>MarkdownRender 实时渲染</span>
          </div>
          <Preview
            content={previewText}
            dark={dark}
            customId="chat"
            indexKey="ai-msg-skill"
            className={`me-preview-scroll mc-md-root markstream-vue${dark ? ' theme--dark' : ''}`}
            scrollRef={previewScrollRef}
            onScroll={handleInlineScroll}
            onClick={handlePreviewClick}
          />
          {catalogue.length > 0 ? renderCatalogue('') : null}
        </section>
      </main>

      {showFullscreenPreview ? (
        <div
          className={`me-fullscreen${dark ? ' theme--dark' : ''}`}
          onClick={event => { if (event.target === event.currentTarget) setShowFullscreenPreview(false) }}
        >
          <div className="me-fullscreen-header">
            <h2>实时预览（全屏）</h2>
            <button type="button" className="me-btn-close-preview" onClick={() => setShowFullscreenPreview(false)}>关闭</button>
          </div>
          <Preview
            content={previewText}
            dark={dark}
            customId="chat-fullscreen"
            indexKey="ai-msg-skill-fullscreen"
            className="me-fullscreen-body mc-md-root markstream-vue"
            scrollRef={fullscreenBodyRef}
            onScroll={handleFullscreenScroll}
            onClick={handlePreviewClick}
          />
          {catalogue.length > 0 ? renderCatalogue(' me-catalogue--fullscreen') : null}
        </div>
      ) : null}

      {showUmlDialog ? (
        <div className="me-dialog-mask" onClick={event => { if (event.target === event.currentTarget) setShowUmlDialog(false) }}>
          <div className="me-dialog-card">
            <div className="me-dialog-head">
              <strong>{umlDialogTitle}</strong>
              <div className="me-dialog-actions">
                <button className="me-btn" onClick={() => { void copyUmlImage() }}>复制</button>
                <button className="me-btn" onClick={zoomInUml}>放大</button>
                <button className="me-btn" onClick={zoomOutUml}>缩小</button>
                <button className="me-btn" onClick={resetUmlView}>重置</button>
                <button className="me-btn" onClick={downloadUml}>下载</button>
                <button className="me-btn" onClick={() => setShowUmlDialog(false)}>关闭</button>
              </div>
            </div>
            <div
              className="me-dialog-body"
              onMouseDown={startUmlDrag}
              onWheel={handleUmlWheel}
              onMouseMove={onUmlDrag}
              onMouseUp={stopUmlDrag}
              onMouseLeave={stopUmlDrag}
            >
              {isLoadingUml ? <div className="me-dialog-loading">正在渲染 PlantUML 图表...</div>
                : umlError ? <div className="me-dialog-error">{umlError}</div>
                : currentUmlImageUrl ? (
                  <img
                    src={currentUmlImageUrl}
                    alt="PlantUML preview"
                    style={{
                      transform: `translate(${umlPosition.x}px, ${umlPosition.y}px) scale(${umlZoomLevel})`,
                      cursor: isDraggingUml ? 'grabbing' : 'grab',
                    }}
                  />
                ) : <p>未解析到可预览的 PlantUML 代码块。</p>}
            </div>
          </div>
        </div>
      ) : null}

      {showImageDialog ? (
        <div className="me-dialog-mask" onClick={event => { if (event.target === event.currentTarget) setShowImageDialog(false) }}>
          <div className="me-dialog-card">
            <div className="me-dialog-head">
              <strong>图片预览</strong>
              <div className="me-dialog-actions">
                <button className="me-btn" onClick={imageZoomIn}>放大</button>
                <button className="me-btn" onClick={imageZoomOut}>缩小</button>
                <button className="me-btn" onClick={resetImageView}>重置</button>
                <button className="me-btn" onClick={downloadImage}>下载</button>
                <button className="me-btn" onClick={() => setShowImageDialog(false)}>关闭</button>
              </div>
            </div>
            <div
              className="me-dialog-body"
              onMouseDown={startImageDrag}
              onWheel={handleImageWheel}
              onMouseMove={onImageDrag}
              onMouseUp={stopImageDrag}
              onMouseLeave={stopImageDrag}
            >
              {currentImageUrl ? (
                <img
                  src={currentImageUrl}
                  alt="preview"
                  style={{
                    transform: `translate(${imagePosition.x}px, ${imagePosition.y}px) scale(${imageZoomLevel})`,
                    cursor: imageDragging ? 'grabbing' : 'grab',
                  }}
                />
              ) : <p>未获取到图片地址。</p>}
            </div>
          </div>
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.mdx,.txt"
        className="me-hidden-input"
        onChange={handleFileChange}
      />
      {toast !== null ? <div className="me-toast" role="status">{toast}</div> : null}
    </div>
  )
}
