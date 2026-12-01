// Shared offline-state markup for pages that need the account server.
import { esc } from './dom.js';
import { ICONS } from './ornament.js';
import { checkServer } from '../server-status.js';

export const SERVER_OFFLINE_LABEL = 'Server offline';

export function offlineIconHtml() {
  return ICONS.offline;
}

export function offlineLineHtml() {
  return `<p class="server-offline-line" role="status">${ICONS.offline}<span>Server offline.</span> <button type="button" class="btn" data-act="retry-server">Retry</button></p>`;
}

export function renderOfflinePage(root, { title, titleId }) {
  root.innerHTML = `<h1 class="page-title" id="${esc(titleId)}">${esc(title)}</h1>${offlineLineHtml()}`;
}

export function bindOfflineRetry(root) {
  if (!root || root.__offlineRetryBound) return;
  root.__offlineRetryBound = true;
  root.addEventListener('click', async (e) => {
    const button = e.target.closest && e.target.closest('[data-act="retry-server"]');
    if (!button) return;
    button.disabled = true;
    try { await checkServer({ force: true }); }
    finally { if (button.isConnected) button.disabled = false; }
  });
}
