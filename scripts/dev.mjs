import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import * as esbuild from 'esbuild'

// Same options as `npm run build:app`, minus minify so errors point at real lines.
const context = await esbuild.context({
  entryPoints: ['src/islands/main.tsx'],
  bundle: true,
  format: 'esm',
  outdir: 'public/build',
  entryNames: 'app',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  target: 'es2022',
  logLevel: 'info',
})
// The first build finishes before astro starts, so the page never loads a stale or missing app.js.
await context.rebuild()
await context.watch()

// Run astro's own entry file with node: spawning the `astro` shim fails on Windows without a shell.
const astroBin = join(dirname(createRequire(import.meta.url).resolve('astro/package.json')), 'astro.js')
const astro = spawn(process.execPath, [astroBin, 'dev', ...process.argv.slice(2)], { stdio: 'inherit' })

const stop = async (code) => {
  await context.dispose()
  process.exit(code ?? 0)
}
astro.on('exit', stop)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => astro.kill(signal))
