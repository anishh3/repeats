import { existsSync } from 'node:fs'

// Build-time settings for the browser app, read from the environment (Vercel project settings in production,
// a git-ignored .env.local on a developer's machine). Only the public URL and anon key are ever bundled.
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

export function appOptions(extra = {}) {
  return {
    entryPoints: ['src/islands/main.tsx'],
    bundle: true,
    format: 'esm',
    outdir: 'public/build',
    entryNames: 'app',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    target: 'es2022',
    define: {
      __SUPABASE_URL__: JSON.stringify(process.env.PUBLIC_SUPABASE_URL || ''),
      __SUPABASE_ANON_KEY__: JSON.stringify(process.env.PUBLIC_SUPABASE_ANON_KEY || ''),
    },
    ...extra,
  }
}
