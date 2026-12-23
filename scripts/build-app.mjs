import * as esbuild from 'esbuild'
import { appOptions } from './app-options.mjs'

await esbuild.build(appOptions({ minify: true }))
