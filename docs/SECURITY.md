# Security Policy

## Scope & Threat Model

**Leuit FileTransfer** is designed strictly for **local Wi-Fi / LAN** file transfers between your own smartphone and Windows 11 PC:

- **100% Local:** No cloud servers, no external API calls, no analytics or telemetry.
- **Session Token (Enabled by Default):** QR Code URLs include a random token (`?t=<token>`) required by both page entry and all API endpoints. Clicking **Refresh Token** immediately invalidates old tokens and disconnects active sessions.
- **Single-Device Session Lock:** Only one smartphone can connect at a time. Additional devices receive `409 Conflict` (`DEVICE_LIMIT`) until the active session disconnects or expires.
- **Safe File Handling:**
  - Filenames are sanitized against path traversal (`path.basename`), illegal Windows characters, and reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1–9`, `LPT1–9`).
  - Existing files are never overwritten (`auto-rename` appends ` (1)`, ` (2)`, etc.).
  - Aborted or stalled uploads automatically remove partial files from disk.
- **Electron Hardening:** Renderer uses `contextIsolation: true` and `nodeIntegration: false`, communicating strictly through the `contextBridge` API in `src/main/preload.js`.

## Important User Precautions

- **Do not expose port `5178` (or the app's active port) to the public internet** via router port forwarding. Local transfers use plain HTTP inside your LAN.
- Allow **Leuit FileTransfer** only on the **Private networks** profile in Windows Defender Firewall — never Public Wi-Fi.
- Consider upgrading/removing the legacy `multer` v1 fallback dependency in a future release if you only need `/api/upload-raw`.

## Reporting a Vulnerability

If you discover a security vulnerability, please open a **private security advisory** on the project's GitHub repository (do not disclose exploitable issues publicly before a fix is available). Include:
1. A clear description of the issue and affected file(s).
2. Steps to reproduce.
3. Expected vs. actual behavior.
