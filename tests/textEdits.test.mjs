/**
 * Regression tests for the pure editor transformations.
 *
 * The transformation behaviour is intentionally that of the original Markdown
 * 在线编辑器 page (selection rules, placeholders, templates), with the outline
 * extractor hardened for fenced code and trailing hashes. The module under test
 * is TypeScript, so the suite compiles it to a temporary ESM file first.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = mkdtempSync(join(tmpdir(), 'md-editor-tests-'))
const outFile = join(outDir, 'textEdits.mjs')
await build({
  entryPoints: [join(root, 'src/client/textEdits.ts')],
  outfile: outFile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
})
const T = await import(pathToFileURL(outFile).href)
process.on('exit', () => rmSync(outDir, { recursive: true, force: true }))

const sel = (start, end = start) => ({ start, end })

// ---- wrapSelection

test('wrapSelection keeps the wrapped text selected', () => {
  const r = T.wrapSelection('abcd', sel(1, 3), '**', '**')
  assert.equal(r.text, 'a**bc**d')
  assert.deepEqual(r.selection, sel(3, 5))
})

test('wrapSelection with nothing selected leaves an empty pair selected', () => {
  const r = T.wrapSelection('ab', sel(1), '**', '**')
  assert.equal(r.text, 'a****b')
  assert.deepEqual(r.selection, sel(3, 3))
})

test('wrapSelection handles a reversed selection and a placeholder', () => {
  assert.equal(T.wrapSelection('abcd', { start: 3, end: 1 }, '_', '_').text, 'a_bc_d')
  assert.equal(T.wrapSelection('', sel(0), '**', '**', '粗体').text, '**粗体**')
})

// ---- insertAtCursor

test('insertAtCursor keeps the selection between the inserted strings', () => {
  const r = T.insertAtCursor('abcd', sel(1, 3), '<', '>')
  assert.equal(r.text, 'a<bc>d')
  assert.deepEqual(r.selection, sel(5))
})

test('insertAtCursor inserts at a collapsed caret', () => {
  const r = T.insertAtCursor('ab', sel(1), '\n---\n')
  assert.equal(r.text, 'a\n---\nb')
  assert.deepEqual(r.selection, sel(6))
})

// ---- prefixSelectedLines

test('prefixSelectedLines prefixes every touched line and selects the block', () => {
  const r = T.prefixSelectedLines('a\nb', sel(0, 3), '- ')
  assert.equal(r.text, '- a\n- b')
  assert.deepEqual(r.selection, sel(0, 7))
})

test('prefixSelectedLines turns an empty line into the trimmed prefix', () => {
  const r = T.prefixSelectedLines('a\n\nb', sel(0, 4), '- ')
  assert.equal(r.text, '- a\n-\n- b')
})

test('prefixSelectedLines matches the original on an empty document', () => {
  const r = T.prefixSelectedLines('', sel(0), '- ')
  assert.equal(r.text, '-')
  assert.deepEqual(r.selection, sel(0, 1))
})

test('prefixSelectedLines nests like the original when clicked twice', () => {
  const once = T.prefixSelectedLines('quote', sel(0), '> ')
  assert.equal(once.text, '> quote')
  const twice = T.prefixSelectedLines(once.text, sel(0), '> ')
  assert.equal(twice.text, '> > quote')
})

test('prefixSelectedLines on a collapsed caret at EOF prefixes that line', () => {
  assert.equal(T.prefixSelectedLines('a\nb', sel(3), '- ').text, 'a\n- b')
})

// ---- insertHeading

test('insertHeading selects the heading text like the original page', () => {
  const r = T.insertHeading('hello', sel(0), 2)
  assert.equal(r.text, '## hello')
  assert.deepEqual(r.selection, sel(3, 8))
})

test('insertHeading ignores where inside the line the caret is', () => {
  const r = T.insertHeading('hello', sel(3), 2)
  assert.equal(r.text, '## hello')
  assert.deepEqual(r.selection, sel(3, 8))
})

test('insertHeading replaces an existing marker of a different level', () => {
  const r = T.insertHeading('### Old title', sel(6), 1)
  assert.equal(r.text, '# Old title')
  assert.deepEqual(r.selection, sel(2, 11))
})

test('insertHeading clamps the level to 1..6', () => {
  assert.equal(T.insertHeading('x', sel(0), 9).text, '###### x')
  assert.equal(T.insertHeading('x', sel(0), 0).text, '# x')
})

test('insertHeading uses a multi-line selection as the heading text', () => {
  const r = T.insertHeading('a\nb', sel(0, 3), 2)
  assert.equal(r.text, '## a\nb')
})

// ---- insertCodeBlock

test('insertCodeBlock uses the original template and caret position', () => {
  const r = T.insertCodeBlock('abc', sel(3))
  assert.equal(r.text, 'abc\n```\n\n```\n')
  assert.deepEqual(r.selection, sel(8))
})

test('insertCodeBlock puts a selected body inside the fence but still places the caret at its start', () => {
  const r = T.insertCodeBlock('x', sel(1))
  assert.equal(r.text, 'x\n```\n\n```\n')
  assert.deepEqual(r.selection, sel(6))
  const body = T.insertCodeBlock('abc', sel(0, 3))
  assert.equal(body.text, '\n```\nabc\n```\n')
  assert.deepEqual(body.selection, sel(5))
})

// ---- insertLink / insertImage

test('insertLink places the caret inside the empty URL parens', () => {
  assert.equal(T.insertLink('', sel(0)).text, '[]()')
  assert.deepEqual(T.insertLink('', sel(0)).selection, sel(3))
  const r = T.insertLink('abc', sel(1, 2))
  assert.equal(r.text, 'a[b]()c')
  assert.deepEqual(r.selection, sel(5))
})

test('insertImage places the caret inside the empty URL parens', () => {
  assert.equal(T.insertImage('', sel(0)).text, '![]()')
  assert.deepEqual(T.insertImage('', sel(0)).selection, sel(4))
  const r = T.insertImage('a', sel(0, 1))
  assert.equal(r.text, '![a]()')
  assert.deepEqual(r.selection, sel(5))
})

// ---- extractHeadings

test('extractHeadings returns level, title and byte-exact offset', () => {
  const md = '# One\n\ntext\n\n### Three ###'
  assert.deepEqual(T.extractHeadings(md), [
    { level: 1, title: 'One', offset: 0 },
    // '# One' (5) + '\n' + '' + '\n' + 'text' + '\n' + '' + '\n' = 13
    { level: 3, title: 'Three', offset: 13 },
  ])
})

test('regression: headings inside a fenced block are not outline entries', () => {
  const md = '```sh\n# install\n```\n# Real'
  assert.deepEqual(T.extractHeadings(md).map(h => h.title), ['Real'])
})

test('regression: a fence with an info string closes correctly', () => {
  const md = '````md\n# inner\n````\n## After'
  assert.deepEqual(T.extractHeadings(md).map(h => h.title), ['After'])
})

test('regression: a blockquoted heading is not an outline entry', () => {
  assert.deepEqual(T.extractHeadings('> # quoted'), [])
})

test('regression: a trailing hash that is part of the title survives', () => {
  assert.equal(T.extractHeadings('# Learn C#')[0].title, 'Learn C#')
})

test('regression: CRLF offsets still point at the heading', () => {
  const md = 'a\r\n## B'
  const [h] = T.extractHeadings(md)
  // 'a', '\r', '\n' — the newline is a single character, so '##' starts at 3.
  assert.equal(h.offset, 3)
  assert.equal(md.slice(h.offset, h.offset + 2), '##')
})

// ---- positionOf

test('positionOf is 1-based and clamps', () => {
  assert.deepEqual(T.positionOf('abc\ndef', 5), { line: 2, column: 2 })
  assert.deepEqual(T.positionOf('abc', 99), { line: 1, column: 4 })
})
