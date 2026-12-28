const i18n = window.LeuitI18n;

const qrImage = document.getElementById('qr-image');
const qrLoading = document.getElementById('qr-loading');
const qrHint = document.getElementById('qr-hint');
const urlText = document.getElementById('url-text');
const ipSelect = document.getElementById('ip-select');
const ipSelectWrap = document.getElementById('ip-select-wrap');
const langSelect = document.getElementById('lang-select');
const tokenToggle = document.getElementById('token-toggle');
const tokenLabelWrap = document.getElementById('token-label-wrap');
const tokenText = document.getElementById('token-text');
const btnCopy = document.getElementById('btn-copy');
const btnRefreshNet = document.getElementById('btn-refresh-net');
const btnRefreshToken = document.getElementById('btn-refresh-token');
const saveFolderLabel = document.getElementById('save-folder-label');
const btnChangeFolder = document.getElementById('btn-change-folder');
const btnOpenFolder = document.getElementById('btn-open-folder');
const btnOpenFolderText = document.getElementById('btn-open-folder-text');
const btnClearHistory = document.getElementById('btn-clear-history');
const historyTitleText = document.getElementById('history-title-text');
const emptyTitle = document.getElementById('empty-title');
const emptySub = document.getElementById('empty-sub');
const firewallTip = document.getElementById('firewall-tip');
const folderPathEl = document.getElementById('folder-path');
const hostLabel = document.getElementById('host-label');
const statusPill = document.getElementById('status-pill');
const statusText = document.getElementById('status-text');
const btnDisconnect = document.getElementById('btn-disconnect');
const btnDisconnectText = document.getElementById('btn-disconnect-text');
const historyList = document.getElementById('history-list');
const emptyState = document.getElementById('empty-state');
const fileCount = document.getElementById('file-count');
const toast = document.getElementById('toast');

// Real-time receiving progress elements
const receivingCard = document.getElementById('receiving-card');
const receivingLabel = document.getElementById('receiving-label');
const receivingBatchInfo = document.getElementById('receiving-batch-info');
const receivingPct = document.getElementById('receiving-pct');
const receivingFilename = document.getElementById('receiving-filename');
const receivingBar = document.getElementById('receiving-bar');
const receivingBytes = document.getElementById('receiving-bytes');
const receivingSpeed = document.getElementById('receiving-speed');

let currentLang = i18n.DEFAULT_LANG;
let currentState = null;
let currentUploadingDevice = null;
let uploadResetTimer = null;
let receivingHideTimer = null;
let toastTimer = null;

function tr(key, vars) {
  return i18n.t(currentLang, key, vars);
}

function populateLangSelect() {
  langSelect.innerHTML = '';
  for (const lang of i18n.LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = `${lang.label} · ${lang.name}`;
    if (lang.code === currentLang) opt.selected = true;
    langSelect.appendChild(opt);
  }
}

function applyTranslations() {
  document.documentElement.lang = currentLang;
  langSelect.title = tr('langTitle');
  langSelect.value = currentLang;
  qrLoading.textContent = tr('qrLoading');
  qrHint.textContent = tr('qrHint');
  btnCopy.title = tr('copyUrlTitle');
  ipSelectWrap.title = tr('ipSelectTitle');
  btnRefreshNet.title = tr('refreshNetTitle');
  tokenLabelWrap.title = tr('tokenTitle');
  tokenText.textContent = tr('tokenLabel');
  btnRefreshToken.textContent = tr('refreshToken');
  btnRefreshToken.title = tr('refreshTokenTitle');
  saveFolderLabel.textContent = tr('saveFolderTitle');
  btnChangeFolder.textContent = tr('changeFolder');
  btnOpenFolderText.textContent = tr('openFolder');
  historyTitleText.textContent = tr('historyTitle');
  btnClearHistory.textContent = tr('clearHistory');
  emptyTitle.textContent = tr('emptyTitle');
  emptySub.textContent = tr('emptySub');
  firewallTip.innerHTML = tr('firewallTip');
  btnDisconnectText.textContent = tr('btnDisconnect');
  btnDisconnect.title = tr('btnDisconnect');
  if (receivingCard.classList.contains('idle')) {
    receivingLabel.textContent = tr('receivingIdle');
  } else if (receivingCard.classList.contains('done')) {
    receivingLabel.textContent = tr('receivingDone');
  }

  if (currentState) {
    updateStatus(currentState.clients, currentUploadingDevice);
    renderHistory(currentState.history);
    populateIpSelect(currentState);
  } else {
    updateStatus([]);
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2300);
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatTime(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString(currentLang === 'de' ? 'de-DE' : 'en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getExtLabel(filename) {
  const idx = filename.lastIndexOf('.');
  if (idx === -1 || idx === filename.length - 1) return 'FILE';
  return filename.slice(idx + 1).slice(0, 4).toUpperCase();
}

function updateStatus(clients = [], uploadingDevice = null) {
  currentUploadingDevice = uploadingDevice;
  statusPill.classList.remove('waiting', 'connected', 'uploading');

  if (uploadingDevice) {
    statusPill.classList.add('uploading');
    statusText.textContent = tr('statusReceiving', { device: uploadingDevice });
    btnDisconnect.classList.remove('hidden');
    return;
  }

  if (clients.length === 0) {
    statusPill.classList.add('waiting');
    statusText.textContent = tr('statusWaiting');
    btnDisconnect.classList.add('hidden');
  } else if (clients.length === 1) {
    statusPill.classList.add('connected');
    statusText.textContent = tr('statusConnectedOne', { device: clients[0].name });
    btnDisconnect.classList.remove('hidden');
  } else {
    statusPill.classList.add('connected');
    statusText.textContent = tr('statusConnectedMany', { count: clients.length });
    btnDisconnect.classList.remove('hidden');
  }
}

function populateIpSelect(state) {
  ipSelect.innerHTML = '';
  if (state.interfaces && state.interfaces.length > 0) {
    for (const iface of state.interfaces) {
      const opt = document.createElement('option');
      opt.value = iface.address;
      const tag = iface.isVirtual ? ' (virtual)' : '';
      opt.textContent = `${iface.address} — ${iface.name}${tag}`;
      if (iface.address === state.ip) opt.selected = true;
      ipSelect.appendChild(opt);
    }
  } else {
    const opt = document.createElement('option');
    opt.value = state.ip;
    opt.textContent = `${state.ip} ${tr('localTag')}`;
    ipSelect.appendChild(opt);
  }
}

function renderHistory(items = []) {
  fileCount.textContent = String(items.length);
  btnClearHistory.disabled = items.length === 0;

  historyList.querySelectorAll('.file-item').forEach((el) => el.remove());

  if (items.length === 0) {
    emptyState.style.display = 'flex';
    return;
  }

  emptyState.style.display = 'none';

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'file-item';
    row.title = tr('fileRevealTitle', { path: item.path });

    const badge = document.createElement('div');
    badge.className = 'file-type-badge';
    badge.textContent = getExtLabel(item.savedName);

    const meta = document.createElement('div');
    meta.className = 'file-meta';

    const name = document.createElement('div');
    name.className = 'file-name';
    name.textContent = item.savedName;

    const sub = document.createElement('div');
    sub.className = 'file-sub';
    sub.textContent = `${formatBytes(item.size)} · ${item.sender} · ${formatTime(item.receivedAt)}`;

    if (item.renamed) {
      const tag = document.createElement('span');
      tag.className = 'rename-tag';
      tag.textContent = tr('renameTag');
      sub.appendChild(tag);
    }

    meta.appendChild(name);
    meta.appendChild(sub);

    const action = document.createElement('div');
    action.className = 'file-action';
    action.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`;

    row.appendChild(badge);
    row.appendChild(meta);
    row.appendChild(action);

    row.addEventListener('click', () => {
      window.leuit.showItemInFolder(item.path);
    });

    historyList.appendChild(row);
  }
}

function showReceivingProgress(data) {
  clearTimeout(receivingHideTimer);
  receivingCard.classList.remove('idle', 'done');

  const isBatch = data.batchTotal && data.batchTotal > 1;
  receivingLabel.textContent = isBatch
    ? tr('receivingBatch', { index: data.batchIndex || 1, total: data.batchTotal })
    : tr('receivingSingle');

  const overallTotal = Number(data.overallTotal) || Number(data.batchTotal) || 0;
  const totalBatches = Number(data.totalBatches) || 1;
  const batchNumber = Number(data.batchNumber) || 1;
  if (overallTotal > 1 || totalBatches > 1) {
    receivingBatchInfo.classList.remove('hidden');
    receivingBatchInfo.textContent = tr('batchInfoLine', {
      batch: batchNumber,
      totalBatches,
      total: overallTotal,
    });
  } else {
    receivingBatchInfo.classList.add('hidden');
    receivingBatchInfo.textContent = '';
  }

  const pct = Math.max(0, Math.min(100, Number(data.percent) || 0));
  receivingPct.textContent = `${pct}%`;
  receivingBar.style.width = `${pct}%`;
  receivingFilename.textContent = data.fileName || '...';
  receivingBytes.textContent = `${formatBytes(data.receivedBytes || 0)} / ${formatBytes(data.totalBytes || 0)}`;
  receivingSpeed.textContent = data.speed ? `${formatBytes(data.speed)}/s` : '';
}

function applyState(state) {
  currentState = state;
  if (state.language) {
    currentLang = i18n.resolveLang(state.language);
  }
  qrImage.src = state.qrDataUrl;
  qrLoading.style.display = 'none';
  urlText.textContent = state.url;
  urlText.title = state.url;
  tokenToggle.checked = Boolean(state.tokenEnabled);
  folderPathEl.textContent = state.saveDir;
  folderPathEl.title = state.saveDir;
  hostLabel.textContent = state.hostName || '';

  applyTranslations();
}

// Event bindings
langSelect.addEventListener('change', async () => {
  currentLang = i18n.resolveLang(langSelect.value);
  applyTranslations();
  await window.leuit.setLanguage(currentLang);
});

btnCopy.addEventListener('click', async () => {
  if (!currentState) return;
  await window.leuit.copyUrl(currentState.url);
  showToast(tr('toastUrlCopied'));
});

ipSelect.addEventListener('change', async () => {
  const next = await window.leuit.selectIp(ipSelect.value);
  applyState(next);
  showToast(tr('toastIpUpdated', { ip: next.ip }));
});

btnRefreshNet.addEventListener('click', async () => {
  const next = await window.leuit.refreshInterfaces();
  applyState(next);
  showToast(tr('toastNetRefreshed'));
});

tokenToggle.addEventListener('change', async () => {
  const next = await window.leuit.toggleToken(tokenToggle.checked);
  applyState(next);
  showToast(next.tokenEnabled ? tr('toastTokenOn') : tr('toastTokenOff'));
});

btnRefreshToken.addEventListener('click', async () => {
  const next = await window.leuit.refreshToken();
  applyState(next);
  showToast(tr('toastTokenRefreshed'));
});

btnDisconnect.addEventListener('click', async () => {
  const next = await window.leuit.disconnectDevice();
  applyState(next);
  showToast(tr('toastDeviceDisconnected'));
});

btnChangeFolder.addEventListener('click', async () => {
  const next = await window.leuit.chooseFolder();
  applyState(next);
});

btnOpenFolder.addEventListener('click', async () => {
  await window.leuit.openFolder();
});

btnClearHistory.addEventListener('click', async () => {
  const items = await window.leuit.clearHistory();
  if (currentState) currentState.history = items;
  renderHistory(items);
  showToast(tr('toastHistoryCleared'));
});

// IPC Listeners
window.leuit.onClientsChange((clients) => {
  if (currentState) currentState.clients = clients;
  updateStatus(clients, currentUploadingDevice);
});

window.leuit.onUploadStart((info) => {
  clearTimeout(uploadResetTimer);
  updateStatus(currentState ? currentState.clients : [], info.device || 'device');
  showReceivingProgress({
    fileName: info.fileName || '...',
    receivedBytes: 0,
    totalBytes: info.totalBytes || 0,
    percent: 0,
    speed: 0,
    batchIndex: info.batchIndex || 1,
    batchTotal: info.batchTotal || 1,
    batchNumber: info.batchNumber || 1,
    totalBatches: info.totalBatches || 1,
    overallTotal: info.overallTotal || info.batchTotal || 1,
  });
});

window.leuit.onUploadProgress((progress) => {
  showReceivingProgress(progress);
});

window.leuit.onUploadDone((done) => {
  clearTimeout(receivingHideTimer);
  if (done && done.ok) {
    receivingCard.classList.remove('idle');
    receivingCard.classList.add('done');
    receivingLabel.textContent = tr('receivingDone');
    receivingPct.textContent = '100%';
    receivingBar.style.width = '100%';
  } else {
    receivingCard.classList.remove('done');
    receivingCard.classList.add('idle');
    receivingLabel.textContent = tr('receivingIdle');
    receivingPct.textContent = '0%';
    receivingBar.style.width = '0%';
    receivingBatchInfo.classList.add('hidden');
    receivingBatchInfo.textContent = '';
    receivingFilename.textContent = '';
    receivingBytes.textContent = '0 B / 0 B';
    receivingSpeed.textContent = '';
  }

  clearTimeout(uploadResetTimer);
  if (done && done.ok) {
    uploadResetTimer = setTimeout(() => {
      updateStatus(currentState ? currentState.clients : [], null);
    }, 1400);
  } else {
    // On failure/disconnect, clear "Receiving from..." immediately
    updateStatus(currentState ? currentState.clients : [], null);
  }
});

window.leuit.onFileReceived((file) => {
  if (!currentState) return;
  currentState.history.unshift(file);
  if (currentState.history.length > 50) {
    currentState.history = currentState.history.slice(0, 50);
  }
  renderHistory(currentState.history);
  showToast(tr('toastFileReceived', { name: file.savedName }));
});

window.leuit.onServerError((message) => {
  showToast(tr('toastError', { msg: message }));
});

// Initialize
populateLangSelect();
applyTranslations();
window.leuit.getState().then(applyState).catch((err) => {
  qrLoading.textContent = tr('qrLoading');
  showToast(err.message || 'Error');
});
