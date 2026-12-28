# Contributing to Leuit FileTransfer

Thank you for considering contributing to **Leuit FileTransfer**! This project is open source under the **MIT License**.

## Prerequisites
- **Windows 11** (primary target platform)
- **Node.js** v18+ and npm
- **Python 3 + Pillow** *(optional, only needed when regenerating `assets/icon.png` and `assets/icon.ico`)*

## Development Setup

```powershell
# 1. Install dependencies
npm install

# 2. Run the desktop app
npm start

# 3. Optional: run the HTTP server only (with terminal ASCII QR)
npm run server:only
```

## Quick Verification Before Submitting a PR

```powershell
# Check JavaScript syntax across all source files
node --check src/shared/i18n.js
node --check src/main/main.js
node --check src/main/preload.js
node --check src/main/network.js
node --check src/main/server.js
node --check src/main/standalone.js
node --check src/renderer/renderer.js
node --check src/mobile/app.js
```

## Coding Conventions
- Keep dependencies minimal — prefer built-in Node.js APIs and vanilla HTML/CSS/JS.
- Centralize all UI colors in CSS variables (`:root`) using the Leuit palette (`#0B111D`, `#141C2B`, `#1B2436`, `#2A364F`, `#00E5FF` → `#2962FF`).
- Whenever adding or changing UI text, update **all 5 languages** (`en`, `de`, `su`, `jv`, `bew`) in `src/shared/i18n.js` so key parity is preserved.
- Bump the `?v=` query parameter in `src/mobile/index.html` whenever modifying `src/mobile/styles.css`, `src/mobile/app.js`, or `src/shared/i18n.js`.

## Building Windows Installers

```powershell
npm run build:win   # NSIS .exe installer
npm run build:msi   # MSI installer
npm run build:all   # Both .exe and .msi
```

## Submitting Changes
1. Fork the repository and create a descriptive feature/fix branch.
2. Test live on Windows 11 with at least one real smartphone (Android or iOS).
3. Open a Pull Request summarizing what changed and how you tested it.
