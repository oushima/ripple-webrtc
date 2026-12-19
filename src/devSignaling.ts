import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import type { Plugin } from 'vite'

// Vite keeps the browser on the same origin. The local Go relay listens only
// on loopback and stops when the dev server closes its input pipe.
export function localSignaling(): Plugin {
  let stop: (() => void) | undefined
  return {
    name: 'ripple-local-signaling',
    apply: 'serve',
    async config(_, env) {
      if (env.isPreview || process.env.RIPPLE_SIGNAL_ORIGIN) return
      const child = spawn('go', ['run', '.', '-dev'], {
        cwd: 'signal',
        stdio: ['pipe', 'pipe', 'inherit'],
        windowsHide: true,
      })
      const lines = createInterface({ input: child.stdout })
      stop = () => {
        lines.close()
        child.stdin.end()
      }
      const timeout = AbortSignal.timeout(30000)
      try {
        const [address] = await Promise.race([
          once(lines, 'line', { signal: timeout }),
          once(child, 'exit', { signal: timeout }).then(() => {
            throw Error('Local signaling stopped')
          }),
        ])
        if (!/^127\.0\.0\.1:\d+$/.test(address)) throw Error('Invalid local address')
        const target = 'http://' + address
        return {
          define: { 'import.meta.env.RIPPLE_LOCAL_SIGNAL': 'true' },
          server: {
            proxy: {
              '^/signal$': { target, ws: true },
              '^/healthz$': { target },
              '^/push/decline$': { target },
            },
          },
        }
      } catch {
        stop()
        console.warn('Local signaling unavailable. Install Go to use automatic meeting links.')
      }
    },
    configureServer(server) {
      server.httpServer?.once('close', () => stop?.())
    },
    closeBundle() {
      stop?.()
    },
  }
}
