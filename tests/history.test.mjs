/**
 * Undo/redo state-machine tests.
 *
 * The panel's history is a pure module precisely so its coalescing, branch
 * truncation and memory limits can be pinned here, away from keyboard events.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = mkdtempSync(join(tmpdir(), 'md-editor-history-'))
const outFile = join(outDir, 'history.mjs')
await build({
  entryPoints: [join(root, 'src/client/history.ts')],
  outfile: outFile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
})
const H = await import(pathToFileURL(outFile).href)
process.on('exit', () => rmSync(outDir, { recursive: true, force: true }))

const at = end => ({ start: end, end })
const snap = (text, end = text.length) => ({ text, selection: at(end) })

test('a fresh history cannot undo or redo', () => {
  const h = H.createHistory(snap('a'))
  assert.equal(H.canUndo(h), false)
  assert.equal(H.canRedo(h), false)
  assert.equal(H.undo(h), null)
  assert.equal(H.redo(h), null)
})

test('single-character typing within the window coalesces into one step', () => {
  let h = H.createHistory(snap(''))
  h = H.record(h, snap('a'), { kind: 'typing', at: 1000 })
  h = H.record(h, snap('ab'), { kind: 'typing', at: 1100 })
  h = H.record(h, snap('abc'), { kind: 'typing', at: 1200 })
  assert.equal(h.entries.length, 2)
  assert.equal(H.currentSnapshot(h).text, 'abc')
  const stepped = H.undo(h)
  assert.equal(stepped.snapshot.text, '')
})

test('typing bursts separated by a pause are separate steps', () => {
  let h = H.createHistory(snap(''))
  h = H.record(h, snap('a'), { kind: 'typing', at: 1000 })
  h = H.record(h, snap('ab'), { kind: 'typing', at: 2000 })
  assert.equal(h.entries.length, 3)
  assert.equal(H.undo(H.undo(h).history).snapshot.text, '')
})

test('a toolbar edit is its own step even mid-burst', () => {
  let h = H.createHistory(snap(''))
  h = H.record(h, snap('a'), { kind: 'typing', at: 1000 })
  h = H.record(h, snap('**a**'), { kind: 'edit', at: 1010 })
  h = H.record(h, snap('**a**b'), { kind: 'typing', at: 1020 })
  assert.equal(h.entries.length, 4, 'no coalescing across an edit')
  assert.equal(H.undo(h).snapshot.text, '**a**')
})

test('a multi-character change never coalesces as typing', () => {
  let h = H.createHistory(snap(''))
  h = H.record(h, snap('a'), { kind: 'typing', at: 1000 })
  h = H.record(h, snap('abc'), { kind: 'typing', at: 1010 })
  assert.equal(h.entries.length, 3)
})

test('isSingleCharEdit recognises one-character insertions and deletions', () => {
  assert.equal(H.isSingleCharEdit('abc', 'abxc'), true, 'middle insertion')
  assert.equal(H.isSingleCharEdit('abc', 'ac'), true, 'middle deletion')
  assert.equal(H.isSingleCharEdit('abc', 'abcd'), true, 'append')
  assert.equal(H.isSingleCharEdit('abc', 'axc'), false, 'same-length replacement')
  assert.equal(H.isSingleCharEdit('abc', 'abxy'), false, 'two characters')
  assert.equal(H.isSingleCharEdit('abc', 'abc'), false, 'no change')
})

test('undo/redo move through states and restore stored selections', () => {
  let h = H.createHistory({ text: 'one', selection: { start: 1, end: 1 } })
  h = H.record(h, { text: 'two', selection: { start: 2, end: 2 } }, { kind: 'edit', at: 1000 })
  const back = H.undo(h)
  assert.equal(back.snapshot.text, 'one')
  assert.deepEqual(back.snapshot.selection, { start: 1, end: 1 })
  const forward = H.redo(back.history)
  assert.equal(forward.snapshot.text, 'two')
  assert.deepEqual(forward.snapshot.selection, { start: 2, end: 2 })
})

test('a new edit after undo discards the redo branch', () => {
  let h = H.createHistory(snap('a'))
  h = H.record(h, snap('ab'), { kind: 'edit', at: 1000 })
  h = H.record(h, snap('abc'), { kind: 'edit', at: 2000 })
  h = H.undo(h).history
  assert.equal(H.canRedo(h), true)
  h = H.record(h, snap('abX'), { kind: 'edit', at: 3000 })
  assert.equal(H.canRedo(h), false)
  // 'a', 'ab', then the new branch 'abX' — the dropped 'abc' is gone.
  assert.equal(h.entries.length, 3)
})

test('typing right after undo does not merge into the pre-undo state', () => {
  let h = H.createHistory(snap(''))
  h = H.record(h, snap('a'), { kind: 'typing', at: 1000 })
  h = H.record(h, snap('ab'), { kind: 'typing', at: 1100 })
  const back = H.undo(h)
  const after = H.record(back.history, snap('ac'), { kind: 'typing', at: 1200 })
  assert.equal(after.entries.length, 2)
  assert.equal(H.undo(after).snapshot.text, '')
})

test('withSelection updates the current snapshot without adding a step', () => {
  let h = H.createHistory(snap('abc', 3))
  const moved = H.withSelection(h, { start: 1, end: 2 })
  assert.equal(moved.entries.length, 1)
  assert.deepEqual(H.currentSnapshot(moved).selection, { start: 1, end: 2 })
  assert.equal(H.withSelection(moved, { start: 1, end: 2 }), moved, 'no-op returns same object')
})

test('the stack is capped by entry count and adjusts the index', () => {
  let h = H.createHistory(snap(''))
  let text = ''
  for (let i = 0; i < 250; i++) {
    text += 'x'
    h = H.record(h, snap(text), { kind: 'edit', at: 1000 + i })
  }
  assert.equal(h.entries.length, H.MAX_ENTRIES)
  assert.equal(H.currentSnapshot(h).text.length, 250)
  // The oldest retained state is the one 199 steps back: 250 - 199 = 51 chars.
  let steps = 0
  let cur = h
  for (;;) {
    const stepped = H.undo(cur)
    if (stepped === null) break
    cur = stepped.history
    steps++
  }
  assert.equal(steps, H.MAX_ENTRIES - 1)
  assert.equal(H.currentSnapshot(cur).text.length, 250 - (H.MAX_ENTRIES - 1))
})

test('the character budget keeps at least current and previous', () => {
  const big = 'a'.repeat(2_000_000)
  const next1 = 'b'.repeat(1_000_000)
  const next2 = 'c'.repeat(1_000_000)
  let h = H.createHistory(snap(big))
  h = H.record(h, snap(next1), { kind: 'edit', at: 1000 })
  h = H.record(h, snap(next2), { kind: 'edit', at: 2000 })
  assert.equal(h.entries.length, 2)
  assert.equal(H.currentSnapshot(h).text, next2)
  assert.equal(H.undo(h).snapshot.text, next1)
})

test('typing only coalesces in one direction (delete then type is two steps)', () => {
  let h = H.createHistory(snap('x'))
  // Selecting all and deleting, then typing: one-character delta both times,
  // but these are two distinct actions and one undo must not swallow both.
  h = H.record(h, snap(''), { kind: 'typing', at: 1000 })
  h = H.record(h, snap('a'), { kind: 'typing', at: 1100 })
  assert.equal(h.entries.length, 3)
  assert.equal(H.undo(h).snapshot.text, '')
})

test('consecutive deletions coalesce into one step', () => {
  let h = H.createHistory(snap('abc'))
  h = H.record(h, snap('ab'), { kind: 'typing', at: 1000 })
  h = H.record(h, snap('a'), { kind: 'typing', at: 1100 })
  assert.equal(h.entries.length, 2)
  assert.equal(H.undo(h).snapshot.text, 'abc')
})

test('classifyChange follows the DOM inputType', () => {
  assert.equal(H.classifyChange('', 'a', 'insertText'), 'typing')
  assert.equal(H.classifyChange('', 'PASTE', 'insertText'), 'edit', 'one-shot insert API is not typing')
  assert.equal(H.classifyChange('x', '', 'deleteContentBackward'), 'typing')
  assert.equal(H.classifyChange('xyz', '', 'deleteContentBackward'), 'edit', 'deleting a selection is one step')
  assert.equal(H.classifyChange('', 'PASTE', 'insertFromPaste'), 'edit')
  assert.equal(H.classifyChange('', 'a', undefined), 'typing', 'synthetic events fall back to the delta')
  assert.equal(H.classifyChange('', 'ab', undefined), 'edit')
})
