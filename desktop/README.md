# Ripple Desktop (Tauri v2)

Low-RAM native desktop shell for Ripple WebRTC (~35–65 MB RAM using the OS system WebView — WKWebView on macOS, WebView2 on Windows, WebKitGTK on Linux).

## Features

- Native system tray (`Show Ripple`, `Toggle Microphone`, `Quit`)
- Global Push-to-Talk shortcut (`Alt+Shift+Space`)
- Hardened macOS runtime + camera/microphone entitlements for Apple Developer signing and notarization

## Local Build

```bash
# Install Tauri CLI once
cargo install tauri-cli --version "^2"

# Development
cd desktop && cargo tauri dev

# Production release bundle (.app / .dmg / .msi / .AppImage)
cd desktop && cargo tauri build
```

## macOS Signing & Notarization (Apple Developer Account)

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
export APPLE_ID="your-apple-id"
export APPLE_PASSWORD="app-specific-password"
export APPLE_TEAM_ID="TEAMID"
cd desktop && cargo tauri build --target universal-apple-darwin
```
