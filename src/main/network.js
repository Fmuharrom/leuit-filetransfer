const os = require('os');
const net = require('net');

const VIRTUAL_IFACE_REGEX = /(vmware|virtualbox|vbox|hyper-v|vethernet|wsl|docker|loopback|tailscale|zerotier|hamachi|bluetooth|teredo|isatap)/i;
const WIFI_REGEX = /(wi-fi|wifi|wlan|wireless)/i;
const ETH_REGEX = /(ethernet|eth|lan)/i;

function isPrivateIPv4(ip) {
  if (ip.startsWith('192.168.')) return true;
  if (ip.startsWith('10.')) return true;
  const parts = ip.split('.').map(Number);
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

/**
 * Returns all candidate LAN IPv4 interfaces sorted by likelihood
 * of being the active Wi-Fi/Ethernet adapter reachable from a phone.
 */
function getLanInterfaces() {
  const ifaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      const family = addr.family === 4 || addr.family === 'IPv4';
      if (!family || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // APIPA link-local

      let score = 0;
      if (isPrivateIPv4(addr.address)) score += 50;
      if (addr.address.startsWith('192.168.')) score += 20;
      if (WIFI_REGEX.test(name)) score += 30;
      else if (ETH_REGEX.test(name)) score += 20;
      if (VIRTUAL_IFACE_REGEX.test(name)) score -= 80;

      candidates.push({
        name,
        address: addr.address,
        score,
        isVirtual: VIRTUAL_IFACE_REGEX.test(name),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/**
 * Returns the best available LAN IPv4 address (falls back to 127.0.0.1).
 */
function getPrimaryLanIp() {
  const list = getLanInterfaces();
  return list.length > 0 ? list[0].address : '127.0.0.1';
}

/**
 * Finds a free TCP port starting from preferredPort.
 */
function findFreePort(preferredPort = 5178) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE' || err.code === 'EACCES') {
        // Let OS pick an ephemeral free port
        const fallback = net.createServer();
        fallback.unref();
        fallback.on('error', reject);
        fallback.listen(0, '0.0.0.0', () => {
          const { port } = fallback.address();
          fallback.close(() => resolve(port));
        });
      } else {
        reject(err);
      }
    });
    server.listen(preferredPort, '0.0.0.0', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

module.exports = {
  getLanInterfaces,
  getPrimaryLanIp,
  findFreePort,
};
