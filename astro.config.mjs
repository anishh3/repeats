import { createReadStream, cpSync, existsSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'astro/config'

const bankRoot = join(process.cwd(), 'data')

function bankFiles() {
  return {
    name: 'bank-files',
    hooks: {
      'astro:server:setup'({ server }) {
        server.middlewares.use((req, res, next) => {
          const url = (req.url || '').split('?')[0]
          if (!url.startsWith('/data/')) return next()
          const rel = decodeURIComponent(url.slice('/data/'.length))
          const file = normalize(join(bankRoot, rel))
          if (!file.startsWith(bankRoot) || !existsSync(file) || !statSync(file).isFile()) {
            res.statusCode = 404
            res.end('Not found')
            return
          }
          const type = file.endsWith('.webp') ? 'image/webp' : 'application/json; charset=utf-8'
          res.setHeader('Content-Type', type)
          res.setHeader('Cache-Control', 'public, max-age=604800')
          createReadStream(file).pipe(res)
        })
      },
      'astro:build:done'({ dir }) {
        cpSync(bankRoot, join(fileURLToPath(dir), 'data'), { recursive: true })
      },
    },
  }
}

export default defineConfig({
  // The one official address: canonical links, the site map and the labels for search engines are built on it.
  site: 'https://repeats-zbve.vercel.app',
  output: 'static',
  trailingSlash: 'never',
  integrations: [bankFiles()],
  build: { format: 'directory' },
})
