import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 40000,
  expect: { timeout: 10000 },
  use: { baseURL: 'http://127.0.0.1:4297', actionTimeout: 7000 },
  webServer: {
    command: 'cd signal && go run . -addr 127.0.0.1:4297',
    url: 'http://127.0.0.1:4297',
    timeout: 45000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: {
          args: ['--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
        },
      },
    },
    {
      name: 'firefox',
      use: {
        browserName: 'firefox',
        launchOptions: {
          firefoxUserPrefs: {
            'media.volume_scale': '0.0',
            'media.navigator.streams.fake': true,
            'media.navigator.permission.disabled': true,
          },
        },
      },
    },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
})
