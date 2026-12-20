# Ripple

Browser-based peer-to-peer video and voice calls that run from a static site. Camera, microphone, and background effects all start off until you turn them on.

By default, standalone builds skip STUN and TURN and connect over direct invite exchange. If you configure `RIPPLE_SIGNAL_ORIGIN` at build time, Ripple enables public STUN so browsers can reserve six-digit dial codes, open short room links, and get through NATs across networks.

## Running locally

Requires Node.js 22.13+ (or current Node.js 24) and npm.

```sh
npm ci
npm run dev
```

For testing on a phone over your LAN, run `npm run dev:lan`. Browsers only expose the camera and microphone in a secure context, so you will need `localhost` on the same machine or a trusted HTTPS origin across devices.

`npm run build` outputs the static site to `dist/`. Any static host that serves ES modules and `.wasm` files will work.

### Optional Go signaling server

If you want six-digit codes and one-link room joins instead of manual copy/paste invites, run the companion Go broker (see [signal/go.mod](signal/go.mod) for the Go version):

```sh
npm run build
npm run signal
```

Open `http://127.0.0.1:8080` and turn on Self-hosted signaling in Settings. The broker relays SDP offers, answers, and ICE candidates over `/signal` (with a `/healthz` check) and keeps room membership in memory. Media stays peer-to-peer; there is no database, media relay, or server-side recording.

When hosting the frontend and broker on separate origins, set `RIPPLE_SIGNAL_ORIGIN` to the broker's HTTPS origin when building the frontend, and set `RIPPLE_WEB_ORIGIN` on the Go service to the exact frontend origin (no trailing path).

## How calling works

When signaling is enabled, each open tab reserves a temporary six-digit code while the page stays open. Share your code to receive a ring, or dial someone else's code directly from the dock. Dialing your own code starts a local loopback test call with microphone playback muted so you can check audio/video without feedback.

Sharing a link generates a random 128-bit room token in a 22-character URL fragment. Anyone with that link can enter the room, and you can bring in extra people once the call is active. Without signaling, Ripple falls back to manual invite/reply codes that you copy and paste over any messaging app (two tabs in the same browser can pass replies automatically).

If you hang up on a hosted room, clicking Rejoin drops you right back in with your previous camera and microphone state instead of sending you through setup again. After an accidental tab refresh mid-call, Ripple holds a single-use five-minute rejoin hint in session storage and starts with camera and mic off.

## In-call features & limits

Calls run in a full mesh, meaning every peer connects directly to every other peer (`n - 1` connections per device). There is no hard cap in the app, though upload bandwidth and device CPU become the bottleneck once a group gets large (turn off video or background effects if a machine starts dropping frames).

Inside a call you have:

- Screen sharing (replaces outgoing video, releases the camera, excludes system audio)
- Auto, Grid, and Speaker layouts, pinning up to two tiles, and Picture-in-Picture where the browser supports it
- Peer-to-peer chat with text, 63 bundled animated stickers, and local GIF uploads (capped at 2 MiB, 1024 px per side, 240 frames; history clears when you leave)
- Hand raising, quick reactions, countdown timer, and local call recording (requires approval from everyone in the room, capped at 10 minutes / ~64 MiB, saved locally in your tab)
- On-device background blur, animated Aura, lighting/warmth filters, and local photo backgrounds using the [MediaPipe Selfie Segmentation](https://www.kaggle.com/models/mediapipe/selfie-segmentation) model via TensorFlow.js WASM
- On-device captions and translation when the browser supports local `SpeechRecognition` and the `Translator` API
- Custom STUN/TURN entries in Settings (kept in memory only and cleared on hangup), plus live per-peer WebRTC stats and send/receive video/audio bitrate and FPS caps (default capture starts up to 960x540 at 24 fps within a 1.6 Mbps budget; 1-to-1 calls can opt into 60 fps)
- Ten bundled ringtones built from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e) samples ([CC0](https://versilian-studios.com/vsco-community/)), plus push-to-talk (hold Space while muted) and keyboard shortcuts (`Ctrl/Cmd+D` mic, `Ctrl/Cmd+E` camera, `Shift+H` hand)

## Installing & storage

On iOS Safari, use Share -> Add to Home Screen to install Ripple as a standalone web app. Desktop builds also exist in [desktop/README.md](desktop/README.md) (Tauri v2).

Preferences live locally in IndexedDB and `localStorage` (opaque audio device IDs and sound settings). Display names and cropped profile photos (sent to connected peers as 128x128 JPEGs over the data channel) are only saved across sessions if you enable "Remember me on this device". Chat messages, recordings, captions, camera frames, and TURN credentials are never written to browser storage.

## Embedding

You can embed a static build in an iframe as long as both the iframe and the parent page grant the needed permissions on a non-opaque origin:

```html
<iframe
  title="Ripple video call"
  src="./ripple/"
  allow="camera; microphone; speaker-selection; picture-in-picture"
  style="width: 100%; height: 85dvh; border: 0"
></iframe>
```

## Deploying (GitHub Pages + Fly.io)

This repo uses a reviewed-snapshot release script ([scripts/release.mjs](scripts/release.mjs)) backed by `public.sha256` and Gitleaks so local git history, remotes, and stray files never get pushed publicly.

1. Stage your changes and regenerate the manifest (`node scripts/release.mjs manifest > public.sha256`), then review the diff and commit locally.
2. Verify and lock the snapshot digest with `node scripts/release.mjs verify` and `npm run protect -- <SHA256>`.
3. Deploy the Go signaling service from [signal/fly.toml](signal/fly.toml) (keep a single Machine since room state lives in memory):
   ```sh
   npm run release:fly -- APP_NAME https://OWNER.github.io
   ```
4. Build the Pages bundle with `RIPPLE_SIGNAL_ORIGIN=https://APP_NAME.fly.dev npm run build` (or `npm run build:pages`), run a dry run (`npm run release:pages -- OWNER`), then publish both branches:
   ```sh
   npm run release:github -- OWNER
   npm run release:pages -- OWNER STATIC_DIGEST
   ```
5. Point GitHub Pages at the `gh-pages` branch root (`/`), or use the manual workflow in [.github/workflows/pages.yml](.github/workflows/pages.yml) with `RIPPLE_FLY_APP` set. Run `npm run test:host -- SITE_URL SIGNAL_ORIGIN` afterward for a live smoke check.

## Checks & benchmarks

The frontend is built with TypeScript, Vue 3.6 (Vapor mode), and Vite. Running the full test suite needs Go, Gitleaks, and Playwright browsers (plus Java for Nu HTML validation):

```sh
npx playwright install chromium firefox webkit
npm run check
```

Smaller scripts are available for quick loops: `npm run lint`, `npm run typecheck`, `npm run format`, `npm test`, `npm run test:signal`, and `npm run validate`.

After running `npm run build`, you can also benchmark synthetic media pipelines on loopback (output is JSON):

| Command                 | What it checks                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `npm run measure`       | Aura, blur, camera pipeline, two-way call, and teardown                                    |
| `npm run measure:blur`  | Blur worker timing, frame intervals, and slider drag (supports `--peer`, `--portrait`)     |
| `npm run soak`          | Ten back-to-back calls checking heap, DOM nodes, and track cleanup (`RIPPLE_SOAK_SECONDS`) |
| `npm run measure:relay` | Relay-only TURN verification via `RIPPLE_TEST_TURN_URL`, `_USER`, and `_PASSWORD`          |

## License & trademarks

Ripple is licensed under the **GNU Affero General Public License v3.0** (`AGPL-3.0-only`); see [LICENSE](LICENSE). You can inspect, modify, and self-host it, and if you run a modified copy as a network service you must make the modified source available under the same license.

The **Ripple** name, wordmark, and app icons/logo are reserved and not granted under the source license; modified forks or hosted derivatives should use a distinct name and icon. Third-party attributions are listed in [public/NOTICE.txt](public/NOTICE.txt) and [public/OFL.txt](public/OFL.txt).
