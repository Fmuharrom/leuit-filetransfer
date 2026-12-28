# Leuit FileTransfer — User Guide

Transfer files over local Wi-Fi/LAN from your **Android** or **iOS** smartphone to your **Windows 11 PC** — no mobile app install, no cables, no cloud upload.

---

## 1. Quick Start

1. **Launch on Windows 11:**
   - Run the installed **Leuit FileTransfer** app (or in development mode, run `npm start`).
   - If **Windows Defender Firewall** asks for permission, check **Private networks** and click **Allow access**.
2. **Connect Your Phone:**
   - Make sure your **PC** and **phone** are connected to the **same Wi-Fi / LAN network** (avoid Guest Wi-Fi with AP isolation).
   - Scan the **QR Code** displayed on the PC screen using your phone's camera (or type the local URL manually).
3. **Choose Files on Your Phone:**
   - **Gallery / Photos:** Opens your photo & video library directly (no camera capture prompt).
   - **File Manager:** Opens Files / File Manager for documents, PDFs, ZIPs, APKs, WhatsApp downloads, and other files.
4. **Review & Send:**
   - Selected files are added to the **Ready to Send** queue (no automatic upload).
   - You can tap **+ Add More Files** to add more photos or documents before sending.
   - Choose your preferred **Batch** size (`25`, `50`, or `100` — default **`50`** for smooth mobile stability).
   - Toggle **Auto-send next batch** (on by default) if you are transferring multiple batches.
   - Tap **Start Sending**.

---

## 2. Recommended Tips for Large Batches & Videos

### iOS (iPhone / iPad)
- **Avoid browser freeze when picking many photos:** Select **20–30 photos/videos at a time**, then tap **+ Add More Files** to queue hundreds or thousands safely.
- **Avoid HEIC → JPEG / MOV → MP4 conversion:** Inside the iOS Photos picker, tap **Options** → set **Format** to **Current** (original files transfer much faster).
- **Transferring with Screen Locked:** When you tap **Start Sending**, Leuit FileTransfer plays a silent background audio session (`MediaSession`) to keep the transfer running even if the screen locks. Do **not** tap Pause on the Lock-Screen widget unless you want to cancel.

### Android
- If choosing from **Google Photos (cloud)** feels slow, use **File Manager** and pick directly from local folders (`DCIM/Camera` or `Downloads`).

---

## 3. Progress, Batch Info & Failed Files

- **Always-Visible Progress Bar (PC & Phone):**
  - Displays current file progress (`0%–100%`), active filename, size transferred / total, and live speed (`MB/s`).
  - During batch transfers, a second line below the receiving status shows:
    ```text
    Receiving file 3 of 50
    Batch 1 of 4 • 185 total files
    ```
- **Show Failed & Retry:**
  - If any file fails (e.g., Wi-Fi dropped or session token changed), a **`Show Failed (N)`** button appears in the mobile **Transfer List** header.
  - Tap **`Show Failed (N)`** to inspect every failed filename, size, and error reason.
  - Tap **`Retry All Failed`** to put all failed files right back into the queue without re-selecting them manually.

---

## 4. Single-Device Lock, Disconnect & Connect

Only **1 smartphone** can be connected at a time to keep transfers clean and stable.

- **Disconnect from PC:** Click the red **`Disconnect`** button next to the connection status pill. Any in-flight upload is canceled safely and the slot is immediately freed for another device.
- **Disconnect from Phone:** Tap the red **`Disconnect`** button in the top-right header.
- **Reconnect / Connect:** After disconnecting, the red button turns into a cyan **`Connect`** button on your phone. Tap it to reload and reconnect cleanly.

---

## 5. Language Switcher (5 Languages)

Use the language dropdown in the top-right corner of **both** Desktop and Mobile UIs:
- `EN` — **English** *(default)*
- `DE` — **Deutsch**
- `SU` — **Basa Sunda**
- `JV` — **Boso Jowo**
- `BEW` — **Betawi**

Your preference is saved automatically (`config.json` on PC, `localStorage` on phone).

---

## 6. Destination Folder & Duplicate Files

- Default destination folder is **`Downloads`** on Windows.
- Click **Change Folder** to pick a custom folder, or **Open Destination Folder** to open it in File Explorer.
- Click any item in **Received Files** on Desktop to highlight it directly in File Explorer.
- Duplicate filenames are **never overwritten** — they are automatically renamed (`photo.jpg` → `photo (1).jpg`).

---

## 7. Troubleshooting

| Issue | Solution |
| :--- | :--- |
| Phone cannot open the QR URL | Check both devices are on the same Wi-Fi, allow **Leuit FileTransfer** in Windows Firewall (**Private networks**), or switch the LAN adapter dropdown on the PC. |
| `Another device is connected` | Click **Disconnect** on the currently connected phone or on the PC Desktop window. |
| `Invalid or expired session token` | Click **Refresh Token** on PC or rescan the QR Code. |
| Browser freezes when selecting 50+ photos | Pick **20–30 files at a time** and use **+ Add More Files** to build your queue. |
| Wi-Fi dropped during transfer | Wait ~12 seconds: the PC automatically clears the partial file and resets status. On the phone, open **Show Failed** → **Retry All Failed**. |
