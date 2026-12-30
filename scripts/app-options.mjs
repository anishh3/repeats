import { existsSync } from 'node:fs'

// Build-time settings for the browser app, read from the environment (Vercel project settings in production,
// a git-ignored .env.local on a developer's machine). Only the public URL and publishable key are ever bundled.
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

// Repeats' own Google client, shown to every visitor at sign-in, so not a secret. It is the default only
// for a build against Repeats' own Supabase project, which is what accepts its tokens.
const REPEATS_SUPABASE = 'https://mynnlmgxefsoxbmdkjeu.supabase.co'
const REPEATS_GOOGLE = '22206761285-u9tp4u1r3790o8n8tvc09m4gqkrhs19j.apps.googleusercontent.com'

export function appOptions(extra = {}) {
  const supabaseUrl = process.env.PUBLIC_SUPABASE_URL || ''
  const googleId = process.env.PUBLIC_GOOGLE_CLIENT_ID || (supabaseUrl === REPEATS_SUPABASE ? REPEATS_GOOGLE : '')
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
      __SUPABASE_URL__: JSON.stringify(supabaseUrl),
      __SUPABASE_KEY__: JSON.stringify(process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY || ''),
      __GOOGLE_CLIENT_ID__: JSON.stringify(googleId),
    },
    ...extra,
  }
}
