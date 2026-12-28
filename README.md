<p align="center">
  <img src="assets/icon.svg" alt="Leuit FileTransfer Logo" width="96" height="96" />
</p>

<h1 align="center">Leuit FileTransfer</h1>

<p align="center">
  Lightweight local LAN/Wi-Fi file transfer from <strong>Android &amp; iOS</strong> smartphones to <strong>Windows 11</strong> via QR Code and mobile browser — no mobile app install, no cables, no cloud.
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-00E5FF.svg?style=flat-square" />
  <img alt="Platform: Windows 11" src="https://img.shields.io/badge/Platform-Windows%2011-2962FF.svg?style=flat-square" />
  <img alt="Built with Electron" src="https://img.shields.io/badge/Built%20with-Electron-1B2436.svg?style=flat-square" />
  <img alt="Languages: 5" src="https://img.shields.io/badge/i18n-EN%20|%20DE%20|%20SU%20|%20JV%20|%20BEW-00E5FF.svg?style=flat-square" />
</p>

---

## Documentation

| Document | Description |
| :--- | :--- |
| **[User Guide](docs/USER_GUIDE.md)** | Step-by-step tutorial, iOS/Android tips, batching, Lock-Screen transfer, troubleshooting |
| **[System Architecture](docs/ARCHITECTURE.md)** | High-level diagram, `/api/upload-raw` pipeline, lock-screen anchor, single-device lock |
| **[Changelog](docs/CHANGELOG.md)** | Feature history and fixes (`v1.0.0`) |
| **[Contributing Guide](docs/CONTRIBUTING.md)** | Dev setup, checks, conventions, and Windows installer builds |
| **[Security Policy](docs/SECURITY.md)** | Local-only threat model, precautions, and vulnerability reporting |

---

## Key Features

- **Zero Mobile App Install:** Scan the QR Code from Android or iOS — opens directly in Chrome, Safari, or any mobile browser.
- **Windows 11 Desktop UI:** Single compact dark-glassmorphism window (`#0B111D` → `#141C2B`, `#00E5FF` → `#2962FF` accents) with QR Code, LAN adapter selector, session token controls, destination folder picker, and received history.
- **Raw Binary Streaming (`/api/upload-raw`):** Streams directly to disk with zero RAM buffering and no `multipart/form-data` overhead — handles large videos reliably with unlimited timeouts and a `12s` stall watchdog that cleans up partial files on abrupt Wi-Fi drops.
- **Direct Native File Pickers:**
  - **Gallery / Photos** (`image/*,video/*`, no `capture` attribute)
  - **File Manager** (`.pdf,.doc,.docx,...application/*` for documents, ZIP, APK, WhatsApp downloads, etc.)
- **Pending Queue & High-Scale Batching:** No auto-upload; queue hundreds or thousands of files with deduplication, configurable batch sizes (`25 / 50 / 100`), optional **Auto-send next batch**, **+ Add More Files**, and capped DOM rendering (`MAX_VISIBLE_LOG = 30`).
- **Real-Time Progress & Batch Info (PC & Phone):** Always-visible progress bars showing `%`, filename, bytes, speed (`MB/s`), and batch summary (`Batch 1 of 4 • 185 total files`).
- **Lock-Screen Transfer Anchor (iOS & Android):** Silent 1s 8 kHz PCM WAV `<audio>` loop + `MediaSession` API + `Screen Wake Lock` API (same proven approach as **Leuit AudioCast**) with `2×` auto-retry on transient drops.
- **Show Failed & Retry:** Inspect every failed file with its size and error reason via **`Show Failed (N)`**, then re-queue them all with one tap (**`Retry All Failed`**).
- **Single-Device Session Lock & Disconnect/Connect:** Limits connections to 1 active device at a time (`409 DEVICE_LIMIT`) with unmistakable red **Disconnect** buttons on both Desktop & Mobile and a cyan **Connect** button on Mobile to reconnect.
- **5 Languages Built-In:** English (`en`, default), Deutsch (`de`), Basa Sunda (`su`), Boso Jowo (`jv`), and Betawi (`bew`).
- **Safe File Handling:** Sanitizes filenames against path traversal and Windows reserved names; auto-renames duplicates (`photo.jpg` → `photo (1).jpg`).

---

## Quick Start (Development Mode)

### Prerequisites
- [Node.js](https://nodejs.org/) v18+
- Python 3 + Pillow *(optional, only to regenerate `assets/icon.png` / `assets/icon.ico`)*

```powershell
# 1. Install dependencies
npm install

# 2. Launch the desktop app
npm start

# Optional: run HTTP server only (prints ASCII QR in terminal)
npm run server:only
```

---

## Build Windows Installers (`.exe` / `.msi`)

```powershell
npm run build:win   # NSIS .exe installer
npm run build:msi   # MSI installer
npm run build:all   # Both .exe and .msi
```

Output installers are placed in `dist/`.

---

## Regenerate App Icon

```powershell
pip install Pillow
npm run icon
```

---

## Development & Transparency

**Leuit FileTransfer** was built using **AI-assisted development** (*human-directed architecture, iterative debugging, and end-to-end verification on real Windows 11, iOS & Android hardware*). All source code is open for inspection, auditing, and contribution under the MIT License.

---

## License

Released as open source under the [MIT License](LICENSE).
