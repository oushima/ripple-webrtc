# Ripple

Peer-to-peer video calls for teams. Ripple runs from a static site. Camera, microphone and camera effects start off. Standalone builds start with STUN and TURN off, while builds configured with `RIPPLE_SIGNAL_ORIGIN` enable public STUN by default to reserve a code, set up short invitations and traverse NATs across networks. Without a configured service, Ripple defaults to direct exchange.

## Run locally

Use Node.js 22.13 or a current Node.js 24 release and npm.

```sh
npm ci
npm run dev
```

Open the local address in the terminal. Use `npm run dev:lan` for layout checks on the local network. Browsers require a secure context for the camera and microphone. Use localhost on one device or a trusted HTTPS origin across devices. The production build is the contents of `dist` after `npm run build`. Serve that directory with a static host supporting JavaScript modules and WebAssembly.

## Install Ripple

On iPhone, open Ripple in Safari, tap Share, choose Add to Home Screen and turn on Open as Web App if offered. The icon starts on Meetings. An invitation stays out of the installation URL. Calls still need network connectivity. The app limits accidental page zoom on touchscreens and keeps the photo editor’s pinch gesture independent. Browsers and operating systems control accessibility zoom.

## Meetings and contacts

The home screen accepts a six-digit Ripple code or invitation. **New** opens the meeting menu. On the hosted app, choose an instant meeting, make a link for later or schedule a date and time. A scheduled meeting uses the same link each time it opens. The browser does not send calendar invitations. Copy the link and share it with the intended participants. Anyone with a link can enter. Deleting a calendar entry does not invalidate copies of the link.

**Calls** opens contact search. On a small screen, use **Main menu → Calls**. Enter a complete code to dial or select a contact. A contact is a local reminder. A code can expire and later be assigned to someone else. Verify the code before calling. Choose **Edit** to change or delete a meeting or contact.

**Open dialer** takes you to the camera preview, device menus and direct exchange. A bookmark ending in `?view=preview` and embedded frames open at this step. Incoming calls can still arrive on the calendar. Desktop notifications are optional and need permission and an open page.

### Browser storage

IndexedDB holds calendar entries including room identifiers, contacts and interface preferences on this browser origin. Clearing site data removes these entries. The browser can restrict or evict this storage. If it is unavailable, the page displays a notice and uses temporary state. Names and cropped profile photos persist only when **Remember me on this device** is selected. Leave it off on a shared device. Disabling it removes the saved copy. Other open tabs can retain their current display name and photo until refreshed.

Sound preferences and opaque audio device identifiers use local storage. A reload hint uses session storage. The library stores no chat, recordings, caption text, camera frames, SDP or TURN credentials. Deploy to a dedicated origin if other applications on the site should have no access to the browser database.

## Make a call

The hosted page registers a temporary six-digit code when it opens. The server reserves each code for one connected page at a time. Tap your code to copy it. Use the pencil on your preview or Display name in Settings to choose a label. The caller’s chosen name and temporary code appear on the incoming screen. The **Their Ripple Code** field fills in as soon as the call arrives. After a missed, declined or completed call, tap **Dial** to call back. These digits stay editable in the open page and are discarded on reload. Names are excluded from links. No device is opened when you arrive. Permissions and capture status are checked separately, so a busy microphone does not produce a request to change permissions.

- **Dial**. Enter the other person's six-digit code and tap Dial or press Enter. They see the incoming call over the animated mint background. They can preview the camera behind the call controls, mute or choose audio before accepting. This full-screen preview fills the screen. Normal video framing returns once the video call starts. Slide the handset, tap Answer or use the keyboard to answer. No call media is sent until the invitation is accepted. A pending ring expires after 45 seconds. The caller hears three soft pulses and sees **No answer**. The other person sees **Missed call**. A 47-second browser timer backs up the server. Turn off Sound effects to silence the pulses. Returning to the page while it is still ringing restores the controls. Closing a tab, losing its connection or the OS suspending the site can interrupt ringing. Use Decline on screen. Hardware buttons and system call notifications are controlled by the operating system.
- **Test call**. Dial your own code and answer to try a local call. Two WebRTC endpoints run in the same tab. The second tile displays decoded video. Microphone playback is disabled to prevent feedback. This checks the media path on this device. It cannot test connectivity to another network.
- **Profile photo**. Open your profile, choose a photo, adjust the crop, then select Use photo and Done. Only connected participants receive the 128 × 128 JPEG through a data channel. The original, its metadata and the hidden corners stay out of the message. There is no photo in the ring request or invite. Removing a photo updates peers, who may already have saved a copy. Refresh clears an unsaved photo.
- **Share link**. Select Share or use the clipboard beside the link, then select Enter. Without a system share menu, Share copies the link. Closing and reopening the sheet keeps the link. The next call after hangup gets a fresh room link. Anyone with that link can enter the room. Open the link, enter your name if prompted and select Enter. Ripple exchanges connection details automatically. Neither person needs to send a reply code. Invite more participants from inside the call. The link encodes a random 128-bit room identifier in a 22-character URL fragment. Keep it private.
- **Direct exchange**. On a standalone build, or with Self-hosted signaling off, choose Create invite and send the code privately. The other person can open it or choose Use invite. Tabs in the same browser storage partition exchange the reply automatically. Across devices, use Share link with signaling on. For a direct invitation without that service, the recipient can send a reply privately. The caller chooses Use a manual reply, pastes it and selects Connect.

These six digits route calls inside Ripple worldwide. They are public addresses and provide no proof of identity. Keep the tab open to keep the same code across calls. While you are in a call, your line is busy. Tap **Share link** above the video or on the voice call screen to invite someone into the current room. Use the clipboard beside the link to copy it. After hanging up, either person can dial the other again with the same six digits. The tab can recover a lost line using a private, in-memory key while its reservation remains active or among the last 64 releases. Reloading, switching signaling off, a server restart or losing the reservation can change your code. Answer only expected calls. The service keeps code reservations, recent releases and pending rings in memory. An open page counts as an active connection for hosting.

### Choose audio devices

Tap **Audio** on the phone screen or open **Settings → Audio devices**. Speaker and microphone are separate choices. A checkmark follows each selected route. Duplicate default entries are merged when the browser identifies the same device. **System default** lets the device decide. If the browser hides device names, allowing microphone access can make more devices available. On iPhone, use Control Center for outputs Safari does not expose.

Explicit choices are stored in this browser using device IDs. The app does not save hardware names or send the selection to the broker or other participants. If the browser changes the IDs, disallows storage or revokes permission, a device may need to be selected again. Choosing a microphone while muted never turns it on.

**Mute** stops Ripple’s microphone capture. **Unmute** requests a new track on the existing connection, so restarting can take a moment or require permission. The camera and receiving media players stay attached. **Stop video** releases the camera. On iPhone the [green indicator](https://support.apple.com/en-us/108331) can stay on for the camera alone. Another page or app can also keep a device in use.

### Sounds

Open **Settings → Sounds** or **Call options → Sounds**. Choose from ten original ringtones. **Ripple** is the default. Tap a name to select it, or use its play button to preview once without changing the selection. **Use default** restores Ripple. The volume slider controls alerts independently of voice playback. **Incoming ringtone** and **Sound effects** can be turned off separately. The effects include ringback, connection, departure, unavailable, message and copy sounds.

On the incoming screen, **Silence** quiets just that call. Answer and Decline still work. **Play ringtone** resumes it. Browsers can [restrict autoplay](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay). On a fresh dialer, tap **Enable ringtone** to hear two seconds of the selected tune. Normal interaction can also enable audio. If the call arrives first, **Enable sound** retries playback during the call. When the browser supports the Audio Session API, the incoming ringtone and its preview request the media playback route while the microphone is idle. This can temporarily pause music. Ripple restores automatic routing when ringing stops or microphone capture starts. On iPhone, check media volume, Silent Mode and the selected speaker if the preview is inaudible. Keep the page in front. Safari can [interrupt audio](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/state) when switching apps or locking the phone. The dialer retries an outstanding ring on return, unless it was silenced or the call ended. A page the operating system has suspended or closed cannot reliably ring.

The ten original pieces run from 23 to 38 seconds. Ripple opens with a solo violin motif in D, gives the middle section to a clarinet, then brings the plucked melody back. Skyline opens with a horn call, gives the flute a quieter middle, then brings the theme back over rising strings. The other arrangements include a piano waltz, a bossa nova, a flute air in 6/8 and a five-beat vibraphone tune. Instrument recordings come from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e) by Versilian Studios, [released under CC0](https://versilian-studios.com/vsco-community/).

The dialer preloads only the selected ringtone when ringing is on. The stereo mixes are served from the same site. If the recording is unavailable or slow during an incoming call, the browser plays a local arrangement of that tune’s opening bars. Short interface cues are synthesized locally. These sounds never enter the call mix. The ringtone name, volume and two switches stay in local storage when available. They contain no contact details or call contents.

### Refreshing a call

After a same-tab reload during a connected shared or dialed call, choose **Rejoin** to return with a fresh connection. Camera and microphone start off. Re-enter custom ICE credentials if needed. No chat, recordings, device preferences or caller names are restored. Direct calls need a fresh invitation after refresh.

The reload prompt uses a one-use, five-minute hint in session storage. It includes the shared room token when applicable. It is scoped to the page and configured service, but other scripts on the same origin can access session storage. Explicit hangup clears it. A browser that disables storage or discards a page without a pagehide event can prevent recovery.

Direct invitations contain connection details and can include network addresses. Use a private, trusted channel. Long links can be truncated by messaging apps. Paste the complete link as plain text if necessary. A link starting with a loopback address works only on that device. Other devices can paste the invitation into their own copy of Ripple.

## How many people can join?

Ripple has no fixed participant count. In a [full mesh](https://www.rfc-editor.org/rfc/rfc7667.html#section-4.1), each device connects to every other device. A call with _n_ people needs _n − 1_ connections per device and _n × (n − 1) ÷ 2_ pairs across the call.

| People | Connections per device | Pairs across the call |
| -----: | ---------------------: | --------------------: |
|      4 |                      3 |                     6 |
|      8 |                      7 |                    28 |
|     12 |                     11 |                    66 |
|     16 |                     15 |                   120 |

The practical limit depends on the slowest uplinks, available download speed, how many people send video, and each device's ability to encode and decode it. WebRTC also needs a reachable path between each pair. The browser may refuse more connections or reduce quality. Turn off video or background effects if a device struggles. A selective forwarding unit can reduce the sending load for larger meetings. Ripple uses direct peer connections even with the optional Go service.

Select **Capacity** before joining or tap the participant count during a call. Layout and pins apply only to your screen.

- **Auto** makes the other person’s video the main picture. Drag your preview to a corner or move it with the arrow keys. Tap it to enlarge or reduce it. For small groups, the preview docks beside the other tiles when there is space. For larger video calls on tall screens, four participants stay in view. Swipe along the bottom row for the rest.
- **Grid** keeps the tiles equal. **Speaker** emphasizes a participant based on reported audio levels. In groups, tap a participant or use the pin button to keep up to two people in view. Selecting a layout clears pins.
- **Picture in Picture** opens a supported receiving video over other apps. This requires browser support for that stream and permission from any embedding page. The operating system controls window size and placement. The browser can suspend background capture. The system window shows the decoded video without Ripple’s page-level cropping or mirroring.

## Connect across networks

Distance affects delay. NAT, firewall rules and local address discovery determine whether the peers can find a route. A manual exchange can work on a shared LAN or with directly routable addresses. Two isolated browsers can also fail to resolve each other's private mDNS hostnames on the same machine.

| Setting               | What it does                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| Direct exchange       | Exchanges the WebRTC offer and answer through the users. No signaling endpoint or ICE service is contacted. |
| Self-hosted signaling | Uses the optional Go service for one-link joins and ICE restarts. Media flows between participants.         |
| STUN                  | Discovers a public-facing network address. Both peers may need to configure it.                             |
| TURN                  | Relays encrypted packets when a direct route fails. The provider may charge for traffic.                    |

To use your own ICE service, open **Settings**, enable **STUN or TURN** and enter one provider URI per line. Supply credentials for TURN. Settings are held in memory. Credentials are excluded from invite codes and cleared when leaving. Use short-lived credentials for a deployed demo.

Loss of signaling leaves working media alone. Both participants see a reconnecting message when the broker or the peer channel can report the interruption. The first retry is scheduled after 250 ms, then the delay increases to at most five seconds. Returning online triggers another attempt. The phone view distinguishes an interrupted media path from an unavailable call service. An existing peer can relay recovery messages. If every signaling path is lost, reconnect with a fresh invitation. A network change can require a TURN relay even after a successful call.

## Call quality

Open **Settings → Call quality** before or during a call. Preferences apply immediately and stay in the current tab.

- **Video** sets the outgoing resolution target, incoming resolution request, independent send and receive frame-rate preferences and total video upload budget. Audio only asks other Ripple clients to stop sending you video. It leaves your own camera choice alone.
- **Audio** sets a per-recipient microphone bitrate target. Data saver requests 24 kbps, Voice 48 kbps and High 96 kbps. Echo cancellation, noise suppression and automatic gain are adjustable where the browser supports them. The microphone uses a mono preference.
- **Live stats** samples each connection every two seconds while the panel is visible. It shows available codec, resolution, throughput, frame rate, ping (round-trip time), incoming packet loss and jitter data. It omits network addresses and device IDs.

Automatic capture starts at up to 960 × 540 and 24 fps. The default 1.6 Mbps video budget is shared among recipients. Manually requested HD can raise that budget. The browser manages congestion continuously. Every four seconds Ripple checks fresh loss reports in each direction and encoder CPU limits. Two consecutive samples above 7% loss lower the target. Further loss lowers it again. Healthy reports restore quality in stages. Group size, the camera, effects and browser support limit the actual result. Effects render up to 640 × 360 or its portrait equivalent. The limits exclude audio and network overhead.

For one-to-one calls, **Send FPS** and **Receive FPS** each offer up to 60 fps. A request never raises the other sender’s selection. The camera, browser and connection must support the rate. The [WebRTC sender setting](https://www.w3.org/TR/webrtc/#dom-rtcrtpencodingparameters-maxframerate) defines a ceiling. Check **Live stats** for delivered rates. The camera reading is the device’s reported setting. To limit repeated encoding in a mesh, Ripple budgets up to 20 fps for 2–3 remote peers, 15 for 4–11 and 10 for 12 or more. Blur follows these limits, including opt-in 30 and 60 fps. Other effects are capped at 24 fps. These are app choices. The sender can reduce an impaired link to 10 or 6 fps without applying that limit to other recipients.

### Background blur performance

A worker processes one camera frame at a time for the whole call. It uses that frame’s foreground mask, so motion never borrows a mask from a different frame. Moving the slider updates the strength for the next job. A change to another effect still discards outdated results. The [video frame callback](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback) schedules fresh frames and skips busy ticks. The [canvas stream](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream) publishes each completed change without a second frame timer. When processing slows, the interval increases. A hidden tab checks at most four times a second and skips muted or unchanged input.

Let **P** be the number of output pixels and **M** the 256 × 144 segmentation input. The worker progressively halves both dimensions and blends two neighboring levels. This approximates a soft blur. The slider controls strength, not a Gaussian radius in pixels. Apart from rounding, the smaller images contain at most `P/4 + P/16 + … < P/3` pixels in total. The final blend and composite take **Θ(P)** work. Writing a full arbitrary output frame already requires **Ω(P)** pixel writes. The browser’s own camera capture, scaling and codec costs depend on the device.

Including inference cost **I(M)**, the algorithm uses **O(P + M + I(M))** work per frame. Image storage is **O(P + M)** plus the model and its working memory. Queue depth is **O(1)** regardless of call length. Only the foreground plane is read from the pinned model, saving 147,456 bytes per frame. Portrait input converts 81 active columns of 256 and leaves the rest zero. In a group, filtering runs once and WebRTC still has one outgoing connection per remote participant.

## During the call

- **Present now** uses the browser's sharing picker. A successful share replaces the outgoing video, releases the camera and leaves the microphone alone. Stop presenting before restarting the camera. System audio is excluded.
- **People** searches the call roster. **Meeting tools** includes a local countdown timer, recording where supported, view controls and live statistics. On compact screens open **Call options**.
- **Raise hand** and quick reactions use the peer data channel. Reactions are temporary. Settings control animation, visibility, sound and screen reader announcements.
- **Captions** use [on-device speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally) for incoming audio when available. Caption translation requires the browser's [Translator API](https://developer.mozilla.org/en-US/docs/Web/API/Translator). These features can require language downloads. There is no hosted recognition fallback.
- **Settings → Audio** includes push to talk. Hold Space while muted with focus outside an input or button. Release it to stop capture. Control or Command with D toggles the microphone, E toggles the camera and Shift + H toggles your hand. Browser shortcuts can take priority.

- Video fills each tile by default. Turn off **Fill video tiles** in **Call layout** to see the entire picture with its original aspect ratio. Each player tracks its own camera dimensions independently of the viewer's screen. Speaking participants light up. Tap another person's name to mute or unmute playback on this device. Nobody can switch on someone else's microphone.
- Under **Background**, choose an animated Aura, blur or local replacement photo. Polish softens fine detail. Lighting lifts shadows and Warmth adjusts color. They change the outgoing image too. The default original path has no processing worker.
- **Mirror my preview** controls the self-view. **Mirror for others** tells the other Ripple clients how to display your video. Leave it off to keep signs and text readable. **What others see** shows this choice before compression using the existing camera player. Both options are independent and the receiving browser mirrors the picture locally. For a photo background, use a browser-readable image up to 12 MB. Drag, pinch or use arrow keys and the Zoom slider. Rotate or flip the crop, then select Use photo. Removing the active background with a live camera switches to Aura. Choosing Original reveals the room.
- **Chat** carries text, 63 original animated stickers and local GIFs on a separate peer data channel. Each GIF is limited to 2 MiB, 1024 pixels per side, 240 frames and 24 million full-frame pixels. Up to 100 messages and four GIFs are retained locally until leaving. No chat database or GIF service is used. There is no replay for later arrivals. Recipients can still save what they see.
- **More → Record call** requests approval from all connected participants. Nobody can start this recorder without everyone agreeing. Recording stops when someone withdraws permission, joins, leaves or disconnects. The file mixes the agreed roster at up to 960 × 540 and 15 fps. Chat is excluded. Device-local mute excludes that person's audio. The file stays in the recorder's tab until saved or discarded. The limit is ten minutes or approximately 64 MiB. No server recording, transcription provider or cloud media storage is configured.

## Optional Go service

Use the Go version in [go.mod](signal/go.mod) or later.

```sh
npm run build
npm run signal
```

Open [the local service](http://127.0.0.1:8080) and enable **Self-hosted signaling** before starting. Share the same room link with the team. Anyone holding it can join. The service is a trusted participant in connection setup. It sees session descriptions and network candidates but has no database, recording feature or media endpoints.

The default build looks for the service on its own origin. To split hosting, build with `RIPPLE_SIGNAL_ORIGIN` set to the HTTPS origin of the signaling service. The browser checks `/healthz` and exchanges room and participant IDs inside the encrypted WebSocket at `/signal`. Invitations cannot choose an arbitrary service. Configure the backend with one exact HTTPS `RIPPLE_WEB_ORIGIN` without a path. All projects on one Pages hostname share the same origin. Apply limits at the proxy for public traffic.

## GitHub Pages and Fly.io

Publish the source to `main` and the reviewed static build to `gh-pages`. Pages uses a relative base for project subpaths. The [Fly configuration](signal/fly.toml) runs a single stateless container. Keep exactly one Machine because room membership lives in process memory. A restart loses the roster and clients reconnect. The Machine can stop when idle. Hosting and traffic can incur charges.

1. Create an empty public GitHub repository named `ripple-webrtc`. Enable secret scanning and push protection. Create the Fly application in the intended organization.
2. Run the release checks below. Use a local Fly login and GitHub CLI login. Keep credentials outside the repository and outside frontend build variables.
3. Deploy the approved signaling files with `npm run release:fly -- APP_NAME https://OWNER.github.io`. Replace the placeholders with the actual app name and lower-case site origin. Use the custom HTTPS origin instead if applicable.
4. Publish the approved source with `npm run release:github -- OWNER`. This targets only the named owner's `ripple-webrtc` repository.
5. Set `RIPPLE_SIGNAL_ORIGIN` to `https://APP_NAME.fly.dev` for `npm run build`. Run `npm run release:pages -- OWNER` for a local dry run. Inspect the built site and verify its digest before running `npm run release:pages -- OWNER STATIC_DIGEST`. The app adds an empty `.nojekyll` file to the uploaded build.
6. In the repository's Pages settings choose **Deploy from a branch**, `gh-pages`, and the root directory. After Pages completes, run `npm run test:host -- SITE_URL SIGNAL_ORIGIN` with the full HTTPS project URL ending in a slash and the HTTPS backend origin. This opt-in test opens a real room using muted synthetic media.

For an alternative automated build, select GitHub Actions as the Pages source, set the public repository variable `RIPPLE_FLY_APP` to just the Fly app name and run the [manual workflow](.github/workflows/pages.yml) on main. This option builds the approved source on GitHub and needs an account that can run Actions.

### Publication safeguards

The development checkout should have no public push remote. Install Gitleaks 8.30 or later and use a trusted installation of Git and Node.js. The first release starts from an empty public history. Later releases extend only the public tip recorded locally. The publisher builds a separate Git object database, uses a fixed generic identity and message, and pushes only the selected source or site ref. Each has a separate local release record. Local commits, other branches, tags, working files and local Git configuration are excluded.

- For an existing reviewed snapshot, inspect the files and `public.sha256`. Compare its SHA-256 digest independently, then run `npm run protect -- REVIEWED_SHA256` to install the local staged-file check and raw-push block. The approval digest lives in Git metadata.
- For a change, stage the intended files. Run `node scripts/release.mjs manifest` to print the proposed hashes. Review the actual staged diff and file list before replacing `public.sha256`. Stage the manifest and commit locally. Review and approve the new digest explicitly. A changed binary or previously unsupported file type needs a code review of the allowlist as well.
- Run `npm run release:check` to assemble and verify the approved commit locally without a network push. The optional Actions workflow verifies the content manifest before building. The Fly deployment sends only the seven named signaling build and configuration files.
- Hooks only protect the checkout where they were installed. Administrators can bypass them, edit files on GitHub or use another client. Secret scanners cannot recognize all private text. Review every approved byte before it leaves the machine. Revoke any exposed credential immediately. Deleting a file in a later commit does not erase its history.

## Embed

Serve the static build at the iframe source. Allow camera and microphone access in both the iframe and the parent site's Permissions Policy. Give the frame a non-opaque origin.

```html
<iframe
  title="Ripple video call"
  src="./ripple/"
  allow="camera; microphone; speaker-selection; picture-in-picture"
  style="width: 100%; height: 85dvh; border: 0"
></iframe>
```

For an embedded demo, open a separate instance per participant. Share a direct invitation or host the optional signaling service. All clients need a viable network route. If a browser blocks remote playback, select **Play media**.

## Implementation and checks

- The interface uses TypeScript, Vue Vapor and Vite. Vue 3.6 is pinned to a release candidate. Menu timing, focus styles and reduced motion are shared across screens. Google Sans Latin is served locally under the [SIL Open Font License](public/OFL.txt). The pinned font is the normal variable weight file from @fontsource-variable/google-sans 5.3.5.
- Each participant has a color shared across the call. A worker draws a continuously evolving field of liquid shapes with a different path per color and no fixed playback loop. The renderer reuses frame storage and stops animating covered, offscreen and hidden tiles. Reduce Motion freezes the pattern. No wallpaper download is required.
- WebRTC negotiates audio and video slots even when both devices start off. Changing devices replaces the track on each connection. Presence messages carry display names, device state, visibility and link quality.
- The [Google MediaPipe landscape model](https://www.kaggle.com/models/mediapipe/selfie-segmentation) runs on demand through TensorFlow.js and WebAssembly. A worker segments a downscaled frame and composites the result locally. Only one frame is being processed at a time. Backgrounds are visual effects and can miss details.
- [Browser tests](tests/calls.spec.ts) use fake devices or generated media. The WebKit group cases pair a WebKit caller with Chromium peers. Tests include cancellation, device loss, loss of signaling, stalled direct connections, keyboard focus, motion, iframe layout and worker cleanup.
- The release tests require Gitleaks. The browser suite launches the Go broker locally. Install Go as specified in [go.mod](signal/go.mod) to run `npm test` and `npm run check`, even if deploying a static site.
- The [Go tests](signal/main_test.go) cover room boundaries, duplicate connections, capacity, sender identity and cleanup. The local Nu HTML Checker validates source, production HTML and rendered states. It needs Java, which the checker can download if missing.

```sh
npx playwright install chromium firefox webkit
npm run check
```

Run `npm run format` to format source. Individual checks are `lint`, `typecheck`, `test`, `test:signal` and `validate`. Build before running browser tests or HTML validation separately.

## Measure a production build

Build once with `npm run build` and install the Playwright browsers as above. These checks serve the built app on loopback. They use synthetic media without accessing a physical camera. Chromium is the default browser.

| Command                 | What it exercises                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run measure`       | Animated and black tiles, original camera, Aura, blur, a two-way call and cleanup                                         |
| `npm run measure:blur`  | Measure worker time, presentation intervals, frame age and slider motion with a clock-coded video source                  |
| `npm run soak`          | Ten calls in the same two browser contexts. The first call runs for a minute, sampling both directions every five seconds |
| `npm run measure:relay` | An optional relay-only call. This requires a TURN server you control and can consume relay bandwidth                      |

Use `npm run measure:blur -- webkit --portrait --peer` for a portrait WebKit sender and a separate Chromium receiver. The peer run reports decoded fps from WebRTC counters under steady blur and during a continuous drag. Without `--peer`, the test also sweeps the strength and samples source-to-preview age in a separate window. Choose `chromium`, `webkit` or `firefox`, set `BLUR_FPS` to an available rate and `BLUR_SECONDS` to 2–30 seconds per window. For example, `BLUR_FPS=60 npm run measure:blur -- chromium --peer`. The generated 960 × 540 input is fixed across builds, even if the app requests a smaller camera image. Compare the same input, browser, machine and settings. Only Chromium reports process CPU. The blur benchmark excludes the separate receiver from that CPU figure.

For a longer first call, set `RIPPLE_SOAK_SECONDS` to a multiple of five between 5 and 3600. For the relay check, set `RIPPLE_TEST_TURN_URL`, `RIPPLE_TEST_TURN_USER` and `RIPPLE_TEST_TURN_PASSWORD` in the process environment. Use temporary test credentials. The check fails if either selected route bypasses TURN. Ripple still starts with no external servers.

The measurement scripts print JSON. Preview frame rates subtract dropped frames. The relay check follows the transport’s selected candidate pair and fails if the route is ambiguous. Browser CPU is reported as null when a process exits between samples or a counter resets. Use `npm run --silent measure` or `npm run --silent soak` to redirect just the results. They fail on console warnings or errors, stalled audio or video counters, and unreleased capture tracks, media elements or peer connections. A successful result is scoped to the device and network that ran the test.

- **Delivery.** WebRTC statistics give decoded frames, received audio packets, packet loss, received bitrate, jitter and round-trip time. Loopback removes most network variability. These checks cannot rate real speech quality or prove an international route.
- **Responsiveness.** Display intervals measure the spacing of animation callbacks. Click-to-frame measures the delay from a click handler to the next animation callback. Both differ from physical screen latency. Compare the same display refresh rate and browser version.
- **Cost.** Renderer task time and process CPU time include different work. The latter covers all Chromium processes in the run, including both callers. Neither measures power consumption. Assess sustained battery use and thermal behavior on the target phone.
- **Cleanup.** The soak check collects the JavaScript heap, DOM node count and listener count after each hangup. Look for retained media and growth that continues after warm-up. Isolated increases can reflect compiled code or browser buffers.

See [third-party notices](public/NOTICE.txt) for bundled components and model provenance.

## License & trademarks

Ripple is licensed under the **GNU Affero General Public License v3.0** (`AGPL-3.0-only`) — see [LICENSE](LICENSE). You are free to inspect, audit, modify, and self-host Ripple; if you run a modified version as a network service, you must make your modified source available under the same license.

The **Ripple** name, wordmark, and app icons/logo are reserved and are not granted under the source license; modified forks or hosted derivatives should use a distinct name and icon. Third-party attributions remain in [public/NOTICE.txt](public/NOTICE.txt) and [public/OFL.txt](public/OFL.txt).
