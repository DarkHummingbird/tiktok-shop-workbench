// Build only the public client. Keep the normal Next.js entry and its API untouched.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import tailwind from '@tailwindcss/postcss'

const require = createRequire(import.meta.url)
// Use the project's frozen Vitest toolchain, including its pinned Vite version.
const { build } = await import(require.resolve('vite', { paths: [require.resolve('vitest')] }))
const pages = resolve('shop-pages')
const base = '/tiktok-shop-workbench/'
await build({
  configFile: false, envFile: false, root: pages, base, publicDir: false,
  resolve: { alias: {
    '@': resolve('src'),
    'next/image': resolve(pages, 'image.jsx'),
    'demo-ui/jsx-runtime': resolve(pages, 'runtime.js'),
    'demo-data': resolve(pages, 'demo.js'),
    'demo-boundary': resolve(pages, 'boundary.js'),
  } },
  css: { postcss: { plugins: [tailwind({ base: resolve('src') })] } },
  build: { outDir: resolve(process.argv[2]), emptyOutDir: false },
  plugins: [{
    name: 'shop-pages', enforce: 'pre',
    transform(code, id) {
      if (id.endsWith('/commerce/project-progress.ts')) {
        // Both list selectors are pure. Leave SQLite and the job worker out of Pages.
        const selectors = code.slice(code.indexOf('export function projectDashboard'), code.indexOf('export function reviewContext'))
        return 'import { deliveryLabel } from "./delivery-label";\n' + selectors
      }
      if (!id.includes('/src/app/shop/') || !/\.tsx?$/.test(id)) return
      let imports = ''
      if (id.endsWith('.tsx')) imports += '/** @jsxImportSource demo-ui */\n'
      if (/\bfetch\(/.test(code)) imports += 'import { previewFetch as fetch } from "demo-data";\n'
      if (/\b(localStorage|sessionStorage)\b/.test(code)) imports += 'import { localStorage, sessionStorage } from "demo-boundary";\n'
      if (id.endsWith('/timeline-preview.tsx')) {
        imports += 'import { mediaURL } from "demo-boundary";\n'
        code = code.replace(/const src = (".*timelineVersion=.*);/, 'const src = mediaURL($1);')
      }
      return imports + code.replace(/(["'`])\/shop(?=["'`?])/g, '$1' + base)
    },
  }],
})
