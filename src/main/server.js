const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const { findFreePort } = require('./network');
const { DEFAULT_LANG, resolveLang, t } = require('../shared/i18n');

/**
 * Removes illegal Windows filename characters and prevents path traversal.
 */
function sanitizeFilename(rawName) {
  let name = String(rawName || 'file');
  // Decode potential UTF-8 mojibake from multipart headers (latin1 -> utf8)
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD') && decoded !== name) {
      name = decoded;
    }
  } catch {
    // keep original
  }

  name = path.basename(name);
  name = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim();
  name = name.replace(/\.+$/, '').trim();

  if (!name || name === '.' || name === '..') {
    name = `file_${Date.now()}`;
  }

  // Reserve Windows device names
  const parsed = path.parse(name);
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(parsed.name)) {
    name = `_${name}`;
  }

  return name;
}

/**
 * Ensures we never overwrite an existing file by appending " (1)", " (2)", etc.
 */
function getUniqueFilePath(dir, filename) {
  const safeName = sanitizeFilename(filename);
  const parsed = path.parse(safeName);
  let candidate = safeName;
  let fullPath = path.join(dir, candidate);
  let counter = 1;

  while (fs.existsSync(fullPath)) {
    candidate = `${parsed.name} (${counter})${parsed.ext}`;
    fullPath = path.join(dir, candidate);
    counter += 1;
  }

  return { fileName: candidate, fullPath };
}

/**
 * Parses a friendly device label from User-Agent.
 */
function detectDeviceLabel(userAgent = '', ip = '') {
  const ua = userAgent.toLowerCase();
  let label = 'Device';

  if (ua.includes('iphone')) label = 'iPhone';
  else if (ua.includes('ipad')) label = 'iPad';
  else if (ua.includes('android')) {
    const match = userAgent.match(/Android[^;]*;\s*([^)]+)\)/i);
    if (match && match[1]) {
      const model = match[1].replace(/\s*Build\/.*$/i, '').trim();
      label = model.length > 0 && model.length <= 24 ? model : 'Android';
    } else {
      label = 'Android';
    }
  } else if (ua.includes('macintosh')) label = 'Mac';
  else if (ua.includes('windows')) label = 'PC Windows';

  // Detect browser accurately on both iOS (CriOS/FxiOS/EdgiOS/OPiOS) and Android/Desktop
  let browser = '';
  if (ua.includes('edgios/') || ua.includes('edga/') || ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('crios/') || ua.includes('chrome/')) browser = 'Chrome';
  else if (ua.includes('fxios/') || ua.includes('firefox/')) browser = 'Firefox';
  else if (ua.includes('opios/') || ua.includes('opr/') || ua.includes('opera')) browser = 'Opera';
  else if (ua.includes('samsungbrowser/')) browser = 'Samsung Internet';
  else if (ua.includes('duckduckgo')) browser = 'DuckDuckGo';
  else if (ua.includes('brave')) browser = 'Brave';
  else if (ua.includes('safari/')) browser = 'Safari';

  const cleanIp = ip.replace(/^::ffff:/, '');
  return {
    name: browser ? `${label} · ${browser}` : label,
    ip: cleanIp,
  };
}

function generateToken() {
  return crypto.randomBytes(6).toString('base64url');
}

class LeuitServer {
  constructor(options = {}) {
    this.saveDir = options.saveDir || path.join(os.homedir(), 'Downloads');
    this.tokenEnabled = options.tokenEnabled !== undefined ? Boolean(options.tokenEnabled) : true;
    this.language = resolveLang(options.language || DEFAULT_LANG);
    this.token = generateToken();
    this.preferredPort = options.port || 5178;
    this.port = this.preferredPort;
    this.app = null;
    this.httpServer = null;
    this.clients = new Map(); // clientId -> { name, ip, lastSeen }
    this.activeSession = null; // single-device lock: { id, name, ip, lastSeen }
    this.kickedIds = new Set(); // device IDs explicitly disconnected by PC (until manual reload/rescan)
    this.activeUploadAbort = null; // abort callback for the currently running upload
    this.clientTimer = null;
    this.callbacks = {
      onClientsChange: options.onClientsChange || (() => {}),
      onFileReceived: options.onFileReceived || (() => {}),
      onUploadStart: options.onUploadStart || (() => {}),
      onUploadProgress: options.onUploadProgress || (() => {}),
      onUploadDone: options.onUploadDone || (() => {}),
      onError: options.onError || (() => {}),
    };
  }

  setSaveDir(newDir) {
    if (!fs.existsSync(newDir)) {
      fs.mkdirSync(newDir, { recursive: true });
    }
    this.saveDir = newDir;
  }

  setTokenEnabled(enabled) {
    this.tokenEnabled = Boolean(enabled);
    return this.tokenEnabled;
  }

  setLanguage(lang) {
    this.language = resolveLang(lang);
    return this.language;
  }

  _getReqLang(req) {
    const queryLang = req && req.query && req.query.lang;
    const headerLang = req && req.headers && req.headers['x-leuit-lang'];
    return resolveLang(queryLang || headerLang || this.language);
  }

  _tr(req, key, vars) {
    return t(this._getReqLang(req), key, vars);
  }

  refreshToken() {
    this.token = generateToken();
    this._abortInFlight();
    this.activeSession = null;
    this.kickedIds.clear();
    this.clients.clear();
    this._emitClients();
    return this.token;
  }

  _abortInFlight() {
    if (typeof this.activeUploadAbort === 'function') {
      const fn = this.activeUploadAbort;
      this.activeUploadAbort = null;
      fn();
    }
  }

  disconnectActiveDevice() {
    if (this.activeSession) {
      this.kickedIds.add(this.activeSession.id);
    }
    for (const id of this.clients.keys()) {
      this.kickedIds.add(id);
    }
    this._abortInFlight();
    this.activeSession = null;
    this.clients.clear();
    this._emitClients();
    return true;
  }

  getActiveClients() {
    const now = Date.now();
    if (this.activeSession && now - this.activeSession.lastSeen <= 15000) {
      return [{
        id: this.activeSession.id,
        name: this.activeSession.name,
        ip: this.activeSession.ip,
        lastSeen: this.activeSession.lastSeen,
      }];
    }
    return [];
  }

  _emitClients() {
    this.callbacks.onClientsChange(this.getActiveClients());
  }

  _identifyClient(req) {
    const ua = req.headers['user-agent'] || '';
    const rawIp = req.ip || req.socket.remoteAddress || '';
    const info = detectDeviceLabel(ua, rawIp);
    const id = `${info.ip}|${info.name}`;
    return { id, ...info };
  }

  /**
   * Enforces strict single-device connection lock.
   * Returns { allowed: true, client } or { allowed: false, status, code, error }.
   */
  _checkDeviceAccess(req, { isFreshPageLoad = false } = {}) {
    const client = this._identifyClient(req);
    const now = Date.now();

    // Clear stale session automatically
    if (this.activeSession && now - this.activeSession.lastSeen > 15000) {
      this.activeSession = null;
      this.clients.clear();
      this._emitClients();
    }

    // If user explicitly reloaded/rescanned QR on phone, allow re-entry if slot is free
    if (isFreshPageLoad) {
      this.kickedIds.delete(client.id);
    } else if (this.kickedIds.has(client.id)) {
      return {
        allowed: false,
        status: 403,
        code: 'KICKED',
        error: this._tr(req, 'errKickedByPc'),
      };
    }

    if (this.activeSession && this.activeSession.id !== client.id) {
      return {
        allowed: false,
        status: 409,
        code: 'DEVICE_LIMIT',
        error: this._tr(req, 'errSingleDeviceDesc', { device: this.activeSession.name }),
      };
    }

    const wasConnected = Boolean(this.activeSession && this.activeSession.id === client.id);
    this.activeSession = { ...client, lastSeen: now };
    this.clients.clear();
    this.clients.set(client.id, this.activeSession);
    if (!wasConnected) {
      this._emitClients();
    }
    return { allowed: true, client };
  }

  _touchClient(req) {
    const result = this._checkDeviceAccess(req);
    return result.allowed ? result.client : this._identifyClient(req);
  }

  _isAuthorized(req) {
    if (!this.tokenEnabled) return true;
    const queryToken = req.query && req.query.t;
    const headerToken = req.headers['x-leuit-token'];
    const provided = queryToken || headerToken;
    return typeof provided === 'string' && provided === this.token;
  }

  async start() {
    if (!fs.existsSync(this.saveDir)) {
      fs.mkdirSync(this.saveDir, { recursive: true });
    }

    this.port = await findFreePort(this.preferredPort);
    const app = express();
    app.disable('x-powered-by');
    app.use(express.json());

    const mobileDir = path.join(__dirname, '..', 'mobile');

    // Custom Multer streaming storage: writes straight to disk AND reports exact byte progress
    // without touching req.on('data') before busboy attaches (prevents "Unexpected end of form").
    const self = this;
    const storage = {
      _handleFile(req, file, cb) {
        try {
          if (!fs.existsSync(self.saveDir)) {
            fs.mkdirSync(self.saveDir, { recursive: true });
          }
        } catch (err) {
          return cb(err);
        }

        const { fileName, fullPath } = getUniqueFilePath(self.saveDir, file.originalname);
        file._leuitFinalName = fileName;

        const outStream = fs.createWriteStream(fullPath);
        let written = 0;

        file.stream.on('data', (chunk) => {
          written += chunk.length;
          if (typeof req._leuitOnChunk === 'function') {
            req._leuitOnChunk(chunk.length);
          }
        });

        file.stream.on('error', (err) => {
          outStream.destroy();
          cb(err);
        });

        outStream.on('error', cb);
        outStream.on('finish', () => {
          cb(null, {
            destination: self.saveDir,
            filename: fileName,
            path: fullPath,
            size: written,
          });
        });

        file.stream.pipe(outStream);
      },

      _removeFile(req, file, cb) {
        const target = file && file.path;
        if (!target) return cb(null);
        fs.unlink(target, () => cb(null));
      },
    };

    const upload = multer({
      storage,
      limits: {
        fileSize: 20 * 1024 * 1024 * 1024, // 20 GB max per file
        files: 200,
      },
    });

    // Public health check
    app.get('/api/health', (req, res) => {
      res.json({ ok: true, app: 'Leuit FileTransfer' });
    });

    // Auth middleware for mobile UI entry
    app.get('/', (req, res) => {
      const reqLang = this._getReqLang(req);
      if (!this._isAuthorized(req)) {
        res.status(403).type('html').send(`<!DOCTYPE html>
<html lang="${reqLang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${this._tr(req, 'errAccessDenied')} — Leuit FileTransfer</title>
  <style>
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: linear-gradient(145deg, #0B111D, #141C2B); color: #F1F5F9;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; padding: 24px; text-align: center;
    }
    .card {
      max-width: 360px; background: rgba(27,36,54,0.85); border: 1px solid #2A364F;
      border-radius: 20px; padding: 28px 24px;
    }
    h1 { font-size: 20px; margin: 0 0 10px; }
    p { font-size: 14px; color: #94A3B8; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${this._tr(req, 'errTokenRequiredTitle')}</h1>
    <p>${this._tr(req, 'errTokenRequiredDesc')}</p>
  </div>
</body>
</html>`);
        return;
      }

      const access = this._checkDeviceAccess(req, { isFreshPageLoad: true });
      if (!access.allowed) {
        res.status(access.status).type('html').send(`<!DOCTYPE html>
<html lang="${reqLang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${this._tr(req, 'errSingleDeviceTitle')} — Leuit FileTransfer</title>
  <style>
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: linear-gradient(145deg, #0B111D, #141C2B); color: #F1F5F9;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; padding: 24px; text-align: center;
    }
    .card {
      max-width: 360px; background: rgba(27,36,54,0.88); border: 1px solid #2A364F;
      border-radius: 20px; padding: 28px 24px;
    }
    h1 { font-size: 20px; margin: 0 0 10px; color: #00E5FF; }
    p { font-size: 14px; color: #94A3B8; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${access.code === 'KICKED' ? this._tr(req, 'mobileDisconnectedByPc') : this._tr(req, 'errSingleDeviceTitle')}</h1>
    <p>${access.error}</p>
  </div>
</body>
</html>`);
        return;
      }

      res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(mobileDir, 'index.html'));
    });

    // Static assets for mobile UI (CSS/JS/SVG) and shared i18n dictionary
    const noCacheStatic = {
      etag: false,
      lastModified: false,
      setHeaders: (res) => {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      },
    };
    app.use('/assets', express.static(path.join(__dirname, '..', '..', 'assets'), noCacheStatic));
    app.use('/shared', express.static(path.join(__dirname, '..', 'shared'), noCacheStatic));
    app.use(express.static(mobileDir, { ...noCacheStatic, index: false }));

    // Session info & heartbeat endpoint
    app.get('/api/session', (req, res) => {
      if (!this._isAuthorized(req)) {
        return res.status(403).json({ ok: false, code: 'TOKEN_INVALID', error: this._tr(req, 'errTokenInvalid') });
      }
      const access = this._checkDeviceAccess(req);
      if (!access.allowed) {
        return res.status(access.status).json({ ok: false, code: access.code, error: access.error });
      }
      res.json({
        ok: true,
        hostName: os.hostname(),
        deviceName: access.client.name,
        tokenRequired: this.tokenEnabled,
        saveFolderName: path.basename(this.saveDir) || this.saveDir,
      });
    });

    // Mobile-initiated disconnect endpoint
    app.post('/api/disconnect', (req, res) => {
      if (!this._isAuthorized(req)) {
        return res.status(403).json({ ok: false, code: 'TOKEN_INVALID', error: this._tr(req, 'errTokenInvalid') });
      }
      const client = this._identifyClient(req);
      if (this.activeSession && this.activeSession.id === client.id) {
        this._abortInFlight();
        this.activeSession = null;
        this.clients.clear();
        this._emitClients();
      }
      res.json({ ok: true });
    });

    // Raw binary streaming upload endpoint (NO multipart/form-data -> eliminates "Unexpected end of form"
    // and streams straight to disk with zero RAM buffering & zero boundary overhead).
    app.post('/api/upload-raw', (req, res) => {
      if (!this._isAuthorized(req)) {
        return res.status(403).json({ ok: false, code: 'TOKEN_INVALID', error: this._tr(req, 'errTokenInvalid') });
      }
      const access = this._checkDeviceAccess(req);
      if (!access.allowed) {
        return res.status(access.status).json({ ok: false, code: access.code, error: access.error });
      }

      const client = access.client;
      const uploadId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

      let rawFileName = 'file';
      if (req.headers['x-leuit-file-name']) {
        try {
          rawFileName = decodeURIComponent(String(req.headers['x-leuit-file-name']));
        } catch {
          rawFileName = String(req.headers['x-leuit-file-name']);
        }
      }
      const headerFileSize = Number(req.headers['x-leuit-file-size']) || 0;
      const contentLength = Number(req.headers['content-length']) || 0;
      const totalBytes = headerFileSize > 0 ? headerFileSize : contentLength;
      const batchIndex = Number(req.headers['x-leuit-batch-index']) || 1;
      const batchTotal = Number(req.headers['x-leuit-batch-total']) || 1;
      const batchNumber = Number(req.headers['x-leuit-batch-number']) || 1;
      const totalBatches = Number(req.headers['x-leuit-batch-total-batches']) || 1;
      const overallTotal = Number(req.headers['x-leuit-overall-total']) || batchTotal;
      const mimeType = String(req.headers['x-leuit-mime-type'] || req.headers['content-type'] || 'application/octet-stream');

      try {
        if (!fs.existsSync(this.saveDir)) {
          fs.mkdirSync(this.saveDir, { recursive: true });
        }
      } catch (err) {
        this.callbacks.onError(err);
        return res.status(500).json({ ok: false, error: err.message || this._tr(req, 'errCreateDirFailed') });
      }

      const safeOriginal = sanitizeFilename(rawFileName);
      const { fileName, fullPath } = getUniqueFilePath(this.saveDir, safeOriginal);
      const outStream = fs.createWriteStream(fullPath);

      const startedAt = Date.now();
      let lastDataAt = startedAt;
      let receivedBytes = 0;
      let lastEmit = 0;
      let settled = false;
      let stallTimer = null;

      const clearStallTimer = () => {
        if (stallTimer) {
          clearInterval(stallTimer);
          stallTimer = null;
        }
      };

      const emitProgress = (force = false) => {
        if (settled && !force) return;
        const now = Date.now();
        if (!force && now - lastEmit < 80) return;
        lastEmit = now;

        const clamped = totalBytes > 0 ? Math.min(totalBytes, receivedBytes) : receivedBytes;
        const percent = force ? 100 : (totalBytes > 0 ? Math.min(99, Math.round((clamped / totalBytes) * 100)) : 0);
        const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
        const speed = clamped / elapsedSec;

        this.callbacks.onUploadProgress({
          id: uploadId,
          device: client.name,
          fileName,
          receivedBytes: clamped,
          totalBytes: totalBytes || receivedBytes,
          percent,
          speed,
          batchIndex,
          batchTotal,
          batchNumber,
          totalBatches,
          overallTotal,
        });
      };

      const failAndCleanup = (err, status = 400) => {
        if (settled) return;
        settled = true;
        clearStallTimer();
        if (this.activeUploadAbort === abortCurrent) {
          this.activeUploadAbort = null;
        }
        outStream.destroy();
        if (!req.destroyed) req.destroy();
        fs.unlink(fullPath, () => {});
        this.callbacks.onUploadDone({ id: uploadId, ok: false, device: client.name });
        if (err) this.callbacks.onError(err);
        if (!res.headersSent) {
          res.status(status).json({ ok: false, error: (err && err.message) || this._tr(req, 'errReceiveFailed') });
        }
      };

      const abortCurrent = () => failAndCleanup(new Error(this._tr(req, 'errKickedByPc')), 403);
      this.activeUploadAbort = abortCurrent;

      // Inactivity watchdog: detects abrupt Wi-Fi drop on phone (no TCP FIN/RST sent)
      // and clears the partial file + resets desktop "Receiving from..." status automatically.
      const STALL_TIMEOUT_MS = 12000;
      stallTimer = setInterval(() => {
        if (settled) {
          clearStallTimer();
          return;
        }
        if (Date.now() - lastDataAt > STALL_TIMEOUT_MS) {
          failAndCleanup(new Error(this._tr(req, 'errTimeout')), 408);
        }
      }, 3000);
      if (stallTimer.unref) stallTimer.unref();

      this.callbacks.onUploadStart({
        id: uploadId,
        device: client.name,
        fileName,
        totalBytes,
        batchIndex,
        batchTotal,
        batchNumber,
        totalBatches,
        overallTotal,
      });

      req.on('data', (chunk) => {
        lastDataAt = Date.now();
        receivedBytes += chunk.length;
        emitProgress(false);
      });

      req.on('aborted', () => failAndCleanup(new Error(this._tr(req, 'errUploadAborted')), 499));
      req.on('close', () => {
        if (!settled && !req.complete) {
          failAndCleanup(new Error(this._tr(req, 'errConnectionLost')), 499);
        }
      });
      req.on('error', (err) => failAndCleanup(err, 400));
      outStream.on('error', (err) => failAndCleanup(err, 500));

      outStream.on('finish', () => {
        if (settled) return;
        settled = true;
        clearStallTimer();
        if (this.activeUploadAbort === abortCurrent) {
          this.activeUploadAbort = null;
        }

        const record = {
          id: uploadId,
          originalName: safeOriginal,
          savedName: fileName,
          path: fullPath,
          size: receivedBytes,
          mimeType,
          sender: client.name,
          receivedAt: new Date().toISOString(),
          renamed: safeOriginal !== fileName,
        };

        this.callbacks.onFileReceived(record);
        emitProgress(true);
        this.callbacks.onUploadDone({
          id: uploadId,
          ok: true,
          device: client.name,
          fileName,
          batchIndex,
          batchTotal,
          batchNumber,
          totalBatches,
          overallTotal,
        });

        if (!res.headersSent) {
          res.json({
            ok: true,
            count: 1,
            files: [{ savedName: fileName, size: receivedBytes, renamed: record.renamed }],
          });
        }
      });

      req.pipe(outStream);
    });

    // Multipart upload endpoint (fallback for standard form uploads)
    app.post('/api/upload', (req, res) => {
      if (!this._isAuthorized(req)) {
        return res.status(403).json({ ok: false, code: 'TOKEN_INVALID', error: this._tr(req, 'errTokenInvalid') });
      }

      const client = this._touchClient(req);
      const uploadId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

      // Read optional metadata headers sent by mobile XHR for instant desktop progress display
      let headerFileName = '';
      if (req.headers['x-leuit-file-name']) {
        try {
          headerFileName = decodeURIComponent(String(req.headers['x-leuit-file-name']));
        } catch {
          headerFileName = String(req.headers['x-leuit-file-name']);
        }
      }
      const headerFileSize = Number(req.headers['x-leuit-file-size']) || 0;
      const contentLength = Number(req.headers['content-length']) || 0;
      const totalBytes = headerFileSize > 0 ? headerFileSize : contentLength;
      const batchIndex = Number(req.headers['x-leuit-batch-index']) || 1;
      const batchTotal = Number(req.headers['x-leuit-batch-total']) || 1;

      const startedAt = Date.now();
      let receivedBytes = 0;
      let lastEmit = 0;
      let finished = false;

      const emitProgress = (force = false) => {
        if (finished && !force) return;
        const now = Date.now();
        if (!force && now - lastEmit < 80) return;
        lastEmit = now;

        const clamped = totalBytes > 0 ? Math.min(totalBytes, receivedBytes) : receivedBytes;
        const percent = totalBytes > 0 ? Math.min(99, Math.round((clamped / totalBytes) * 100)) : 0;
        const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
        const speed = clamped / elapsedSec;

        this.callbacks.onUploadProgress({
          id: uploadId,
          device: client.name,
          fileName: headerFileName || '...',
          receivedBytes: clamped,
          totalBytes,
          percent: force ? 100 : percent,
          speed,
          batchIndex,
          batchTotal,
        });
      };

      this.callbacks.onUploadStart({
        id: uploadId,
        device: client.name,
        fileName: headerFileName || '...',
        totalBytes,
        batchIndex,
        batchTotal,
      });

      // Hook called from custom Multer storage._handleFile as decoded file bytes stream to disk
      req._leuitOnChunk = (byteCount) => {
        receivedBytes += byteCount;
        emitProgress(false);
      };

      req.on('aborted', () => {
        if (!finished) {
          finished = true;
          this.callbacks.onUploadDone({ id: uploadId, ok: false, device: client.name });
        }
      });

      upload.array('files')(req, res, (err) => {
        finished = true;
        if (err) {
          this.callbacks.onUploadDone({ id: uploadId, ok: false, device: client.name });
          this.callbacks.onError(err);
          const msg = err.code === 'LIMIT_FILE_SIZE'
            ? this._tr(req, 'errFileTooLarge')
            : (err.message || this._tr(req, 'errReceiveFailed'));
          return res.status(400).json({ ok: false, error: msg });
        }

        const files = req.files || [];
        if (files.length === 0) {
          this.callbacks.onUploadDone({ id: uploadId, ok: false, device: client.name });
          return res.status(400).json({ ok: false, error: this._tr(req, 'errNoFiles') });
        }

        const results = files.map((file) => {
          const finalName = file._leuitFinalName || file.filename;
          const record = {
            id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
            originalName: sanitizeFilename(file.originalname),
            savedName: finalName,
            path: file.path,
            size: file.size,
            mimeType: file.mimetype || 'application/octet-stream',
            sender: client.name,
            receivedAt: new Date().toISOString(),
            renamed: sanitizeFilename(file.originalname) !== finalName,
          };
          this.callbacks.onFileReceived(record);
          return record;
        });

        this.callbacks.onUploadProgress({
          id: uploadId,
          device: client.name,
          fileName: results[0].savedName,
          receivedBytes: results[0].size || totalBytes,
          totalBytes: results[0].size || totalBytes,
          percent: 100,
          speed: (results[0].size || totalBytes) / Math.max(0.1, (Date.now() - startedAt) / 1000),
          batchIndex,
          batchTotal,
        });
        this.callbacks.onUploadDone({
          id: uploadId,
          ok: true,
          device: client.name,
          fileName: results[0].savedName,
          batchIndex,
          batchTotal,
        });

        res.json({
          ok: true,
          count: results.length,
          files: results.map((r) => ({
            savedName: r.savedName,
            size: r.size,
            renamed: r.renamed,
          })),
        });
      });
    });

    // Prune stale session periodically
    this.clientTimer = setInterval(() => {
      const now = Date.now();
      if (this.activeSession && now - this.activeSession.lastSeen > 15000) {
        this.activeSession = null;
        this.clients.clear();
        this._emitClients();
      }
    }, 4000);
    if (this.clientTimer.unref) this.clientTimer.unref();

    this.app = app;
    await new Promise((resolve, reject) => {
      this.httpServer = app.listen(this.port, '0.0.0.0', resolve);
      this.httpServer.on('error', reject);
    });

    // Allow long-running large video uploads over Wi-Fi without premature timeout or hang
    this.httpServer.timeout = 0;
    this.httpServer.requestTimeout = 0;
    this.httpServer.headersTimeout = 300000;
    this.httpServer.keepAliveTimeout = 120000;

    return this.port;
  }

  getUrl(ip) {
    const base = `http://${ip}:${this.port}`;
    return this.tokenEnabled ? `${base}/?t=${encodeURIComponent(this.token)}` : `${base}/`;
  }

  async stop() {
    if (this.clientTimer) {
      clearInterval(this.clientTimer);
      this.clientTimer = null;
    }
    if (this.httpServer) {
      if (typeof this.httpServer.closeAllConnections === 'function') {
        this.httpServer.closeAllConnections();
      }
      await new Promise((resolve) => this.httpServer.close(() => resolve()));
      this.httpServer = null;
    }
  }
}

module.exports = {
  LeuitServer,
  sanitizeFilename,
  getUniqueFilePath,
};
