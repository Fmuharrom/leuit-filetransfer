# Leuit FileTransfer — System Architecture

## 1. High-Level Overview

**Leuit FileTransfer** is a lightweight, zero-mobile-app-install **Windows 11 ↔ Smartphone (Android & iOS)** local file transfer utility over Wi-Fi/LAN.

The Windows 11 desktop app (Electron) embeds a **Node.js + Express** HTTP server on a dynamically selected free TCP port (default `5178`), detects the active LAN IPv4 adapter, and displays a scannable **QR Code** pointing to the mobile browser UI.

```text
+-------------------------------------------------------+       Local Wi-Fi / LAN (HTTP :5178)       +-------------------------------------------------------+
|                WINDOWS 11 DESKTOP APP                 |                                            |              SMARTPHONE BROWSER (iOS / Android)       |
|                     (Electron)                        |   QR: http://<LAN_IP>:5178/?t=<TOKEN>      |                     (Zero Install)                    |
|                                                       | <========================================> |                                                       |
|  [Main Process: src/main/main.js]                     |                                            |  [Mobile Web UI: src/mobile/*]                        |
|    - Single-instance lock, IPC, config.json           |   GET / & GET /api/session (6s heartbeat)  |    - Gallery / Photos (image/*,video/*, no capture)   |
|    - Native folder picker & Explorer reveal           | -----------------------------------------> |    - File Manager (docs / application/*)              |
|                                                       |                                            |    - Pending Queue + Batching (25 / 50 / 100)         |
|  [Local HTTP Server: src/main/server.js]              |   POST /api/upload-raw                     |    - Sequential XHR Raw Binary Stream (xhr.send(file))|
|    - Single-Device Session Lock (409 DEVICE_LIMIT)    |   (No multipart overhead / zero RAM)       |    - Lock-Screen Anchor: Silent WAV + MediaSession    |
|    - Token Auth (?t= / x-leuit-token)                 | <----------------------------------------- |      + Screen Wake Lock API + Auto-Retry (2x)         |
|    - req.pipe(fs.createWriteStream(...)) -> Disk      |                                            |    - Show Failed Modal + Retry All Failed             |
|    - 12s Stall Watchdog + Auto Partial-File Cleanup   |   POST /api/disconnect                     |    - Disconnect / Connect Controls                    |
|    - Safe Filename Sanitization + Auto-Rename         | <----------------------------------------- |    - 5 Languages (en, de, su, jv, bew)                |
|                                                       |                                            |                                                       |
|  [Desktop UI: src/renderer/*]                         |                                            |                                                       |
|    - QR Code, LAN Adapter Selector, Token Controls    |                                            |                                                       |
|    - Always-Visible Receiving Progress + Batch Info   |                                            |                                                       |
|    - Disconnect Button, Received History, Folder Open |                                            |                                                       |
+-------------------------------------------------------+                                            +-------------------------------------------------------+
```

---

## 2. Core Modules

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| **Main Process** | `src/main/main.js` | Electron lifecycle, single-instance lock, Windows 11 custom titlebar (`titleBarStyle: 'hidden'` + `titleBarOverlay`), IPC handlers, QR generation, and persistent config (`saveDir`, `tokenEnabled`, `language`). |
| **Preload Bridge** | `src/main/preload.js` | Secure `contextBridge` API (`window.leuit`) exposing IPC methods and event listeners with `contextIsolation: true`. |
| **Network Utility** | `src/main/network.js` | Smart LAN IPv4 detection (scores Wi-Fi/Ethernet adapters and deprioritizes WSL/Hyper-V/VMware/Docker/VPN adapters) + automatic free TCP port finder. |
| **HTTP Server** | `src/main/server.js` | Express server providing token auth, single-device session lock, raw binary streaming (`/api/upload-raw`), multipart fallback (`/api/upload`), heartbeat tracking, device/browser detection, disconnect endpoints, and 12s upload stall watchdog. |
| **Standalone Mode** | `src/main/standalone.js` | CLI entry point (`npm run server:only`) to test the HTTP server and terminal ASCII QR code without launching Electron. |
| **Desktop Renderer** | `src/renderer/*` | Single compact Windows 11 window (`860×580`) with Leuit dark glassmorphism palette, always-visible receiving progress bar with batch & total file info, Disconnect button, and received files history. |
| **Mobile Web Client** | `src/mobile/*` | Zero-install responsive web app (`?v=4.3`) with `Cache-Control: no-store`, direct native file pickers, pending queue & batching (`25 / 50 / 100`), sequential raw upload, lock-screen keep-alive, Failed Files modal, and Disconnect/Connect controls. |
| **Shared i18n** | `src/shared/i18n.js` | Single dictionary shared by both Desktop and Mobile UIs supporting 5 languages (`en` default, `de`, `su`, `jv`, `bew`). |
| **Icon Generator** | `scripts/generate-icon.py` | Renders supersampled (`1024×1024`) PNG (`512×512`) and multi-size Windows ICO (`16–256px`) matching `assets/icon.svg`. |

---

## 3. Upload Pipeline (`/api/upload-raw`)

1. **Sequential Queue (Mobile):** Selected files are appended to `pendingQueue` (deduplicated by `name + size + lastModified`). No auto-upload occurs until the user presses **Start Sending**. Files transfer **1 at a time** in configurable batches (`25`, `50`, or `100`) with optional **Auto-send next batch**.
2. **Raw Binary Streaming (Zero Multipart Overhead):** Instead of `multipart/form-data`, the mobile client sends raw bytes via `xhr.send(file)` to `POST /api/upload-raw` with metadata headers:
   - `x-leuit-token`
   - `x-leuit-file-name` (URL-encoded UTF-8)
   - `x-leuit-file-size`
   - `x-leuit-mime-type`
   - `x-leuit-batch-index` / `x-leuit-batch-total`
   - `x-leuit-batch-number` / `x-leuit-batch-total-batches` / `x-leuit-overall-total`
   This completely eliminates `Unexpected end of form` errors and filename encoding corruption.
3. **Direct-to-Disk Streaming (PC):** `req.pipe(fs.createWriteStream(fullPath))` streams chunks straight to disk with **zero RAM buffering** and unlimited Node timeouts (`timeout = 0`, `requestTimeout = 0`).
4. **Real-Time Progress:** Bytes received emit throttled (`~80ms`) IPC events (`server:upload-start`, `server:upload-progress`, `server:upload-done`) to the Desktop UI.
5. **Partial-File Cleanup & Stall Watchdog:** A per-upload watchdog checks `lastDataAt` every `3s`. If no data arrives for **`12s`** (e.g., abrupt Wi-Fi drop with no TCP `FIN`/`RST`), the socket is destroyed, the partial file is deleted, and the Desktop status resets immediately.

*(A multipart `POST /api/upload` endpoint using custom streaming Multer storage remains as a fallback.)*

---

## 4. Lock-Screen Transfer Strategy (iOS Safari & Android Chrome)

To keep browser-based transfers alive even when the smartphone screen locks (without installing a companion app), `src/mobile/app.js` uses the same proven architecture as **Leuit AudioCast**:

1. **Silent 1s 8 kHz PCM WAV `<audio>` Loop:** Generated in memory (`Blob` filled with silence byte `128`), played unmuted at `volume = 0.01` synchronously inside the **Start Sending** user gesture. This grants iOS Safari background execution privilege with zero audible noise.
2. **`MediaSession` API:** Registers the active transfer session (*"Leuit FileTransfer — Sending Files"*) with Lock-Screen / Control Center metadata and `pause`/`stop` handlers mapped to cancel.
3. **`Screen Wake Lock` API:** Requests a screen wake lock when unlocked and re-acquires it on `visibilitychange`.
4. **Auto-Retry on Transient Drops:** Automatically retries up to `2×` after waiting for `visibilitychange` + `online` if a request encounters a temporary disconnect (`error`, `status === 0`, or `5xx`).

---

## 5. Single-Device Session Lock & Device Detection

- **Lock:** `LeuitServer` tracks a single `activeSession` (`ip | deviceLabel`). A second device opening `/` or calling API endpoints receives `409 Conflict` (`DEVICE_LIMIT`) until the active device disconnects (or times out after `15s` without heartbeat/data).
- **Disconnect from PC:** Adds the device to `kickedIds`, aborts any in-flight upload, clears the active slot immediately, and returns `403` (`KICKED`) on subsequent polls until the user manually reloads/rescans on the phone.
- **Disconnect from Phone:** Calls `POST /api/disconnect`, cancels any active transfer, releases Wake Lock / silent WAV audio, stops heartbeat polling, and displays a **Connect** button to reconnect manually.
- **Accurate Browser Detection:** Correctly recognizes iOS third-party browser User-Agent tokens (`CriOS/` → Chrome, `FxiOS/` → Firefox, `EdgiOS/` → Edge, `OPiOS/` → Opera) alongside Android/Desktop browsers.

---

## 6. Known Limitations

- **iOS Photo Library Conversion:** iOS Safari may convert `HEIC → JPEG` / `MOV → MP4` when selecting many photos from the Photo Library. Workaround: tap **Options → Format: Current** inside the iOS picker, or use the **File Manager** button.
- **Manual Lock-Screen Pause:** Pressing Pause on the iOS Lock-Screen media widget cancels the active transfer cleanly.
- **Single-Stream HTTP:** Designed for fast, private local Wi-Fi transfer; HTTP is unencrypted on the LAN (do not expose the port to the public internet).
