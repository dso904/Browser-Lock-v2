import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

const root = import.meta.dirname

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    target: 'chrome120',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        popup: resolve(root, 'popup.html'),
        options: resolve(root, 'options.html'),
        lockscreen: resolve(root, 'lockscreen.html'),
        background: resolve(root, 'src/background/index.ts'),
      },
      output: {
        entryFileNames: chunkInfo => chunkInfo.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
      },
    },
  },
  resolve: { alias: { '@': resolve(root, 'src') } },
})
