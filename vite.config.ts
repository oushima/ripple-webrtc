import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
const origin = process.env.RIPPLE_SIGNAL_ORIGIN ?? ''
if (
  origin &&
  (new URL(origin).origin !== origin || !origin.startsWith('https://') || /[*]/.test(origin))
)
  throw Error('RIPPLE_SIGNAL_ORIGIN must be a public HTTPS origin without a path or credentials')

export default defineConfig({
  envDir: false,
  envPrefix: [],
  define: { 'import.meta.env.RIPPLE_SIGNAL_ORIGIN': JSON.stringify(origin) },
  base: './',
  plugins: [vue()],
  worker: { format: 'es' },
  build: { target: ['chrome111', 'safari17', 'firefox115'] },
})
