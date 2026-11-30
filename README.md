# PopStall

English · [简体中文](README.zh-CN.md)

<p align="center">
  <img src="src-tauri/icons/icon.png" alt="PopStall icon" width="160">
</p>

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Version: 0.1.0](https://img.shields.io/badge/version-0.1.0-orange.svg)](package.json)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.19.0-brightgreen.svg)](package.json)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20Android-lightgrey.svg)](#quick-start)

**Share a folder, not a server.** PopStall (闪摊) is a cross-platform Tauri app for peer-to-peer local folder sharing. A host turns a directory into a "stall" and shares an iroh ticket; a visitor opens that stall in an isolated WebView through a loopback proxy. Shared bytes travel over iroh QUIC, and PopStall does not operate a content server for those files.

## Why PopStall

- **No hosted content backend.** The host serves the folder locally with axum on `127.0.0.1`; visitors reach it through an iroh tunnel.
- **Built for real networks.** Connections prefer direct paths, then iroh relays, and only then an optional helper relay for multi-layer LAN, NAT, or CGNAT environments.
- **Honest about trust.** A helper is useful but untrusted. Its UI label is never disguised as a direct connection, and helper-bridged streams are sealed end to end with AES-256-GCM.
- **Verified content.** Published files carry BLAKE3 digests. Visitors verify before caching or playback, including media range and Merkle proof checks.
- **Reader-first visitor experience.** Images, music, video, novels, documents, and plain sites get a focused reader UI with day/green/night paper modes.
- **One codebase for desktop and Android.** The React app and state are shared; layout adapts with responsive breakpoints. Android uses SAF folder picking.
- **Bilingual by default.** Chinese and English are selected from the OS language and can be switched by the user.

## Features

### Hosting and discovery

- Turn any local folder into a stall and copy an `EndpointTicket` share code.
- Discover live stalls and helpers in the plaza using gossip and pkarr HTTP announcements.
- Degrade to read-only discovery when no board publish secret is available; established encrypted sessions continue during external discovery outages.
- The share code waits for relay addresses when available. If no relay address is present, the visitor rediscovers the host by endpoint identity.

### Visitor isolation

- The visitor page runs in a separate `stage-*` WebView that matches no Tauri capability.
- A loopback proxy binds to `127.0.0.1` and enforces path validation, restricted hosts, navigation rules, and CSP.
- Tauri internals are removed from the stage WebView by an isolation script.

### Network path transparency

- Route status shows direct, relay, or helper paths, plus digest verification, retries, and degraded state.
- Port mapping is disabled by default. When explicitly enabled, it probes PCP → NAT-PMP → UPnP and falls back to relay if mapping fails.
- Helper sessions have a per-session bandwidth budget. Helper cannot read payloads; it only sees routing metadata needed to bridge the connection.

### Integrity and media

- BLAKE3 full-file digests are generated for published files.
- Bundled app assets are not given fake file digests.
- Audio and video are transferred per file with temporary-file playback while bytes arrive, short range slices, `Content-Range` checks, and Merkle proofs for ranged verification.
- If a digest or range check fails, bad cache data is discarded and the range is retried.

### Reader and UI

- Stall kinds: `music`, `image`, `video`, `novel`, `document`, `site`, `app`.
- Image lightbox with zoom and drag; audio player without autoplay; video list with range/blob playback.
- Novel pagination handles common encodings, with reading position and paper-mode persistence.
- Desktop keeps a sidebar; phones keep bottom navigation; safe areas, touch targets, focus, and i18n text expansion are handled in the shared UI.

## Quick start

PopStall is a Tauri application, not a browser app. **Do not open the Vite dev URL in a browser** — folder picking needs Tauri permissions and will fail there.

Prerequisites:

- Node.js `>=20.19.0` (`.nvmrc` pins `22`).
- Rust stable and the platform prerequisites for [Tauri 2](https://v2.tauri.app/start/prerequisites/).
- Android SDK only if you are building Android.
- Python `>=3.10` for the Android post-init script.

```bash
nvm use 22
npm install
npm run tauri dev
```

`npm run dev` starts the Vite frontend only; use `npm run tauri dev` for the real application.

To try the app:

1. In one client, choose `examples/hello-stall`, open the stall, and copy the share code.
2. In another client, paste the share code into the visitor panel. Two processes on the same machine also work.
3. Or open the plaza and enter a stall discovered there.

The first time a stall opens, the app writes `endpoint.key` into the system application data directory with Unix mode `0600`. This is the node identity. **Never commit it.**

## Build and package

Frontend and reader bundle:

```bash
npm run build
npm run build:reader
```

`npm run build` runs TypeScript checking, builds the frontend, and writes `dist/`. `npm run build:reader` builds the bundled visitor reader into `.reader-build/` and copies it to `src-tauri/src/server/exhibit.bundle.html`. The generated bundle is tracked, so include it in the same commit when reader assets change.

Desktop packages:

```bash
npm run package
```

Artifacts:

- macOS: `src-tauri/target/release/bundle/macos/PopStall.app`
- Linux: the generated `.AppImage`
- Windows: either `npm run package:windows` or the full helper script below

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1
```

The Windows script installs Node LTS, Rustup stable MSVC, and Visual Studio build tools when needed. Installers are written to `src-tauri\target\release\bundle\nsis\`, and the portable executable is `src-tauri\target\release\popstall.exe`. Windows 11 already ships WebView2.

## Android

```bash
npm run android:init
npm run android:dev
npm run android:build
```

`npm run android:init` runs `tauri android init` and applies the repository overlay in `scripts/android-post-init.py`. For signed release builds, set `POPSTALL_ANDROID_KEYSTORE`, `POPSTALL_ANDROID_KEY_ALIAS`, `POPSTALL_ANDROID_KEY_PASSWORD`, and `POPSTALL_ANDROID_KEYSTORE_PASSWORD`. An unsigned APK cannot be installed.

Android and desktop share the same UI code. Platform differences are kept at the boundary: Android uses `pick_saf_folder`, desktop uses the Tauri directory dialog, and capabilities are granted only to the `main` WebView.

## Checks

There is no dedicated npm `test` or `lint` script in this repository. TypeScript checking happens inside `npm run build`; Vitest tests and Rust unit tests are run directly:

```bash
npx vitest run
cargo test --manifest-path src-tauri/Cargo.toml
npm run build
```

Optional UI review:

```bash
npm run doctor
npx react-doctor@latest --verbose --scope changed
```

Before opening a pull request, also run `git diff --check` and confirm both README language versions still agree.

## How it works

```mermaid
flowchart LR
  H[Host app] -->|axum 127.0.0.1| F[Local folder]
  H -->|iroh QUIC<br/>ALPN popstall/http/1| V[Visitor app]
  V --> P[Guest loopback proxy]
  P --> W[Isolated stage WebView]
  V --> D[Plaza gossip + pkarr]
  V -. preferred .-> R[iroh relay]
  V -. fallback .-> X[Untrusted helper<br/>AES-GCM sealed]
```

1. The host scans a local folder, builds a digest index, and serves files from a random loopback port.
2. The iroh endpoint publishes the stall using ALPN `popstall/http/1` and produces a share code.
3. The visitor app starts its own loopback proxy and opens the visitor page in a capability-free WebView.
4. Page requests are framed over iroh to the host. Media requests stream through a dedicated path that verifies ranges while the temporary file fills.
5. If direct and relay paths fail, a helper may bridge the streams. The helper path is sealed with a one-time X25519 session and bound to persistent Ed25519 identities, so helper cannot read the content.

Operational limits: 20 visitors per stall, 32 streams per visitor, 8 MiB/s downlink budget, 4096-byte path limit, 128 MiB response cap, 32 GiB media cap, and 1 MiB request body cap.

## Architecture

| Layer | Main code | Responsibility |
| --- | --- | --- |
| UI and state | `src/` | Studio, plaza, route status, helper desk, stage chrome, bilingual UI |
| Visitor reader | `src/reader/` | Bundled gallery, audio/video, novel, document, and site views |
| Tauri commands | `src-tauri/src/commands.rs`, `src-tauri/src/state.rs` | Host/stage/guest orchestration and session lifecycle |
| P2P | `src-tauri/src/p2p/` | iroh endpoint, ALPN protocol, plaza, helper, identity, integrity, sealed streams |
| Guest proxy | `src-tauri/src/proxy/` | Loopback HTTP proxy, media streaming, navigation and CSP boundary |
| Local server | `src-tauri/src/server/` | axum folder hosting, catalog, generated reader bundle, thumbnails |
| Security | `src-tauri/src/security/` | Path validation, SSRF/navigation rules, budgets, visitor limits |

See [Architecture](docs/ARCHITECTURE.md) and the [IPC contract](docs/IPC_CONTRACT.md) for deeper notes.

## Project layout

```text
src/                         React desktop/Android app
src/reader/                  Bundled visitor reader
src/i18n/                    Chinese/English dictionaries and locale switching
src-tauri/src/               Rust backend
src-tauri/src/p2p/           iroh networking, helper, plaza, integrity, sealed streams
src-tauri/src/proxy/         Guest proxy and media delivery
src-tauri/src/server/        Local folder host and generated bundle
src-tauri/src/security/      Path, navigation, and bandwidth boundaries
src-tauri/capabilities/      Main-only Tauri capabilities
scripts/                     Packaging and Android overlay scripts
docs/                        Architecture, IPC, and plans
examples/hello-stall/        Small sample stall for first run
```

## Contributing

Issues and pull requests are welcome at [github.com/coojee2012/PopStall](https://github.com/coojee2012/PopStall).

- Keep desktop and Android on shared components and state; use responsive breakpoints rather than platform forks.
- Add new UI strings to both Chinese and English dictionaries and let the app choose the language automatically.
- Do not disguise helper paths as direct connections or weaken its untrusted status.
- Never commit `endpoint.key`, keystores, generated node data, or debug artifacts.
- Regenerate `src-tauri/src/server/exhibit.bundle.html` when changing reader assets.
- Run the checks above and keep this README and [README.zh-CN.md](README.zh-CN.md) in sync.

More background: [design system](DESIGN.md), [project plan](PROJECT_PLAN.md), [hot-update plan](docs/HOT_UPDATE_PLAN.md) (plan only), [bootstrap node placeholder](bootstrap-node/README.md), and [templates placeholder](templates/README.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
