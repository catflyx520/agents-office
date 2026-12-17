import { getLanguage } from './i18n.js';

const DEMO_HISTORY = 'vo_office_demo_history_v1';
const SETTINGS = 'vo_office_settings_v1';
const safeId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id) && !['__proto__', 'prototype', 'constructor'].includes(id);

// Website only (the server sends `office_bootstrap`). The website plays the Demo and nothing else, so the
// roster is fixed, settings never reach the server and the Demo transcript is kept in this browser.
export function setupBrowserState(office) {
  const networkSend = office.ws.send.bind(office.ws);
  let enabled = false, officeName = 'Agents Office', streamTimer = null;
  const emit = (type, detail = {}) => queueMicrotask(() => office.ws.dispatchEvent(Object.assign(new Event(type), { detail: { type, ...detail } })));
  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; }
    catch { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* The Demo still plays; the transcript is just not kept. */ }
  }
  function loadHistory() {
    const value = read(DEMO_HISTORY, {});
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([id, messages]) => safeId(id) && Array.isArray(messages))
      .map(([id, messages]) => [id, messages.filter(message => message && ['user', 'assistant'].includes(message.role) && typeof message.text === 'string')]));
  }
  function saveHistory() {
    if (!enabled) return;
    clearTimeout(streamTimer); streamTimer = null;
    write(DEMO_HISTORY, office.histories);
  }
  office.ws.send = message => {
    if (!enabled) return networkSend(message);
    switch (message.type) {
      case 'start_demo': case 'cancel': return networkSend({ ...message, language: getLanguage() });
      case 'set_office_name':
        officeName = String(message.name || 'Agents Office').slice(0, 24);
        write(SETTINGS, { ...read(SETTINGS, {}), officeName }); emit('office_name', { name: officeName }); return true;
      default: return true; // Team, mode and sign-in settings do not exist on the website.
    }
  };
  office.ws.addEventListener('office_bootstrap', event => {
    enabled = true; office.hosted = true;
    officeName = read(SETTINGS, {})?.officeName || 'Agents Office';
    office.histories = loadHistory(); office.mode = 'auto'; office._applyModeUI();
    emit('agents_list', { agents: event.detail.agents });
    emit('office_name', { name: officeName });
    emit('hosted_state', { experience: 'demo' });
    office._renderChat();
  });
  office.ws.addEventListener('chat_chunk', event => {
    if (!enabled) return;
    if (event.detail.done) saveHistory();
    else if (!streamTimer) streamTimer = setTimeout(saveHistory, 250);
  });
  office.ws.addEventListener('disconnected', saveHistory);
  window.addEventListener('pagehide', saveHistory);
  return { saveHistory, get enabled() { return enabled; } };
}
