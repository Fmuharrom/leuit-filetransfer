/**
 * Standalone server mode for quick CLI testing without launching Electron.
 * Run with: npm run server:only
 */
const path = require('path');
const os = require('os');
const QRCode = require('qrcode');
const { LeuitServer } = require('./server');
const { getPrimaryLanIp } = require('./network');

async function main() {
  const saveDir = path.join(os.homedir(), 'Downloads');
  const ip = getPrimaryLanIp();

  const server = new LeuitServer({
    saveDir,
    tokenEnabled: false,
    language: 'en',
    onClientsChange: (clients) => {
      if (clients.length === 0) {
        console.log('[Status] Waiting for connection...');
      } else {
        console.log('[Status] Connected:', clients.map((c) => `${c.name} (${c.ip})`).join(', '));
      }
    },
    onFileReceived: (file) => {
      console.log(`[Received] ${file.savedName} (${(file.size / 1024).toFixed(1)} KB) from ${file.sender}`);
    },
    onError: (err) => {
      console.error('[Error]', err.message || err);
    },
  });

  await server.start();
  const url = server.getUrl(ip);

  console.log('\n========================================');
  console.log('  Leuit FileTransfer (Server Mode)');
  console.log('========================================');
  console.log(`Local URL  : ${url}`);
  console.log(`Save Dir   : ${saveDir}`);
  console.log('Scan the QR code below with Android/iOS:\n');

  try {
    const qrAscii = await QRCode.toString(url, { type: 'terminal', small: true });
    console.log(qrAscii);
  } catch {
    console.log('(Open the URL above in your phone browser)');
  }

  console.log('Press Ctrl+C to stop.\n');

  process.on('SIGINT', async () => {
    console.log('\nShutting down server...');
    await server.stop();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
