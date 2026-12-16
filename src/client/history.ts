/**
 * Undo/redo history for the editor's controlled textarea.
 *
 * The textarea is a controlled React value: every edit replaces the whole
 * `value`, which discards the browser's native undo stack (the browser records
 * edits against the control, and a programmatic value write is not one). That is
 * why a toolbar action used to be un-undoable. This module owns the history
 * instead: it is a pure state machine so the coalescing rules can be tested
 * without a DOM, and the panel only wires keyboard events to it.
 *
 * Granularity follows what writers expect:
 * - a continuous typing burst (single-character edits within `COALESCE_MS`,
 *   still on the tip of the stack) is one step;
 * - anything else — toolbar actions, pastes, imports, large deletions — is its
 *   own step;
 * - a new edit after undoing discards the redo branch.
 *
 * Memory is bounded by both an entry count and a total character budget, so a
 * large document cannot multiply into unstoppable snapshot memory. At least two
 * snapshots (current and previous) are always kept so a single undo remains
 * available even for a very large document.
 */
import type { Selection } from './textEdits'

export type Snapshot = { text: string; selection: Selection }

export type HistoryKind = 'typing' | 'edit'

export type EditDirection = 'insert' | 'delete'

export type HistoryState = {
  entries: Snapshot[]
  /** Index of the current state in `entries`; entries after it are the redo branch. */
  index: number
  lastKind: HistoryKind | null
  /** Direction of the last single-character edit; typing only coalesces same-direction runs. */
  lastDirection: EditDirection | null
  lastAt: number
}

export type RecordOptions = { kind: HistoryKind; at: number; coalesceMs?: number }

/** Maximum number of states kept (typing bursts count as one). */
export const MAX_ENTRIES = 200

/** Soft budget for the total characters held by the stack (~6 MB of UTF-16). */
export const MAX_TOTAL_CHARS = 3_000_000

/** Two single-character typing edits further apart than this start a new step. */
export const COALESCE_MS = 800

export function createHistory(initial: Snapshot): HistoryState {
  return { entries: [initial], index: 0, lastKind: null, lastDirection: null, lastAt: 0 }
}

export function currentSnapshot(history: HistoryState): Snapshot {
  return history.entries[history.index]
}

export function canUndo(history: HistoryState): boolean {
  return history.index > 0
}

export function canRedo(history: HistoryState): boolean {
  return history.index < history.entries.length - 1
}

/**
 * Whether `next` differs from `prev` by exactly one inserted or deleted
 * character (the shape of ordinary typing, as opposed to a paste or selection
 * replacement). Comparing the two strings is O(n) but only reads characters; it
 * is far cheaper than the preview render it exists to keep out of the burst.
 */
export function isSingleCharEdit(prev: string, next: string): boolean {
  if (Math.abs(next.length - prev.length) !== 1) return false
  const shorter = next.length < prev.length ? next : prev
  const longer = next.length < prev.length ? prev : next
  let prefix = 0
  while (prefix < shorter.length && shorter.charCodeAt(prefix) === longer.charCodeAt(prefix)) prefix++
  let s = prefix
  let l = prefix + 1
  while (s < shorter.length && shorter.charCodeAt(s) === longer.charCodeAt(l)) {
    s++
    l++
  }
  return s === shorter.length
}

/**
 * Decide whether one input event is ordinary typing or a discrete edit.
 *
 * The DOM's `inputType` is the truthful signal, and length alone is not:
 * `insertText` also names a one-shot insertion API (dictation, an automated
 * fill, Playwright's insertText), while `deleteContentBackward` may delete a
 * whole selection. Only a one-character insert/delete counts as typing; paste,
 * drop, cut, line breaks and composition commits are discrete edits.
 * A synthetic input event without an `inputType` falls back to the delta, which
 * is the best available answer and what older browsers provide.
 */
export function classifyChange(
  previousText: string,
  nextText: string,
  inputType: string | undefined,
): HistoryKind {
  if (inputType === undefined || inputType === '') {
    return isSingleCharEdit(previousText, nextText) ? 'typing' : 'edit'
  }
  if (inputType === 'insertText') {
    return isSingleCharEdit(previousText, nextText) ? 'typing' : 'edit'
  }
  if (inputType === 'deleteContentBackward' || inputType === 'deleteContentForward') {
    return isSingleCharEdit(previousText, nextText) ? 'typing' : 'edit'
  }
  return 'edit'
}

function trim(history: HistoryState): HistoryState {
  const { entries, index } = history
  if (entries.length <= 2) return history
  let total = 0
  for (const entry of entries) total += entry.text.length
  let start = 0
  while (entries.length - start > 2 && (entries.length - start > MAX_ENTRIES || total > MAX_TOTAL_CHARS)) {
    total -= entries[start].text.length
    start++
  }
  if (start === 0) return history
  return { ...history, entries: entries.slice(start), index: index - start }
}

/**
 * Record a new state on top of the current one.
 *
 * Returns the same object when `next.text` equals the current text: a caret
 * move is not an undoable edit (use {@link withSelection} for that).
 */
export function record(history: HistoryState, next: Snapshot, options: RecordOptions): HistoryState {
  const current = history.entries[history.index]
  if (next.text === current.text) return history

  const coalesceMs = options.coalesceMs ?? COALESCE_MS
  const direction: EditDirection = next.text.length > current.text.length ? 'insert' : 'delete'
  const coalesce = options.kind === 'typing'
    && history.lastKind === 'typing'
    && history.index === history.entries.length - 1
    && history.lastDirection === direction
    && options.at - history.lastAt <= coalesceMs
    && isSingleCharEdit(current.text, next.text)

  if (coalesce) {
    // Replace the tip of the stack instead of pushing: the entry before it is
    // the state the burst started from, which is where one undo should land.
    const entries = history.entries.slice()
    entries[history.index] = next
    return trim({ ...history, entries, lastDirection: direction, lastAt: options.at })
  }

  // A new edit drops the redo branch.
  const entries = history.entries.slice(0, history.index + 1)
  entries.push(next)
  return trim({
    entries,
    index: entries.length - 1,
    lastKind: options.kind,
    lastDirection: direction,
    lastAt: options.at,
  })
}

/** Step one state back, or null when already at the oldest state. */
export function undo(history: HistoryState): { history: HistoryState; snapshot: Snapshot } | null {
  if (history.index <= 0) return null
  const index = history.index - 1
  return {
    history: { ...history, index, lastKind: null, lastDirection: null, lastAt: 0 },
    snapshot: history.entries[index],
  }
}

/** Step one state forward, or null when already at the newest state. */
export function redo(history: HistoryState): { history: HistoryState; snapshot: Snapshot } | null {
  if (history.index >= history.entries.length - 1) return null
  const index = history.index + 1
  return {
    history: { ...history, index, lastKind: null, lastDirection: null, lastAt: 0 },
    snapshot: history.entries[index],
  }
}

/** Keep the current snapshot's caret up to date without adding a history step. */
export function withSelection(history: HistoryState, selection: Selection): HistoryState {
  const current = history.entries[history.index]
  if (current.selection.start === selection.start && current.selection.end === selection.end) {
    return history
  }
  const entries = history.entries.slice()
  entries[history.index] = { ...current, selection }
  return { ...history, entries }
}
