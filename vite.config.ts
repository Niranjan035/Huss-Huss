/// <reference types="node" />
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Pin the root to this config file's directory so the dev server can never
// resolve a parent or sibling project instead of this one.
const projectRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: projectRoot,
  plugins: [react()],
  server: {
    host: true,
    port: 5174,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
})
