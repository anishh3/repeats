import { existsSync } from 'node:fs'

// Build-time settings for the browser app, read from the environment (Vercel project settings in production,
// a git-ignored .env.local on a developer's machine). Only the public URL and publishable key are ever bundled.
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

export function appOptions(extra = {}) {
  return {
    // account.js holds the Supabase library; the app loads it only for students who sign in.
    entryPoints: { app: 'src/islands/main.tsx', account: 'src/lib/supabase-backend.ts' },
    bundle: true,
    format: 'esm',
    outdir: 'public/build',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    target: 'es2022',
    define: {
      __SUPABASE_URL__: JSON.stringify(process.env.PUBLIC_SUPABASE_URL || ''),
      __SUPABASE_KEY__: JSON.stringify(process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY || ''),
    },
    ...extra,
  }
}
