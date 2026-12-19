// Service worker: streak badge on the toolbar icon, an evening reminder,
// and the "translate selection to Sanskrit" feature (context menu + streaming).
import { translate, DEFAULTS, checkReply, assessPronunciation } from './llm.js';
import { VOICE_DEFAULTS, createVoice, speakCloned, deleteVoice } from './voice.js';

const dayStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function yesterday() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return dayStr(d);
}

async function getState() {
  return (await chrome.storage.local.get('state')).state || null;
}

async function updateBadge() {
  const s = await getState();
  const today = dayStr();
  const alive = s && (s.lastActive === today || s.lastActive === yesterday());
  const streak = alive ? s.streak || 0 : 0;
  await chrome.action.setBadgeText({ text: streak > 0 ? String(streak) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: s && s.lastActive === today ? '#1E8A66' : '#5F8F8A' });
}

async function maybeRemind() {
  const s = await getState();
  if (!s || s.reminders === false) return;
  const today = dayStr();
  if (s.lastActive === today || s.remindedOn === today) return;
  if (new Date().getHours() < 18) return;
  const streakAlive = s.lastActive === yesterday() && s.streak > 0;
  chrome.notifications.create('sanskrit-reminder', {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: streakAlive ? `Keep your ${s.streak}-day streak alive 🔥` : 'Time for a little Sanskrit',
    message: 'A quick lesson takes just 3 minutes. अभ्यासः — practice makes perfect!',
  });
  s.remindedOn = today;
  await chrome.storage.local.set({ state: s });
}

// Clicking the toolbar icon opens the side panel (lessons, translator and settings all live there).
const useSidePanelForIcon = () => chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
useSidePanelForIcon();

chrome.runtime.onInstalled.addListener(() => {
  injectIntoOpenTabs();
  chrome.alarms.create('tick', { periodInMinutes: 30 });
  updateBadge();
  useSidePanelForIcon();
  chrome.contextMenus.removeAll(() => { // drop menu items from older versions
    chrome.contextMenus.create({ id: 'to-sanskrit', title: 'Translate “%s” to Sanskrit', contexts: ['selection'] });
  });
});
// After an install, update or reload, put a fresh content script into tabs that are already open,
// so the selection button works without refreshing them.
async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  for (const t of tabs) {
    chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: false }, files: ['content.js'] }).catch(() => {});
  }
}
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('tick', { periodInMinutes: 30 });
  updateBadge();
  useSidePanelForIcon();
});
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'tick') return;
  await updateBadge();
  await maybeRemind();
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.state) updateBadge();
});
chrome.notifications.onClicked.addListener(() => {
  chrome.windows.getCurrent().then((w) => openPanel({ windowId: w.id })).catch(() => {});
});

/* ---------------- translate selection ---------------- */
const voiceCache = new Map(); // text → audio, so replaying a translation or a word costs nothing
const voiceInflight = new Map(); // text → pending Sarvam request
async function getVoiceSettings() {
  return { ...VOICE_DEFAULTS, ...((await chrome.storage.local.get('voice')).voice || {}) };
}
async function getAiSettings() {
  return { ...DEFAULTS, ...((await chrome.storage.local.get('ai')).ai || {}) };
}

// Opens the side panel and hands it the selected text. sidePanel.open() is called first,
// synchronously, so it still counts as part of the user's click.
function translateInSidePanel(text, tab, source = {}) {
  if (!chrome.sidePanel?.open || !tab) return Promise.reject(new Error('no side panel'));
  const opening = chrome.sidePanel.open({ windowId: tab.windowId });
  chrome.storage.session.set({ pendingTranslate: { text, ts: Date.now(), title: source.title || tab.title || '', url: source.url || tab.url || '' } });
  return opening.catch((e) => { chrome.storage.session.remove('pendingTranslate'); throw e; });
}

// Right-click → "Translate to Sanskrit": ask the page's content script to open its panel.
// Opens the side panel; falls back to the full-page settings if the side panel isn't available.
function openPanel({ tabId, windowId } = {}) {
  if (chrome.sidePanel?.open) {
    const target = tabId ? { tabId } : { windowId };
    return chrome.sidePanel.open(target).catch(() => chrome.runtime.openOptionsPage());
  }
  return chrome.runtime.openOptionsPage();
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'to-sanskrit' || !tab?.id) return;
  try { await translateInSidePanel(info.selectionText, tab); return; } catch { /* no side panel: fall back to the on-page panel */ }
  const msg = { type: 'translate', text: info.selectionText };
  try {
    await chrome.tabs.sendMessage(tab.id, msg);
  } catch {
    // Tab was open before the extension loaded: inject the content script, then retry.
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      await chrome.tabs.sendMessage(tab.id, msg);
    } catch (e) { console.warn('Cannot translate on this page:', e.message); }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'openOptions') openPanel({ tabId: sender.tab?.id, windowId: sender.tab?.windowId });
  if (msg?.type === 'translateInPanel') { // the संस्कृतम् button on a page
    translateInSidePanel(msg.text, sender.tab, msg).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (msg?.type === 'assessSpeech') { // Speak exercise in the lessons: Gemini listens to the recording
    getAiSettings()
      .then((cfg) => assessPronunciation(cfg, msg))
      .then((out) => sendResponse(out), (e) => sendResponse({ ok: false, error: e.message, hint: e.hint || '' }));
    return true;
  }
  // Sarvam AI cloned voice: create it, read text aloud in it, delete it.
  if (msg?.type === 'voiceCreate') {
    getVoiceSettings()
      .then((v) => createVoice({ ...v, sarvamKey: msg.sarvamKey || v.sarvamKey }, { wav: Uint8Array.from(atob(msg.audio), (c) => c.charCodeAt(0)), name: msg.name }))
      .then((out) => sendResponse({ ok: true, ...out }), (e) => sendResponse({ ok: false, error: e.message, hint: e.hint || '' }));
    return true;
  }
  if (msg?.type === 'voiceSpeak') {
    getVoiceSettings()
      .then(async (v) => {
        const key = `${v.voiceId}|${msg.text}`;
        if (!voiceCache.has(key)) {
          // Requests for the same text share one Sarvam call (e.g. reading aloud automatically + a tap on 🔊).
          if (!voiceInflight.has(key)) voiceInflight.set(key, speakCloned(v, msg.text).finally(() => voiceInflight.delete(key)));
          const out = await voiceInflight.get(key);
          voiceCache.set(key, out.audio);
          if (voiceCache.size > 60) voiceCache.delete(voiceCache.keys().next().value);
        }
        return { ok: true, audio: voiceCache.get(key), mime: 'audio/wav' };
      })
      .then(sendResponse, (e) => sendResponse({ ok: false, error: e.message, hint: e.hint || '' }));
    return true;
  }
  if (msg?.type === 'voiceDelete') {
    getVoiceSettings().then((v) => deleteVoice(v)).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: e.message, hint: e.hint || '' }));
    return true;
  }
  if (msg?.type === 'hasGeminiKey') {
    getAiSettings().then((cfg) => sendResponse({ ok: !!cfg.geminiKey }));
    return true;
  }
  if (msg?.type === 'checkReply') { // hand-off editor on web pages: validate what the person typed
    getAiSettings().then((cfg) => sendResponse(checkReply(msg.raw, cfg)));
    return true;
  }
});

// Streaming channel: the panel connects, sends {text}, and receives events as they arrive.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'translate') return;
  const ctrl = new AbortController();
  let open = true;
  port.onDisconnect.addListener(() => {
    open = false; ctrl.abort();
  });
  const send = (m) => { if (open) port.postMessage(m); };

  port.onMessage.addListener(async (msg) => {
    const { text } = msg;
    const cfg = await getAiSettings();
    // Every step of the loop is reported to the panel, which shows it as a short status list.
    const step = async (name, data) => { send({ type: 'step', name, data }); };
    send({ type: 'start', provider: cfg.provider, model: cfg.provider === 'gemini' ? cfg.geminiModel : cfg.ollamaModel });
    try {
      const out = await translate(cfg, text, {
        signal: ctrl.signal,
        onDelta: (raw, attempt) => send({ type: 'delta', raw, attempt }),
        onRetry: (errors) => send({ type: 'retry', errors }),
        onWait: (w) => send({ type: 'wait', ...w }),
        step,
      });
      send({ type: 'done', out });
    } catch (e) {
      if (e.name !== 'AbortError') send({ type: 'error', message: e.message, hint: e.hint || '' });
    }
  });
});
