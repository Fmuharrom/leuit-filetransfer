(() => {
  const i18n = window.LeuitI18n;
  const LANG_STORAGE_KEY = 'leuit_lang';
  const BATCH_STORAGE_KEY = 'leuit_batch_size';
  const MAX_VISIBLE_LOG = 30;
  const MAX_VISIBLE_CHIPS = 6;
  const MAX_AUTO_RETRIES = 2;

  // Silent 1s 8kHz 8-bit mono PCM WAV Blob (same proven lock-screen anchor as Leuit AudioCast)
  // Generates zero audible sound (sample=128) while registering an active audio session so
  // iOS Safari & Android Chrome keep JS and file transfers alive even when the screen is locked.
  let silentWavUrl = null;
  let keepAliveAudio = null;

  function getSilentWavBlobUrl() {
    if (silentWavUrl) return silentWavUrl;
    const sampleRate = 8000;
    const numSamples = sampleRate;
    const buf = new ArrayBuffer(44 + numSamples);
    const dv = new DataView(buf);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) dv.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    dv.setUint32(4, 36 + numSamples, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true);
    dv.setUint32(24, sampleRate, true);
    dv.setUint32(28, sampleRate, true);
    dv.setUint16(32, 1, true);
    dv.setUint16(34, 8, true);
    writeStr(36, 'data');
    dv.setUint32(40, numSamples, true);
    new Uint8Array(buf, 44).fill(128);
    silentWavUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    return silentWavUrl;
  }

  const pickerCard = document.getElementById('picker-card');
  const inputGallery = document.getElementById('input-gallery');
  const inputFiles = document.getElementById('input-files');
  const btnGallery = document.getElementById('btn-gallery');
  const btnFiles = document.getElementById('btn-files');
  const btnGalleryTitle = document.getElementById('btn-gallery-title');
  const btnGalleryDesc = document.getElementById('btn-gallery-desc');
  const btnFilesTitle = document.getElementById('btn-files-title');
  const btnFilesDesc = document.getElementById('btn-files-desc');
  const btnClearList = document.getElementById('btn-clear-list');
  const langSelect = document.getElementById('lang-select');
  const connSubtitle = document.getElementById('conn-subtitle');
  const connBadge = document.getElementById('conn-badge');
  const connLabel = document.getElementById('conn-label');
  const btnDisconnect = document.getElementById('btn-disconnect');
  const btnDisconnectText = document.getElementById('btn-disconnect-text');
  const btnReconnect = document.getElementById('btn-reconnect');
  const btnReconnectText = document.getElementById('btn-reconnect-text');
  const mobileHeading = document.getElementById('mobile-heading');
  const saveTarget = document.getElementById('save-target');

  // Ready to Send Panel elements
  const readyPanel = document.getElementById('ready-panel');
  const readyTitle = document.getElementById('ready-title');
  const readyBatchBadge = document.getElementById('ready-batch-badge');
  const readySummary = document.getElementById('ready-summary');
  const batchChips = document.getElementById('batch-chips');
  const batchSizeLabel = document.getElementById('batch-size-label');
  const batchSizeSelect = document.getElementById('batch-size-select');
  const autoNextToggle = document.getElementById('auto-next-toggle');
  const autoNextLabel = document.getElementById('auto-next-label');
  const btnStartSend = document.getElementById('btn-start-send');
  const btnStartText = document.getElementById('btn-start-text');
  const btnAddMore = document.getElementById('btn-add-more');
  const btnClearQueue = document.getElementById('btn-clear-queue');

  // Progress Card elements
  const totalCard = document.getElementById('total-progress-card');
  const totalStatus = document.getElementById('total-status');
  const totalBatchInfo = document.getElementById('total-batch-info');
  const totalPercent = document.getElementById('total-percent');
  const totalFilename = document.getElementById('total-filename');
  const totalBar = document.getElementById('total-bar');
  const totalBytesEl = document.getElementById('total-bytes');
  const totalSpeedEl = document.getElementById('total-speed');

  const queueSection = document.getElementById('queue-section');
  const queueTitle = document.getElementById('queue-title');
  const queueSummary = document.getElementById('queue-summary');
  const queueList = document.getElementById('queue-list');
  const btnShowFailed = document.getElementById('btn-show-failed');
  const mobileFooter = document.getElementById('mobile-footer');
  const toast = document.getElementById('toast');

  // Failed Files Modal elements
  const failedModal = document.getElementById('failed-modal');
  const failedModalTitle = document.getElementById('failed-modal-title');
  const failedList = document.getElementById('failed-list');
  const btnRetryFailed = document.getElementById('btn-retry-failed');
  const btnCloseFailed = document.getElementById('btn-close-failed');
  const btnCloseFailedX = document.getElementById('btn-close-failed-x');

  // Extract token from URL query string (?t=...)
  const params = new URLSearchParams(window.location.search);
  const token = params.get('t') || '';

  let currentLang = i18n.DEFAULT_LANG;
  try {
    currentLang = i18n.resolveLang(localStorage.getItem(LANG_STORAGE_KEY));
  } catch {
    currentLang = i18n.DEFAULT_LANG;
  }

  let batchSize = 50;
  try {
    const savedBatch = Number(localStorage.getItem(BATCH_STORAGE_KEY));
    if ([25, 50, 100].includes(savedBatch)) batchSize = savedBatch;
  } catch {}
  batchSizeSelect.value = String(batchSize);

  let lastSession = null;
  let lastConnState = 'connecting';
  let isDisconnectedLocked = false;
  let heartbeatTimer = null;
  let toastTimer = null;

  // High-scale pending queue state (NO auto-upload, cached total bytes)
  let pendingQueue = [];
  let pendingKeys = new Set();
  let pendingTotalBytes = 0;
  let completedBatches = 0;
  let sessionOverallTotal = 0;
  let totalSentCount = 0;
  let totalFailCount = 0;
  let failedFiles = []; // { file, name, size, reason }
  let isUploading = false;
  let cancelRequested = false;
  let activeXhr = null;
  let wakeLock = null;

  function tr(key, vars) {
    return i18n.t(currentLang, key, vars);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function waitForVisibleAndOnline() {
    return new Promise((resolve) => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        resolve();
        return;
      }
      const check = () => {
        if (document.visibilityState === 'visible' && navigator.onLine !== false) {
          document.removeEventListener('visibilitychange', check);
          window.removeEventListener('online', check);
          window.removeEventListener('pageshow', check);
          resolve();
        }
      };
      document.addEventListener('visibilitychange', check);
      window.addEventListener('online', check);
      window.addEventListener('pageshow', check);
    });
  }

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const val = bytes / Math.pow(1024, idx);
    return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
  }

  function fileKey(file) {
    return `${file.name}|${file.size}|${file.lastModified || 0}`;
  }

  function updateQueueSummary() {
    if (totalSentCount === 0 && totalFailCount === 0) {
      queueSummary.textContent = '';
    } else {
      queueSummary.textContent = tr('logSummary', { ok: totalSentCount, fail: totalFailCount });
    }

    if (failedFiles.length > 0) {
      btnShowFailed.classList.remove('hidden');
      btnShowFailed.textContent = tr('btnShowFailed', { count: failedFiles.length });
    } else {
      btnShowFailed.classList.add('hidden');
    }
  }

  function renderFailedModal() {
    failedModalTitle.textContent = tr('failedModalTitle');
    btnRetryFailed.textContent = tr('btnRetryFailed');
    btnCloseFailed.textContent = tr('btnClose');
    failedList.innerHTML = '';

    if (failedFiles.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'failed-empty';
      empty.textContent = tr('failedModalEmpty');
      failedList.appendChild(empty);
      btnRetryFailed.disabled = true;
      return;
    }

    btnRetryFailed.disabled = isUploading;
    for (const entry of failedFiles) {
      const item = document.createElement('div');
      item.className = 'failed-item';

      const name = document.createElement('div');
      name.className = 'failed-name';
      name.textContent = `${entry.name} (${formatBytes(entry.size)})`;

      const reason = document.createElement('div');
      reason.className = 'failed-reason';
      reason.textContent = entry.reason;

      item.appendChild(name);
      item.appendChild(reason);
      failedList.appendChild(item);
    }
  }

  function openFailedModal() {
    renderFailedModal();
    failedModal.classList.remove('hidden');
  }

  function closeFailedModal() {
    failedModal.classList.add('hidden');
  }

  // Keep DOM tiny (max 30 rows) so even 2,000+ file queues stay smooth at 60fps
  function pruneLogDom() {
    while (queueList.children.length > MAX_VISIBLE_LOG) {
      queueList.removeChild(queueList.lastElementChild);
    }
  }

  // Lock-screen background session anchors (same proven architecture as Leuit AudioCast):
  // 1. Unmuted silent WAV <audio> loop -> grants iOS Safari background execution privilege
  // 2. MediaSession API -> keeps session registered in Lock-Screen / Control Center
  // 3. Screen Wake Lock API -> prevents auto-lock when unlocked
  function startKeepAliveAudioSync() {
    try {
      if (!keepAliveAudio) {
        keepAliveAudio = document.createElement('audio');
        keepAliveAudio.setAttribute('playsinline', '');
        keepAliveAudio.setAttribute('webkit-playsinline', '');
        keepAliveAudio.loop = true;
        keepAliveAudio.preload = 'auto';
        keepAliveAudio.src = getSilentWavBlobUrl();
        keepAliveAudio.volume = 0.01;
        keepAliveAudio.style.display = 'none';
        document.body.appendChild(keepAliveAudio);
      }
      const p = keepAliveAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // ignore if blocked
    }

    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'Leuit FileTransfer — Sending Files',
          artist: lastSession && lastSession.hostName ? `PC: ${lastSession.hostName}` : 'Windows 11',
          album: 'Local Wi-Fi Transfer',
        });
        navigator.mediaSession.playbackState = 'playing';
        navigator.mediaSession.setActionHandler('pause', () => {
          if (isUploading) handleClearOrCancel();
        });
        navigator.mediaSession.setActionHandler('stop', () => {
          if (isUploading) handleClearOrCancel();
        });
      } catch {
        // ignore if unsupported
      }
    }
  }

  function stopKeepAliveAudio() {
    if (keepAliveAudio) {
      try {
        keepAliveAudio.pause();
      } catch {}
    }
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'paused';
      } catch {}
    }
  }

  async function acquireWakeLock() {
    startKeepAliveAudioSync();
    if (!('wakeLock' in navigator) || !navigator.wakeLock) return;
    try {
      if (wakeLock) return;
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    } catch {
      wakeLock = null;
    }
  }

  async function releaseWakeLock() {
    stopKeepAliveAudio();
    if (!wakeLock) return;
    try {
      await wakeLock.release();
    } catch {
      // ignore
    } finally {
      wakeLock = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isUploading) {
      acquireWakeLock();
    }
  });

  function populateLangSelect() {
    langSelect.innerHTML = '';
    for (const lang of i18n.LANGUAGES) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = lang.label;
      opt.title = lang.name;
      if (lang.code === currentLang) opt.selected = true;
      langSelect.appendChild(opt);
    }
  }

  function setDisconnectedLocked(locked) {
    isDisconnectedLocked = locked;
    btnGallery.disabled = locked;
    btnFiles.disabled = locked;
    btnStartSend.disabled = locked || isUploading || pendingQueue.length === 0;
    if (locked && heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function renderConnState() {
    if (lastConnState === 'ok' && lastSession) {
      connBadge.classList.remove('offline');
      connLabel.textContent = tr('mobileConnectedBadge');
      btnDisconnect.classList.remove('hidden');
      btnReconnect.classList.add('hidden');
      connSubtitle.textContent = tr('mobileConnectedPc', { host: lastSession.hostName });
      saveTarget.textContent = lastSession.saveFolderName
        ? tr('mobileSubTarget', { folder: lastSession.saveFolderName })
        : tr('mobileSubDefault');
    } else if (lastConnState === 'kicked') {
      connBadge.classList.add('offline');
      connLabel.textContent = tr('mobileDisconnected');
      btnDisconnect.classList.add('hidden');
      btnReconnect.classList.remove('hidden');
      connSubtitle.textContent = tr('mobileDisconnectedByPc');
      saveTarget.textContent = tr('mobileRescanHint');
    } else if (lastConnState === 'self_disconnected') {
      connBadge.classList.add('offline');
      connLabel.textContent = tr('mobileDisconnected');
      btnDisconnect.classList.add('hidden');
      btnReconnect.classList.remove('hidden');
      connSubtitle.textContent = tr('mobileDisconnectedSelf');
      saveTarget.textContent = tr('mobileRescanHint');
    } else if (lastConnState === 'busy') {
      connBadge.classList.add('offline');
      connLabel.textContent = tr('mobileOffline');
      btnDisconnect.classList.add('hidden');
      btnReconnect.classList.remove('hidden');
      connSubtitle.textContent = tr('mobileDeviceBusy');
      saveTarget.textContent = tr('mobileRescanHint');
    } else if (lastConnState === 'forbidden') {
      connBadge.classList.add('offline');
      connLabel.textContent = tr('mobileOffline');
      btnDisconnect.classList.add('hidden');
      btnReconnect.classList.remove('hidden');
      connSubtitle.textContent = tr('mobileTokenInvalid');
      saveTarget.textContent = tr('mobileSubDefault');
    } else if (lastConnState === 'error') {
      connBadge.classList.add('offline');
      connLabel.textContent = tr('mobileOffline');
      btnDisconnect.classList.add('hidden');
      btnReconnect.classList.remove('hidden');
      connSubtitle.textContent = tr('mobileCannotConnect');
      saveTarget.textContent = tr('mobileSubDefault');
    } else if (lastConnState === 'offline') {
      connBadge.classList.add('offline');
      connLabel.textContent = tr('mobileDisconnected');
      btnDisconnect.classList.add('hidden');
      btnReconnect.classList.remove('hidden');
      connSubtitle.textContent = tr('mobileWifiHint');
    } else {
      btnDisconnect.classList.add('hidden');
      btnReconnect.classList.add('hidden');
      connSubtitle.textContent = tr('mobileConnecting');
      saveTarget.textContent = tr('mobileSubDefault');
    }
  }

  function renderReadyPanel() {
    const remaining = pendingQueue.length;
    if (remaining === 0 && !isUploading) {
      readyPanel.classList.add('hidden');
      completedBatches = 0;
      sessionOverallTotal = 0;
      return;
    }

    readyPanel.classList.remove('hidden');
    readyTitle.textContent = tr('readyTitle');
    btnAddMore.textContent = tr('btnAddMore');
    batchSizeLabel.textContent = tr('batchSizeLabel');
    autoNextLabel.textContent = tr('autoNextBatch');

    readySummary.textContent = tr('filesSelected', {
      count: remaining,
      size: formatBytes(pendingTotalBytes),
    });

    const nextCount = Math.min(batchSize, remaining);
    const totalRemainingBatches = Math.ceil(remaining / batchSize);
    const overallBatches = completedBatches + totalRemainingBatches;

    if (overallBatches > 1 && remaining > 0) {
      const startNum = completedBatches * batchSize + 1;
      const endNum = startNum + nextCount - 1;
      readyBatchBadge.classList.remove('hidden');
      readyBatchBadge.textContent = tr('batchSummary', {
        current: completedBatches + 1,
        totalBatches: overallBatches,
        range: `${startNum}–${endNum}`,
      });

      batchChips.classList.remove('hidden');
      batchChips.innerHTML = '';
      const chipsToShow = Math.min(totalRemainingBatches, MAX_VISIBLE_CHIPS);
      for (let b = 0; b < chipsToShow; b++) {
        const chipStart = completedBatches * batchSize + b * batchSize + 1;
        const chipEnd = Math.min(
          completedBatches * batchSize + remaining,
          chipStart + batchSize - 1
        );
        const chip = document.createElement('span');
        chip.className = b === 0 ? 'batch-chip active' : 'batch-chip';
        chip.textContent = `Batch ${completedBatches + b + 1}: ${chipStart}–${chipEnd}`;
        batchChips.appendChild(chip);
      }
      if (totalRemainingBatches > MAX_VISIBLE_CHIPS) {
        const more = document.createElement('span');
        more.className = 'batch-chip';
        more.textContent = `+${totalRemainingBatches - MAX_VISIBLE_CHIPS} more`;
        batchChips.appendChild(more);
      }
    } else {
      readyBatchBadge.classList.add('hidden');
      batchChips.classList.add('hidden');
      batchChips.innerHTML = '';
    }

    if (completedBatches > 0 && remaining > 0) {
      btnStartText.textContent = tr('btnSendNext', { count: nextCount });
    } else if (remaining > batchSize) {
      btnStartText.textContent = tr('btnStartBatch', {
        batch: 1,
        start: 1,
        end: batchSize,
      });
    } else {
      btnStartText.textContent = tr('btnStartSending');
    }

    btnStartSend.disabled = isUploading || isDisconnectedLocked || remaining === 0;
    btnAddMore.disabled = isUploading;
    batchSizeSelect.disabled = isUploading;
    btnClearQueue.textContent = isUploading ? tr('btnCancelUpload') : tr('btnClearQueue');
    btnClearQueue.disabled = false;
  }

  function applyTranslations() {
    document.documentElement.lang = currentLang;
    langSelect.title = tr('langTitle');
    langSelect.value = currentLang;
    mobileHeading.textContent = tr('mobileHeading');
    btnDisconnectText.textContent = tr('btnDisconnect');
    btnReconnectText.textContent = tr('btnReconnect');
    btnGalleryTitle.textContent = tr('btnGalleryTitle');
    btnGalleryDesc.textContent = tr('btnGalleryDesc');
    btnFilesTitle.textContent = tr('btnFilesTitle');
    btnFilesDesc.textContent = tr('btnFilesDesc');
    queueTitle.textContent = tr('queueTitle');
    btnClearList.textContent = tr('clearHistory');
    mobileFooter.textContent = tr('mobileFooter');
    if (totalCard.classList.contains('idle')) {
      totalStatus.textContent = tr('progressIdle');
    }
    updateQueueSummary();
    renderConnState();
    renderReadyPanel();
    if (!failedModal.classList.contains('hidden')) {
      renderFailedModal();
    }
  }

  function authHeaders() {
    const headers = { 'x-leuit-lang': currentLang };
    if (token) headers['x-leuit-token'] = token;
    return headers;
  }

  async function pingSession() {
    if (isDisconnectedLocked) return;
    try {
      const res = await fetch('/api/session', { headers: authHeaders(), cache: 'no-store' });
      if (!res.ok) {
        let code = '';
        try {
          const data = await res.json();
          code = data.code || '';
        } catch {}
        if (code === 'KICKED') {
          lastConnState = 'kicked';
          if (isUploading) handleClearOrCancel();
          setDisconnectedLocked(true);
        } else if (code === 'DEVICE_LIMIT' || res.status === 409) {
          lastConnState = 'busy';
          setDisconnectedLocked(true);
        } else {
          lastConnState = res.status === 403 ? 'forbidden' : 'error';
        }
        renderConnState();
        return;
      }
      lastSession = await res.json();
      lastConnState = 'ok';
      renderConnState();
    } catch {
      lastConnState = 'offline';
      renderConnState();
    }
  }

  async function disconnectFromPhone() {
    if (isUploading) {
      cancelRequested = true;
      if (activeXhr) activeXhr.abort();
    }
    await releaseWakeLock();
    try {
      await fetch('/api/disconnect', {
        method: 'POST',
        headers: authHeaders(),
        cache: 'no-store',
      });
    } catch {
      // ignore network errors on disconnect
    }
    lastConnState = 'self_disconnected';
    setDisconnectedLocked(true);
    renderConnState();
    showToast(tr('mobileDisconnectedSelf'));
  }

  function enqueueFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    let added = 0;
    let skipped = 0;
    for (const file of incoming) {
      const key = fileKey(file);
      if (pendingKeys.has(key)) {
        skipped += 1;
        continue;
      }
      pendingKeys.add(key);
      pendingQueue.push(file);
      pendingTotalBytes += file.size || 0;
      added += 1;
    }

    inputGallery.value = '';
    inputFiles.value = '';

    renderReadyPanel();

    if (added > 0 && skipped > 0) {
      showToast(`${tr('toastAddedQueue', { count: added })} (${tr('toastDuplicatesSkipped', { count: skipped })})`);
    } else if (added > 0) {
      showToast(tr('toastAddedQueue', { count: added }));
    } else if (skipped > 0) {
      showToast(tr('toastDuplicatesSkipped', { count: skipped }));
    }
  }

  function createQueueItem(file) {
    const el = document.createElement('div');
    el.className = 'q-item';

    const row = document.createElement('div');
    row.className = 'q-row';

    const name = document.createElement('div');
    name.className = 'q-name';
    name.textContent = file.name;

    const status = document.createElement('div');
    status.className = 'q-status';
    status.textContent = tr('queueWaiting');

    row.appendChild(name);
    row.appendChild(status);

    const track = document.createElement('div');
    track.className = 'q-track';

    const fill = document.createElement('div');
    fill.className = 'q-fill';
    track.appendChild(fill);

    const sub = document.createElement('div');
    sub.className = 'q-sub';
    sub.textContent = formatBytes(file.size);

    el.appendChild(row);
    el.appendChild(track);
    el.appendChild(sub);

    return { el, status, fill, sub };
  }

  function uploadSingleAttempt(file, ui, meta, onProgress) {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      activeXhr = xhr;
      let lastPaint = 0;

      // Stream raw file bytes directly to /api/upload-raw (eliminates multipart "Unexpected end of form")
      xhr.open('POST', '/api/upload-raw', true);
      if (token) {
        xhr.setRequestHeader('x-leuit-token', token);
      }
      xhr.setRequestHeader('x-leuit-lang', currentLang);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('x-leuit-file-name', encodeURIComponent(file.name));
      xhr.setRequestHeader('x-leuit-file-size', String(file.size || 0));
      xhr.setRequestHeader('x-leuit-mime-type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('x-leuit-batch-index', String(meta.batchIndex));
      xhr.setRequestHeader('x-leuit-batch-total', String(meta.batchTotal));
      xhr.setRequestHeader('x-leuit-batch-number', String(meta.batchNumber));
      xhr.setRequestHeader('x-leuit-batch-total-batches', String(meta.totalBatches));
      xhr.setRequestHeader('x-leuit-overall-total', String(meta.overallTotal));

      ui.status.textContent = meta.attempt > 0
        ? tr('retryingLabel', { attempt: meta.attempt, max: MAX_AUTO_RETRIES })
        : tr('preparingFile');
      ui.sub.textContent = formatBytes(file.size);

      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable && e.loaded > 0) {
          const now = Date.now();
          if (e.loaded < e.total && now - lastPaint < 65) return;
          lastPaint = now;

          const pct = Math.min(100, Math.round((e.loaded / e.total) * 100));
          ui.fill.style.width = `${pct}%`;
          ui.status.textContent = `${pct}%`;
          ui.sub.textContent = `${formatBytes(e.loaded)} / ${formatBytes(e.total)}`;
          onProgress(e.loaded, true);
        }
      });

      xhr.addEventListener('load', () => {
        activeXhr = null;
        if (xhr.status >= 200 && xhr.status < 300) {
          let info = null;
          try { info = JSON.parse(xhr.responseText); } catch {}
          ui.el.classList.remove('error');
          ui.el.classList.add('done');
          ui.fill.style.width = '100%';
          ui.status.textContent = tr('queueSent');
          const savedName = info && info.files && info.files[0] && info.files[0].savedName;
          if (savedName && savedName !== file.name) {
            ui.sub.textContent = `${formatBytes(file.size)} · ${tr('queueSavedAs', { name: savedName })}`;
          } else {
            ui.sub.textContent = `${formatBytes(file.size)} · ${tr('queueSuccess')}`;
          }
          onProgress(file.size, true);
          resolve({ ok: true });
        } else {
          let errMsg = tr('queueUploadErr');
          try {
            const parsed = JSON.parse(xhr.responseText);
            if (parsed.error) errMsg = parsed.error;
          } catch {}
          // Status 0 or 5xx can be retried after screen unlock/network hiccup
          resolve({ ok: false, transient: xhr.status === 0 || xhr.status >= 500, error: errMsg });
        }
      });

      xhr.addEventListener('abort', () => {
        activeXhr = null;
        resolve({ ok: false, aborted: true, error: tr('statusCancelled') });
      });

      xhr.addEventListener('error', () => {
        activeXhr = null;
        resolve({ ok: false, transient: true, error: tr('queueNetworkErr') });
      });

      xhr.send(file);
    });
  }

  // Upload with automatic resume/retry after iOS screen lock or brief Wi-Fi drop
  async function uploadWithRetry(file, ui, meta, onProgress) {
    let lastResult = null;
    for (let attempt = 0; attempt <= MAX_AUTO_RETRIES; attempt++) {
      if (cancelRequested) {
        return { ok: false, aborted: true, error: tr('statusCancelled') };
      }

      if (attempt > 0) {
        await waitForVisibleAndOnline();
        if (cancelRequested) {
          return { ok: false, aborted: true, error: tr('statusCancelled') };
        }
        totalStatus.textContent = tr('retryingLabel', { attempt, max: MAX_AUTO_RETRIES });
        await sleep(600);
      }

      lastResult = await uploadSingleAttempt(file, ui, { ...meta, attempt }, onProgress);
      if (lastResult.ok || lastResult.aborted || !lastResult.transient) {
        break;
      }
    }

    if (!lastResult.ok) {
      ui.el.classList.add('error');
      ui.status.textContent = lastResult.aborted ? tr('queueCancelled') : tr('queueFailed');
      ui.sub.textContent = lastResult.error || tr('queueUploadErr');
    }
    return lastResult;
  }

  // Sequential upload of the next batch (with dual keep-awake + auto-retry + batch info)
  async function startNextBatch() {
    if (isUploading || pendingQueue.length === 0) return;

    // Start unmuted silent WAV + MediaSession synchronously inside click gesture (proven Leuit AudioCast method)
    startKeepAliveAudioSync();
    isUploading = true;
    cancelRequested = false;

    if (sessionOverallTotal === 0) {
      sessionOverallTotal = pendingQueue.length;
    }

    await acquireWakeLock();

    while (pendingQueue.length > 0 && !cancelRequested) {
      const batchFiles = pendingQueue.slice(0, batchSize);
      const batchNumber = completedBatches + 1;
      const totalBatches = completedBatches + Math.ceil(pendingQueue.length / batchSize);
      const overallTotal = Math.max(sessionOverallTotal, completedBatches * batchSize + pendingQueue.length);

      const totalSize = batchFiles.reduce((sum, f) => sum + (f.size || 0), 0);
      let completedBytes = 0;
      let batchOk = 0;
      let batchFail = 0;
      let processedCount = 0;
      const startTime = Date.now();

      renderReadyPanel();
      queueSection.classList.remove('hidden');
      totalCard.classList.remove('idle', 'done', 'error');

      totalStatus.textContent = tr('preparingFile');
      totalBatchInfo.classList.remove('hidden');
      totalBatchInfo.textContent = tr('batchInfoLine', {
        batch: batchNumber,
        totalBatches,
        total: overallTotal,
      });
      totalPercent.textContent = '0%';
      totalFilename.textContent = batchFiles[0].name;
      totalBar.style.width = '0%';
      totalBytesEl.textContent = `0 B / ${formatBytes(totalSize)}`;
      totalSpeedEl.textContent = '';

      for (let i = 0; i < batchFiles.length; i++) {
        if (cancelRequested) break;

        const file = batchFiles[i];
        const batchIndex = i + 1;

        const ui = createQueueItem(file);
        queueList.prepend(ui.el);
        pruneLogDom();

        totalStatus.textContent = tr('preparingFile');
        totalFilename.textContent = file.name;

        const meta = {
          batchIndex,
          batchTotal: batchFiles.length,
          batchNumber,
          totalBatches,
          overallTotal,
        };

        const result = await uploadWithRetry(file, ui, meta, (loadedForFile, startedBytes) => {
          if (startedBytes) {
            totalStatus.textContent = batchFiles.length > 1
              ? tr('progressUploadingBatch', { index: batchIndex, total: batchFiles.length })
              : tr('progressUploadingSingle');
          }
          const currentTotal = Math.min(totalSize, completedBytes + loadedForFile);
          const pct = totalSize > 0 ? Math.round((currentTotal / totalSize) * 100) : 100;
          const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
          const speed = currentTotal / elapsedSec;

          totalBar.style.width = `${pct}%`;
          totalPercent.textContent = `${pct}%`;
          totalBytesEl.textContent = `${formatBytes(currentTotal)} / ${formatBytes(totalSize)}`;
          totalSpeedEl.textContent = `${formatBytes(speed)}/s`;
        });

        processedCount += 1;
        completedBytes += file.size || 0;
        if (result.aborted) break;
        if (result.ok) {
          batchOk += 1;
          totalSentCount += 1;
        } else {
          batchFail += 1;
          totalFailCount += 1;
          failedFiles.push({
            file,
            name: file.name,
            size: file.size || 0,
            reason: result.error || tr('queueUploadErr'),
          });
        }
        updateQueueSummary();

        if (!cancelRequested && i < batchFiles.length - 1) {
          await sleep(50);
        }
      }

      const removed = pendingQueue.splice(0, processedCount);
      for (const f of removed) {
        pendingKeys.delete(fileKey(f));
        pendingTotalBytes = Math.max(0, pendingTotalBytes - (f.size || 0));
      }

      if (cancelRequested) break;

      completedBatches += 1;

      if (batchFail === 0) {
        totalCard.classList.add('done');
        totalStatus.textContent = batchOk > 1
          ? tr('progressCompletedBatch', { count: batchOk })
          : tr('progressCompletedOne');
        totalPercent.textContent = '100%';
        totalBar.style.width = '100%';
      } else {
        totalCard.classList.add('error');
        totalStatus.textContent = tr('progressPartial', { ok: batchOk, fail: batchFail });
      }

      if (!autoNextToggle.checked || pendingQueue.length === 0) {
        break;
      }

      renderReadyPanel();
      await sleep(300);
    }

    await releaseWakeLock();
    isUploading = false;

    if (cancelRequested) {
      cancelRequested = false;
      totalCard.classList.add('error');
      totalStatus.textContent = tr('statusCancelled');
      showToast(tr('toastUploadCancelled'));
    } else if (pendingQueue.length > 0) {
      showToast(tr('toastBatchDoneNext', { remaining: pendingQueue.length }));
    } else {
      showToast(totalFailCount === 0
        ? tr('toastSentCount', { count: totalSentCount })
        : tr('toastFailCount', { count: totalFailCount }));
    }

    renderReadyPanel();
    updateQueueSummary();
  }

  function handleClearOrCancel() {
    if (isUploading) {
      cancelRequested = true;
      if (activeXhr) {
        activeXhr.abort();
      }
      return;
    }
    pendingQueue = [];
    pendingKeys.clear();
    pendingTotalBytes = 0;
    completedBatches = 0;
    sessionOverallTotal = 0;
    renderReadyPanel();
  }

  function retryAllFailed() {
    if (isUploading || failedFiles.length === 0) return;
    const toRetry = failedFiles.map((entry) => entry.file);
    failedFiles = [];
    totalFailCount = 0;
    enqueueFiles(toRetry);
    updateQueueSummary();
    closeFailedModal();
    showToast(tr('toastRetryingFailed', { count: toRetry.length }));
  }

  // Event bindings
  langSelect.addEventListener('change', () => {
    currentLang = i18n.resolveLang(langSelect.value);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, currentLang);
    } catch {}
    applyTranslations();
  });

  batchSizeSelect.addEventListener('change', () => {
    const val = Number(batchSizeSelect.value);
    if ([25, 50, 100].includes(val)) {
      batchSize = val;
      try {
        localStorage.setItem(BATCH_STORAGE_KEY, String(batchSize));
      } catch {}
      renderReadyPanel();
    }
  });

  btnDisconnect.addEventListener('click', disconnectFromPhone);
  btnReconnect.addEventListener('click', () => window.location.reload());

  btnGallery.addEventListener('click', () => inputGallery.click());
  btnFiles.addEventListener('click', () => inputFiles.click());

  inputGallery.addEventListener('change', (e) => enqueueFiles(e.target.files));
  inputFiles.addEventListener('change', (e) => enqueueFiles(e.target.files));

  btnStartSend.addEventListener('click', () => startNextBatch());
  btnClearQueue.addEventListener('click', () => handleClearOrCancel());
  btnAddMore.addEventListener('click', () => {
    pickerCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    pickerCard.classList.remove('highlight');
    void pickerCard.offsetWidth;
    pickerCard.classList.add('highlight');
  });

  btnShowFailed.addEventListener('click', openFailedModal);
  btnCloseFailed.addEventListener('click', closeFailedModal);
  btnCloseFailedX.addEventListener('click', closeFailedModal);
  btnRetryFailed.addEventListener('click', retryAllFailed);
  failedModal.addEventListener('click', (e) => {
    if (e.target === failedModal) closeFailedModal();
  });

  btnClearList.addEventListener('click', () => {
    if (isUploading) return;
    queueList.innerHTML = '';
    totalSentCount = 0;
    totalFailCount = 0;
    failedFiles = [];
    updateQueueSummary();
    queueSection.classList.add('hidden');
    totalCard.classList.remove('done', 'error');
    totalCard.classList.add('idle');
    totalStatus.textContent = tr('progressIdle');
    totalBatchInfo.classList.add('hidden');
    totalBatchInfo.textContent = '';
    totalPercent.textContent = '0%';
    totalFilename.textContent = '';
    totalBar.style.width = '0%';
    totalBytesEl.textContent = '0 B / 0 B';
    totalSpeedEl.textContent = '';
  });

  // Initialize
  populateLangSelect();
  applyTranslations();
  pingSession();
  heartbeatTimer = setInterval(pingSession, 6000);
})();
