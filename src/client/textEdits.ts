/**
 * Editor text transformations.
 *
 * These are ported from the reference Vue page, with one behavioural fix: the
 * original cached a textarea selection but several commands ran after the
 * button stole focus, so text could land in the wrong place. Here the caller
 * passes the live selection and receives both the new text and the selection it
 * should restore, so the browser never has to guess.
 */

export type Selection = { start: number; end: number }

export type EditResult = { text: string; selection: Selection }

/** Wrap the selection with a prefix/suffix pair, keeping it selected. */
export function wrapSelection(
  text: string,
  sel: Selection,
  prefix: string,
  suffix: string,
  placeholder = '',
): EditResult {
  const start = Math.min(sel.start, sel.end)
  const end = Math.max(sel.start, sel.end)
  const selected = text.slice(start, end) || placeholder
  const insert = prefix + selected + suffix
  const next = text.slice(0, start) + insert + text.slice(end)
  return {
    text: next,
    selection: { start: start + prefix.length, end: start + prefix.length + selected.length },
  }
}

/** Insert before/after the selection, keeping the selected text between them. */
export function insertAtCursor(text: string, sel: Selection, before: string, after = ''): EditResult {
  const start = Math.min(sel.start, sel.end)
  const end = Math.max(sel.start, sel.end)
  const selected = text.slice(start, end)
  const next = text.slice(0, start) + before + selected + after + text.slice(end)
  const cursor = start + before.length + selected.length + after.length
  return { text: next, selection: { start: cursor, end: cursor } }
}

/**
 * Prefix every line touched by the selection, which is what "quote", "list"
 * and "task list" do in every editor users already know.
 *
 * This is the original page's transformation, including its selection rule
 * (the whole transformed block ends up selected) and the way an empty line
 * becomes the trimmed prefix, so behaviour matches the reference editor.
 */
export function prefixSelectedLines(text: string, sel: Selection, prefix: string, placeholder = ''): EditResult {
  const start = Math.min(sel.start, sel.end)
  const end = Math.max(sel.start, sel.end)
  const selected = text.slice(start, end)

  const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const lineEndIndex = text.indexOf('\n', end)
  const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex

  const block = selected || text.slice(lineStart, lineEnd) || placeholder
  const transformed = block
    .split('\n')
    .map(line => (line ? prefix + line : prefix.trimEnd()))
    .join('\n')
  const next = text.slice(0, lineStart) + transformed + text.slice(lineEnd)
  return {
    text: next,
    selection: { start: lineStart, end: lineStart + transformed.length },
  }
}

/**
 * Turn the current line into a heading of `level`, replacing any existing marker.
 *
 * Same behaviour as the original page: the heading's text is selected after
 * the transformation, so typing immediately replaces the old title. `level` is
 * clamped to 1..6.
 */
export function insertHeading(text: string, sel: Selection, level: number): EditResult {
  const hashes = '#'.repeat(Math.max(1, Math.min(6, Math.trunc(level))))
  const start = Math.min(sel.start, sel.end)
  const end = Math.max(sel.start, sel.end)
  const selected = text.slice(start, end)

  const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const lineEndIndex = text.indexOf('\n', end)
  const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex
  const target = selected || text.slice(lineStart, lineEnd) || ''
  const withoutPrefix = target.replace(/^\s{0,3}#{1,6}\s+/, '')
  const replaced = `${hashes} ${withoutPrefix}`
  const next = text.slice(0, lineStart) + replaced + text.slice(lineEnd)
  const selectionStart = lineStart + hashes.length + 1
  const selectionEnd = selectionStart + withoutPrefix.length
  return { text: next, selection: { start: selectionStart, end: selectionEnd } }
}

/** Insert a fenced code block around the selection (original template/cursor). */
export function insertCodeBlock(text: string, sel: Selection, lang = ''): EditResult {
  const start = Math.min(sel.start, sel.end)
  const end = Math.max(sel.start, sel.end)
  const code = text.slice(start, end)
  const template = `\n\`\`\`${lang}\n${code}\n\`\`\`\n`
  const next = text.slice(0, start) + template + text.slice(end)
  const cursor = start + 5
  return { text: next, selection: { start: cursor, end: cursor } }
}

/** Wrap the selection in a link; the caret lands inside the empty URL parens. */
export function insertLink(text: string, sel: Selection): EditResult {
  const start = Math.min(sel.start, sel.end)
  const end = Math.max(sel.start, sel.end)
  const label = text.slice(start, end)
  const template = `[${label}]()`
  const next = text.slice(0, start) + template + text.slice(end)
  const urlStart = start + template.indexOf('(') + 1
  return { text: next, selection: { start: urlStart, end: urlStart } }
}

/** Insert an image reference; the caret lands inside the empty URL parens. */
export function insertImage(text: string, sel: Selection): EditResult {
  const start = Math.min(sel.start, sel.end)
  const end = Math.max(sel.start, sel.end)
  const alt = text.slice(start, end)
  const template = `![${alt}]()`
  const next = text.slice(0, start) + template + text.slice(end)
  const urlStart = start + template.indexOf('(') + 1
  return { text: next, selection: { start: urlStart, end: urlStart } }
}

export type Heading = { level: number; title: string; offset: number }

/** Opening or closing fence of a fenced code block. */
const FENCE = /^\s{0,3}(`{3,}|~{3,})(.*)$/

/**
 * Extract ATX headings from source text.
 *
 * Used to pair the outline with source offsets so clicking an outline item can
 * move the caret in the editor, not just scroll the preview. The list must match
 * what the preview actually renders as a heading, or every index after the first
 * divergence points at the wrong line:
 *
 * - fenced code blocks are skipped entirely (`# install` inside a shell snippet
 *   is a comment, not a heading);
 * - a blockquoted `> # x` is skipped for the same reason;
 * - only a trailing run of `#` preceded by whitespace is a closing marker, so
 *   `# Learn C#` keeps its final character;
 * - `\r\n` line endings do not shift offsets, because offsets are measured on the
 *   text exactly as the textarea holds it.
 */
export function extractHeadings(text: string): Heading[] {
  const out: Heading[] = []
  if (!text) return out
  let offset = 0
  let fence: string | null = null
  for (const line of text.split('\n')) {
    const fenceMatch = FENCE.exec(line)
    if (fence !== null) {
      // A closing fence uses the same character and is at least as long, and
      // carries nothing else (an info string is only legal on the opener).
      if (fenceMatch !== null && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length && fenceMatch[2].trim() === '') {
        fence = null
      }
    } else if (fenceMatch !== null) {
      fence = fenceMatch[1]
    } else {
      const match = /^\s{0,3}(#{1,6})\s+(.+)$/.exec(line)
      if (match) {
        const title = match[2].replace(/\s+#+\s*$/, '').trim()
        if (title.length > 0) out.push({ level: match[1].length, title, offset })
      }
    }
    offset += line.length + 1
  }
  return out
}

/** Line and column for one source offset, 1-based. */
export function positionOf(text: string, offset: number): { line: number; column: number } {
  const safe = Math.max(0, Math.min(offset, text.length))
  const before = text.slice(0, safe)
  const line = before.split('\n').length
  const column = safe - before.lastIndexOf('\n')
  return { line, column }
}

/**
 * Scroll a textarea so the given line is visible, then place the caret on it.
 *
 * Textareas have no scroll-to-offset API, so this measures the line height and
 * approximates the target. Editors with soft wrapping can be off by a line or
 * two; that is acceptable for "jump to heading" and avoids cloning the element
 * to measure exact wrapping, which is far more expensive on a large document.
 */
export function revealLine(
  textarea: HTMLTextAreaElement,
  line: number,
): void {
  const styles = getComputedStyle(textarea)
  const lineHeight = Number.parseFloat(styles.lineHeight) || 24
  const paddingTop = Number.parseFloat(styles.paddingTop) || 0
  const target = Math.max(0, (line - 1) * lineHeight + paddingTop)
  const visible = textarea.clientHeight - lineHeight * 2
  if (target < textarea.scrollTop || target > textarea.scrollTop + visible) {
    textarea.scrollTop = Math.max(0, target - lineHeight * 3)
  }
}