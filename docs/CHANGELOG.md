# Changelog

All notable changes to **Leuit FileTransfer** are documented here.

## [1.0.0] — 2026-12-28

### Added
- **Windows 11 Desktop App (Electron):** Single compact dark-glassmorphism window (`860×580`), custom draggable titlebar, QR Code generator, LAN adapter selector, session token toggle/refresh, folder picker, File Explorer reveal, and Windows Firewall reminder.
- **Zero-Install Mobile Web UI:** Responsive browser interface for Android (Chrome) and iOS (Safari/Chrome) with direct **Gallery / Photos** (`image/*,video/*`, no `capture`) and **File Manager** (`application/*` + document extensions) pickers.
- **Raw Binary Streaming (`POST /api/upload-raw`):** Streams raw file bytes straight to disk (`req.pipe(fs.createWriteStream(...))`) with zero RAM buffering and unlimited Node timeouts (`timeout = 0`, `requestTimeout = 0`). Eliminates `multipart/form-data` `Unexpected end of form` errors.
- **Pending Queue & Configurable Batching:** Removed auto-upload; added **Ready to Send** panel with deduplication, cached byte totals, configurable batch size (`25 / 50 / 100`, default `50`), **Auto-send next batch**, **+ Add More Files**, and **Clear Queue / Cancel**.
- **High-Scale Mobile Rendering:** Caps visible transfer log rows (`MAX_VISIBLE_LOG = 30`) and batch chips (`MAX_VISIBLE_CHIPS = 6`), with throttled DOM progress updates (`65ms`) to handle thousands of queued files smoothly.
- **Real-Time Progress Bars (Desktop & Mobile):** Always-visible progress cards showing percentage, filename, transferred/total bytes, live speed (`MB/s`), and **Batch & total files info** directly below the receiving status (`Batch X of Y • Z total files`).
- **Failed Transfer Inspection & Retry:** Dedicated **`Show Failed (N)`** button and dark modal listing every failed file with its size and reason, plus **`Retry All Failed`**.
- **Lock-Screen Background Transfer Anchor:** Silent 1s 8 kHz PCM WAV `<audio>` loop + `MediaSession` API + `Screen Wake Lock` API (ported from Leuit AudioCast) with `2×` auto-retry on transient drops.
- **Single-Device Session Lock & Disconnect/Connect Controls:** Enforces 1 active device at a time (`409 DEVICE_LIMIT`), adds distinct red **Disconnect** buttons with power icons on both Desktop & Mobile, `kickedIds` guard, and cyan **Connect** button on Mobile when disconnected.
- **Multi-Language Support (i18n):** 5 built-in languages — English (`en`, default), Deutsch (`de`), Basa Sunda (`su`), Boso Jowo (`jv`), and Betawi (`bew`) — persisted on both Desktop and Mobile.
- **App Icon Assets:** Squircle dark-navy vector icon (`assets/icon.svg`) plus Python generator producing `assets/icon.png` (`512×512`) and multi-size Windows `assets/icon.ico` (`16–256px`).

### Fixed
- Eliminated `Unexpected end of form` multipart errors by switching primary uploads to `/api/upload-raw` and moving Multer fallback progress tracking inside `_handleFile`.
- Added 12-second per-upload inactivity watchdog + `req.on('close')` cleanup so abrupt Wi-Fi drops automatically delete partial files and reset Desktop `Receiving from...` status.
- Fixed iOS browser detection (`CriOS/` → Chrome, `FxiOS/` → Firefox, `EdgiOS/` → Edge, `OPiOS/` → Opera) so Chrome on iPhone is no longer mislabeled as Safari.
- Disabled mobile static asset caching (`Cache-Control: no-store`) and added cache-busting query strings so mobile browsers always load the latest UI.
