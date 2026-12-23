import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

// Только в сборке: в режиме разработки горячей перезагрузке нужны встроенные скрипты.
const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' https: data:",
      },
      injectTo: 'head-prepend',
    },
  ],
}

export default defineConfig({ main: { build: { rollupOptions: { input: { index: 'src/main/index.ts', mcp: 'src/main/mcp.ts' } } } }, preload: {}, renderer: { plugins: [react(), csp] } })
