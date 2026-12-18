import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { localSignaling } from './src/devSignaling.ts'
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
  // KEEP: the first blur request used to optimize these worker imports and
  // reload both calls. The cold dev-server call test opens Blur mid-call.
  optimizeDeps: {
    include: ['@tensorflow/tfjs-core', '@tensorflow/tfjs-converter', '@tensorflow/tfjs-backend-wasm'],
  },
  plugins: [
    vue(),
    localSignaling(),
    {
      name: 'ripple-tab-pages',
      apply: 'build',
      enforce: 'post',
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          const index = bundle['index.html']
          if (index?.type !== 'asset') return
          // KEEP: Pages returned 404 when a tab was refreshed. Each directory
          // loads the same app, with its resources one level up.
          const source = index.source.toString().replace('<head>', '<head><base href="../">')
          for (const tab of ['calls', 'meetings', 'contacts'])
            this.emitFile({ type: 'asset', fileName: tab + '/index.html', source })
        },
      },
    },
  ],
  worker: { format: 'es' },
  build: { target: ['chrome111', 'safari17', 'firefox115'] },
})
