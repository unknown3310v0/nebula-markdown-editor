/**
 * Build both halves of the plugin.
 *
 * The Client half is emitted in the loader's frozen-module format: a
 * `window.__ModuleLoader__.load({ id, factory })` registration whose factory
 * pulls `react` from the page's module table. Everything else — Vue, the
 * renderer, KaTeX, the highlighter — is bundled in, because the browser side
 * has no bare-specifier resolution.
 *
 * The optional diagram engines are deliberately external: the application
 * already installs a Mermaid/PlantUML renderer whose vendor script provides
 * `window.mermaid`, and bundling a second 7 MB copy would gain nothing. When
 * they are absent the renderer falls back to showing the fence source.
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const VERSION = String(pkg.version ?? '0.0.0')

rmSync('lib', { recursive: true, force: true })

const BANNER = `window.__ModuleLoader__.load({
\tid: ${JSON.stringify(pkg.name)},
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;`

const FOOTER = `return module.exports;
\t}
});`

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"', __ME_VERSION__: JSON.stringify(VERSION) },
})

await build({
  entryPoints: ['src/client/index.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2020',
  jsx: 'transform',
  sourcemap: false,
  minify: true,
  define: {
    'process.env.NODE_ENV': '"production"',
    __ME_VERSION__: JSON.stringify(VERSION),
  },
  // Shared with the page, never duplicated: a second React would break hooks.
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  // Optional peers the renderer loads through `await import(...)` inside
  // try/catch: the d2/infographic engines, mhchem extension and the stream-diffs
  // worker. None of them is reachable from this panel, and the renderer treats a
  // failed import as "feature absent", so leaving them unresolved costs nothing.
  // `window.mermaid` is read by the renderer when present (provided by the
  // application's diagram plugin); without it a fence shows its source.
  external: [
    'react', 'react-dom', 'react/jsx-runtime',
    'mermaid', 'katex/dist/contrib/mhchem', 'stream-diffs/markstream',
    '@terrastruct/d2', '@d2lang/d2', '@antv/infographic',
  ],
  // CSS from the renderer is replaced by the token-based stylesheet in styles.ts.
  loader: { '.css': 'empty' },
  banner: { js: BANNER },
  footer: { js: FOOTER },
  logLevel: 'warning',
})

// Build-time guard: the registration id must equal the package name, otherwise
// the module table never resolves the bundle and the panel silently disappears
// (routes and the sidebar row would still look fine).
const client = readFileSync('lib/client.js', 'utf8')
if (!client.includes(JSON.stringify(pkg.name))) {
  console.error(`构建失败：lib/client.js 未以包名 ${pkg.name} 注册`)
  process.exit(1)
}
if (!client.startsWith('window.__ModuleLoader__.load(')) {
  console.error('构建失败：lib/client.js 缺少 __ModuleLoader__ 包装（banner 未生效）')
  process.exit(1)
}

const kb = (n) => `${(n / 1024).toFixed(0)} KB`
console.log(`✓ host   lib/index.js   ${kb(readFileSync('lib/index.js').length)}`)
console.log(`✓ client lib/client.js  ${kb(readFileSync('lib/client.js').length)}`)
