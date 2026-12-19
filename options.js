// Side panel / settings page: chat-style translator, editable request JSON, and provider settings.
import { DEFAULTS, SCHEMA, SYSTEM_PROMPT, listOllamaModels, partialField, diagnose, previewRequest, checkSchemaDefinition, checkReply } from './llm.js';
import { VOICE_DEFAULTS, CLONE_PASSAGE, MAX_CLIP_SECONDS } from './voice.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FIELDS = ['geminiKey', 'geminiModel', 'ollamaUrl', 'ollamaModel'];
const FLAGS = ['simulateBadFirst', 'failAll', 'promptOnly'];
const pretty = (v) => JSON.stringify(v, null, 2);
let cfg;

/* ---------------- settings state ---------------- */
async function load() {
  cfg = { ...DEFAULTS, ...((await chrome.storage.local.get('ai')).ai || {}) };
  document.querySelector(`input[name=provider][value=${cfg.provider}]`).checked = true;
  FIELDS.forEach((f) => { $(f).value = cfg[f] || ''; });
  FLAGS.forEach((f) => { $(f).checked = !!cfg[f]; });
  $('schema').value = pretty(cfg.schema || SCHEMA);
  $('systemPrompt').value = cfg.systemPrompt || SYSTEM_PROMPT;
  $('temperature').value = cfg.temperature ?? DEFAULTS.temperature;
  $('tempVal').textContent = (+$('temperature').value).toFixed(2);
  toggleGroups(); refreshChrome(); validateSchemaBox(); restoreFolds();
}

async function save() {
  cfg.provider = document.querySelector('input[name=provider]:checked').value;
  FIELDS.forEach((f) => { cfg[f] = $(f).value.trim(); });
  if (!cfg.geminiModel) cfg.geminiModel = DEFAULTS.geminiModel;
  if (!cfg.ollamaUrl) cfg.ollamaUrl = DEFAULTS.ollamaUrl;
  delete cfg.showButton; // the button is always shown now
  FLAGS.forEach((f) => { cfg[f] = $(f).checked; });
  delete cfg.stepThrough; // the loop always runs on its own now (old setting removed)
  delete cfg.openIn;
  const prompt = $('systemPrompt').value.trim();
  cfg.systemPrompt = prompt && prompt !== SYSTEM_PROMPT.trim() ? prompt : '';
  cfg.temperature = +$('temperature').value;
  await chrome.storage.local.set({ ai: cfg });
  refreshChrome();
}
let saveT;
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(save, 350); };

function toggleGroups() {
  const p = document.querySelector('input[name=provider]:checked').value;
  document.querySelectorAll('.group').forEach((g) => { g.hidden = g.dataset.for !== p; });
}
function refreshChrome() {
  const model = cfg.provider === 'gemini' ? cfg.geminiModel : cfg.ollamaModel;
  $('modelPill').textContent = `${cfg.provider === 'gemini' ? 'Gemini' : 'Ollama'} · ${model}`;
  const modes = [cfg.simulateBadFirst && !cfg.failAll && 'first reply invalid', cfg.failAll && 'every reply invalid',
    cfg.promptOnly && 'prompt only'].filter(Boolean);
  $('demoFlag').hidden = !modes.length;
  $('demoFlag').textContent = `Demo mode: ${modes.join(' · ')}`;
  // One-line summaries shown on the collapsed section headers.
  $('fmProvider').textContent = `${cfg.provider === 'gemini' ? 'Gemini' : 'Ollama'} · ${model}`;
  setMeta('fmSchema', cfg.schema ? 'Custom' : 'Default', !!cfg.schema);
  setMeta('fmPrompt', cfg.systemPrompt ? 'Custom' : 'Default', !!cfg.systemPrompt);
  setMeta('fmDemo', modes.length ? modes.join(' · ') : 'Off', modes.length > 0);
  updatePreview();
}

function setMeta(id, text, on) { $(id).textContent = text; $(id).classList.toggle('on', on); }

// Remember which settings sections are open.
const FOLD_KEY = 'openFolds';
function restoreFolds() {
  let open = null;
  try { open = JSON.parse(localStorage.getItem(FOLD_KEY)); } catch { /* storage unavailable */ }
  if (Array.isArray(open)) document.querySelectorAll('.fold').forEach((d) => { d.open = open.includes(d.dataset.fold); });
}
document.querySelectorAll('.fold').forEach((d) => d.addEventListener('toggle', () => {
  try { localStorage.setItem(FOLD_KEY, JSON.stringify([...document.querySelectorAll('.fold[open]')].map((x) => x.dataset.fold))); } catch { /* ignore */ }
  if (d.id === 'previewFold' && d.open) updatePreview();
}));
function openFold(name) { const d = document.querySelector(`.fold[data-fold="${name}"]`); if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); } }

let toastT;
function toast(msg) { $('toast').textContent = msg; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), 1600); }

/* ---------------- tabs ---------------- */
function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === name));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.dataset.pane === name));
  if (name === 'chat') $('input').focus();
}
document.addEventListener('click', (e) => { const t = e.target.closest('[data-tab]'); if (t) showTab(t.dataset.tab); });

/* ---------------- request JSON editor ---------------- */
function validateSchemaBox() {
  const box = $('schema'), msg = $('schemaMsg');
  let parsed;
  try { parsed = JSON.parse(box.value); } catch (e) {
    box.classList.add('invalid'); msg.className = 'vmsg bad'; msg.textContent = `Not valid JSON: ${e.message}`; return null;
  }
  const errs = checkSchemaDefinition(parsed);
  if (errs.length) { box.classList.add('invalid'); msg.className = 'vmsg bad'; msg.textContent = `✕ ${errs[0]}`; return null; }
  box.classList.remove('invalid');
  const isDefault = JSON.stringify(parsed) === JSON.stringify(SCHEMA);
  msg.className = 'vmsg ok'; msg.textContent = isDefault ? '✓ Default schema' : '✓ Valid custom schema (in use)';
  return { parsed, isDefault };
}
$('schema').addEventListener('input', () => {
  const v = validateSchemaBox();
  if (!v) return; // keep the last valid schema until this one is fixed
  cfg.schema = v.isDefault ? null : v.parsed;
  saveSoon();
});
$('schema').addEventListener('keydown', (e) => { // Tab inserts two spaces
  if (e.key !== 'Tab') return;
  e.preventDefault();
  const t = e.target, s = t.selectionStart;
  t.value = t.value.slice(0, s) + '  ' + t.value.slice(t.selectionEnd);
  t.selectionStart = t.selectionEnd = s + 2;
});
$('fmtSchema').addEventListener('click', () => { try { $('schema').value = pretty(JSON.parse($('schema').value)); validateSchemaBox(); } catch { toast('Fix the JSON first'); } });
$('resetSchema').addEventListener('click', () => { $('schema').value = pretty(SCHEMA); validateSchemaBox(); cfg.schema = null; save(); toast('Schema reset'); });
$('resetPrompt').addEventListener('click', () => { $('systemPrompt').value = SYSTEM_PROMPT; save(); toast('Prompt reset'); });
$('systemPrompt').addEventListener('input', saveSoon);
$('temperature').addEventListener('input', () => { $('tempVal').textContent = (+$('temperature').value).toFixed(2); saveSoon(); });

let lastText = '';
function updatePreview() {
  if (!cfg) return;
  const draft = { ...cfg, systemPrompt: $('systemPrompt').value.trim() || SYSTEM_PROMPT, temperature: +$('temperature').value };
  const v = validateSchemaBox();
  if (v) draft.schema = v.parsed;
  $('preview').textContent = pretty(previewRequest(draft, $('input').value.trim() || lastText || 'The boy drinks water every morning.'));
}
$('copyReq').addEventListener('click', () => navigator.clipboard.writeText($('preview').textContent).then(() => toast('Request copied')));

/* ---------------- settings tab ---------------- */
document.addEventListener('change', (e) => {
  if (e.target.name === 'provider') { toggleGroups(); $('checks').hidden = true; $('checkSum').textContent = ''; }
  if (e.target.closest('[data-pane="settings"]') && !e.target.closest('[data-fold="voice"]')) save();
});
FIELDS.forEach((f) => $(f).addEventListener('input', saveSoon));

$('loadModels').addEventListener('click', async () => {
  try {
    const names = await listOllamaModels($('ollamaUrl').value.trim() || DEFAULTS.ollamaUrl);
    $('ollamaModels').innerHTML = names.map((n) => `<option value="${esc(n)}">`).join('');
    if (!names.includes($('ollamaModel').value) && names[0]) { $('ollamaModel').value = names[0]; save(); }
    toast(names.length ? `Found ${names.length} model(s)` : 'No models yet: run ollama pull qwen2.5:7b');
  } catch (e) { toast(`Can't reach Ollama: ${e.hint || e.message}`); }
});

async function runCheck() {
  await save();
  $('checkSum').className = 'sum'; $('checkSum').textContent = 'Checking…';
  const d = await diagnose(cfg, { fromExtension: true });
  $('checkSum').className = `sum ${d.ok ? 'ok' : 'bad'}`;
  $('checkSum').textContent = d.ok ? '✓ Ready to translate' : '✕ Needs fixing';
  $('checks').hidden = false;
  $('checks').innerHTML = d.checks.map((c) => `<li>${c.ok ? '✅' : '❌'} <b>${esc(c.name)}:</b> ${esc(c.detail)}
    ${c.fix ? `<span class="fix">${esc(c.fix)}</span>` : ''}
    ${c.suggest?.length ? `<span class="pick">${c.suggest.slice(0, 12).map((m) => `<button type="button" class="b sm" data-model="${esc(m)}">${esc(m)}</button>`).join('')}</span>` : ''}</li>`).join('');
}
$('check').addEventListener('click', runCheck);
$('checks').addEventListener('click', (e) => {
  const b = e.target.closest('[data-model]');
  if (!b) return;
  $(cfg.provider === 'gemini' ? 'geminiModel' : 'ollamaModel').value = b.dataset.model;
  runCheck();
});

/* ---------------- chat ---------------- */
const input = $('input'), thread = $('thread');
let port = null;

function autosize() { input.style.height = 'auto'; input.style.height = `${Math.min(160, input.scrollHeight)}px`; }
input.addEventListener('input', () => { autosize(); $('send').disabled = !input.value.trim(); updatePreview(); });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('composer').requestSubmit(); } });
$('composer').addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => send(c.textContent)));
$('stop').addEventListener('click', () => stopStream('Stopped'));

// Follow new output only while the reader is at the bottom; if they scrolled up, leave them there.
let stick = true;
const nearBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
thread.addEventListener('scroll', () => { stick = nearBottom(); $('jumpLatest').hidden = stick; });
const scrollDown = (force = false) => {
  if (force) stick = true;
  if (stick) thread.scrollTop = thread.scrollHeight; else $('jumpLatest').hidden = false;
};
$('jumpLatest').addEventListener('click', () => { scrollDown(true); $('jumpLatest').hidden = true; });
function busy(on) { $('send').hidden = on; $('stop').hidden = !on; }

function stopStream(note) {
  if (!port) return;
  try { port.disconnect(); } catch { /* closed */ }
  port = null; busy(false);
  const card = thread.querySelector('.msg-bot.live');
  if (card) { card.classList.remove('live'); card.querySelector('.sa')?.classList.remove('caret'); card.querySelector('.meta').innerHTML = `<span class="warn">${esc(note)}</span>`; }
}

async function send(text, source) {
  text = text.trim();
  if (!text || port) return;
  await save();
  lastText = text;
  $('empty')?.remove();
  input.value = ''; autosize(); $('send').disabled = true;

  if (source?.title || source?.url) thread.insertAdjacentHTML('beforeend', `<div class="from">From: ${esc(source.title || source.url)}</div>`);
  thread.insertAdjacentHTML('beforeend', `<div class="msg-user">${esc(text)}</div>`);
  const card = document.createElement('div');
  card.className = 'msg-bot live';
  card.innerHTML = `<div class="wait-slot"></div><div class="banner-slot"></div><div class="sa caret"></div><div class="rest"><div class="skel" style="width:65%"></div><div class="skel" style="width:40%"></div></div>
    <ol class="status"></ol><div class="meta">Connecting…</div>`;
  thread.appendChild(card); scrollDown(true);
  const q = (sel) => card.querySelector(sel);

  busy(true);
  port = chrome.runtime.connect({ name: 'translate' });
  port.onMessage.addListener((m) => {
    if (m.type === 'start') q('.meta').textContent = `Streaming from ${m.model}…`;
    else if (m.type === 'step') { q('.wait-slot').innerHTML = ''; addStatus(card, m); }
    else if (m.type === 'wait') showWait(card, m);
    else if (m.type === 'delta') {
      if (m.raw) q('.wait-slot').innerHTML = '';
      // The reply is still incomplete JSON here: show the translation as text; it is validated only when complete.
      const sa = partialField(m.raw, 'sanskrit');
      q('.sa').textContent = sa || (cfg.schema && !/"(draft|corrections)"/.test(m.raw) ? m.raw.slice(-160) : '');
      if (!sa && /"draft"/.test(m.raw)) q('.meta').textContent = 'Translating…';
      const tr = partialField(m.raw, 'transliteration');
      if (tr) q('.rest').innerHTML = `<div class="tr">${esc(tr)}</div><div class="skel" style="width:50%"></div>`;
      scrollDown();
    } else if (m.type === 'retry') {
      q('.sa').textContent = ''; // handled internally: the status list shows the retry
    } else if (m.type === 'done') { finish(card, m.out); port.disconnect(); port = null; busy(false); }
    else if (m.type === 'error') {
      card.classList.remove('live'); q('.sa').classList.remove('caret'); q('.sa').textContent = ''; q('.rest').innerHTML = '';
      q('.banner-slot').innerHTML = `<div class="banner bad">${esc(m.hint || 'Request failed.')}<ul><li>${esc(m.message)}</li></ul></div>`;
      q('.wait-slot').innerHTML = '';
      q('.meta').innerHTML = '<span class="bad">✕ request failed</span>';
      q('.rest').innerHTML = `<div class="err-acts"><button class="b sm pri" data-again>Try again</button>
        ${cfg.provider === 'gemini' ? '<button class="b sm" data-ollama>Use Ollama instead</button>' : ''}
        <button class="b sm" data-tab="settings">Open settings</button></div>`;
      q('[data-again]').addEventListener('click', () => send(text, source));
      q('[data-ollama]')?.addEventListener('click', async () => {
        document.querySelector('input[name=provider][value=ollama]').checked = true; toggleGroups();
        await save(); toast(`Switched to Ollama · ${cfg.ollamaModel}`); send(text, source);
      });
      scrollDown();
      port.disconnect(); port = null; busy(false);
    }
  });
  port.onDisconnect.addListener(() => { if (port) { port = null; busy(false); } });
  port.postMessage({ text });
}

function finish(card, out) {
  const q = (sel) => card.querySelector(sel);
  card.classList.remove('live'); q('.sa').classList.remove('caret');
  const status = !out.ok ? '<span class="bad">✕ invalid JSON after retry</span>'
    : out.firstTryValid ? '<span class="ok">✓ valid JSON</span>' : '<span class="warn">✓ valid after 1 retry</span>';
  const tokens = (out.usage ? ` · ${out.usage.in}/${out.usage.out} tok` : '') + (out.busyRetries ? ` · waited out ${out.busyRetries} busy ${out.busyRetries === 1 ? 'error' : 'errors'}` : '');
  card.querySelector('.wait-slot').innerHTML = ''; clearInterval(card._waitT);
  const r = out.result;

  if (out.ok) q('.banner-slot').innerHTML = ''; // a successful retry is noted in the status line, not a box
  if (!out.ok) {
    q('.sa').textContent = '';
    q('.banner-slot').innerHTML = `<div class="banner bad">🙋 Hand-off to a person: the reply still failed validation after one retry.<ul>${out.errors.slice(0, 4).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
    q('.rest').innerHTML = '';
    handoff(card, out);
  } else renderResult(card, r);
  finishMeta(card, out, status, tokens, r);
  if (out.ok && r && typeof r.sanskrit === 'string') prepareCard(card, r);
  if (stick) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function renderResult(card, r) {
  const q = (sel) => card.querySelector(sel);
  if (typeof r.sanskrit === 'string') {
    q('.sa').textContent = r.sanskrit;
    q('.sa').insertAdjacentHTML('beforeend', ` <button class="say-sa" data-say="${esc(r.sanskrit)}" title="Listen to the whole sentence" aria-label="Listen to the whole sentence">🔊</button>`);
    q('.rest').innerHTML = `${r.transliteration ? `<div class="tr">${esc(r.transliteration)}</div>` : ''}
      ${r.literal ? `<div class="lit"><b>Literally:</b> ${esc(r.literal)}</div>` : ''}
      ${Array.isArray(r.words) ? `<div class="words">${r.words.map((w) => `<button class="w" data-say="${esc(w.sa)}" title="Listen"><span class="d">${esc(w.sa)}</span><small>${esc(w.tr)} · ${esc(w.en)}</small></button>`).join('')}</div>` : ''}
      ${r.notes ? `<div class="note">💡 ${esc(r.notes)}</div>` : ''}
      ${extraFields(r, ['sanskrit', 'transliteration', 'literal', 'words', 'notes', 'draft', 'corrections'])}`;
  } else { // custom schema without a "sanskrit" field
    q('.sa').textContent = '';
    q('.rest').innerHTML = extraFields(r, []);
  }
}

function finishMeta(card, out, status, tokens, r) {
  const q = (sel) => card.querySelector(sel);

  const jsonParts = [`<h4>Response JSON</h4><pre class="code out">${esc(out.ok ? pretty(r) : out.rawAttempts.at(-1))}</pre>`];
  q('.meta').innerHTML = `${status} · ${(out.latencyMs / 1000).toFixed(1)}s${tokens}
    ${out.ok && r.sanskrit ? `<button class="ib" data-say="${esc(r.sanskrit)}">🔊</button><button class="ib" data-copy>Copy</button>` : ''}
    <button class="ib" data-json>{ } JSON</button>`;
  const json = document.createElement('div');
  json.className = 'json'; json.hidden = true; json.innerHTML = jsonParts.join('');
  card.appendChild(json);
  card.addEventListener('click', (e) => {
    if (e.target.closest('[data-json]')) { json.hidden = !json.hidden; scrollDown(); }
    if (e.target.closest('[data-copy]')) navigator.clipboard.writeText(`${r.sanskrit}\n${r.transliteration || ''}`.trim()).then(() => toast('Copied'));
  });
  scrollDown();
}
// Busy server: show that we're waiting and will try the same request again.
function showWait(card, m) {
  const slot = card.querySelector('.wait-slot');
  const who = cfg.provider === 'gemini' ? 'Gemini' : 'The model';
  const why = m.status === 429 ? 'hit its rate limit' : 'is busy (high demand)';
  let left = Math.ceil(m.waitMs / 1000);
  const draw = () => { slot.innerHTML = `<div class="banner warn"><span class="spin"></span><span>${who} ${why}. Trying again in ${left} s (try ${m.tryNo} of ${m.of})…</span></div>`; };
  draw();
  clearInterval(card._waitT);
  card._waitT = setInterval(() => { left--; if (left <= 0 || !slot.firstChild) { clearInterval(card._waitT); if (slot.firstChild) slot.querySelector('span:last-child').textContent = `Trying again (try ${m.tryNo} of ${m.of})…`; return; } draw(); }, 1000);
  card.querySelector('.meta').textContent = 'Waiting for the model…';
  scrollDown();
}

/* ---------------- status list (the validation loop, handled internally) ---------------- */
// The user sees only: Request 1 sent → Request 1 failed → Retrying → Request 2 sent → Response received / failed.
function addStatus(card, m) {
  const list = card.querySelector('.status');
  const d = m.data || {};
  const add = (cls, text) => {
    list.querySelectorAll('li.run').forEach((li) => li.classList.remove('run'));
    const li = document.createElement('li'); li.className = cls; li.textContent = text; list.appendChild(li); scrollDown();
  };
  if (m.name === 'request') add('run', `Request ${d.attempt} sent`);
  else if (m.name === 'validate' && d.errors.length) add('bad', `Request ${d.attempt} failed`);
  else if (m.name === 'validate') add('ok', 'Response received');
  else if (m.name === 'retry') add('warn', 'Retrying');
  else if (m.name === 'handoff') add('bad', 'Response failed');
}

/* ---------------- hand-off to a person ---------------- */
function handoff(card, out) {
  const box = document.createElement('div');
  box.className = 'handoff';
  box.innerHTML = `<small class="help">Fix the JSON so it matches the schema, then accept it.</small>
    <textarea class="code" spellcheck="false">${esc(tryPretty(out.rawAttempts.at(-1)))}</textarea>
    <div class="vmsg"></div>
    <div class="row"><button class="b pri" disabled>Accept my fix</button></div>`;
  card.querySelector('.rest').after(box);
  const ta = box.querySelector('textarea'), msg = box.querySelector('.vmsg'), btn = box.querySelector('button');
  let value = null;
  const check = () => {
    const c = checkReply(ta.value, cfg);
    value = c.ok ? c.value : null;
    btn.disabled = !c.ok;
    ta.classList.toggle('invalid', !c.ok);
    msg.className = `vmsg ${c.ok ? 'ok' : 'bad'}`;
    msg.textContent = c.ok ? '✓ Valid: matches the schema' : `✕ ${c.errors[0]}${c.errors.length > 1 ? ` (+${c.errors.length - 1} more)` : ''}`;
  };
  ta.addEventListener('input', check); check();
  btn.addEventListener('click', () => {
    if (!value) return;
    box.remove();
    card.querySelector('.banner-slot').innerHTML = '<div class="banner warn">🙋 Fixed by a person after the model failed validation twice.</div>';
    renderResult(card, value);
    const st = card.querySelector('.meta .bad');
    if (st) { st.className = 'ok'; st.textContent = '✓ fixed by a person'; }
  });
}

const tryPretty = (raw) => { try { return pretty(JSON.parse(raw)); } catch { return raw; } };
function extraFields(r, skip) {
  const rows = Object.entries(r).filter(([k]) => !skip.includes(k));
  if (!rows.length) return '';
  return `<div class="kv">${rows.map(([k, v]) => `<div><b>${esc(k)}:</b> ${esc(typeof v === 'string' ? v : JSON.stringify(v))}</div>`).join('')}</div>`;
}

/* ---------------- audio ---------------- */
// ---- Audio in your cloned voice (Sarvam AI) ----
// After a translation, the audio for the sentence and for every word is fetched and fully loaded first.
// Each 🔊 (and each word chip) only becomes tappable once its own clip is ready, so it plays at once.
const clips = new Map();   // text → { audio, state: 'loading' | 'ready' | 'failed', promise }
let player = null, playingText = '';
const useVoice = () => !!(voice.voiceId && voice.sarvamKey);

function pill(html, cls) {
  const el = $('sayStatus');
  if (!html) { el.hidden = true; el.className = 'say-status'; return; }
  el.className = `say-status ${cls || ''}`; el.innerHTML = html; el.hidden = false;
}

// Fetches the clip from Sarvam and waits until the browser can play it to the end without stopping.
function prepareClip(text) {
  const have = clips.get(text);
  if (have && have.promise && have.state !== 'failed') return have.promise; // failed clips are tried again
  const entry = { state: 'loading', audio: null };
  entry.promise = (async () => {
    try {
      const out = await chrome.runtime.sendMessage({ type: 'voiceSpeak', text });
      if (!out?.ok) throw Object.assign(new Error(out?.error || 'No audio'), { hint: out?.hint });
      const bytes = Uint8Array.from(atob(out.audio), (c) => c.charCodeAt(0));
      const a = new Audio(); a.preload = 'auto'; a.src = URL.createObjectURL(new Blob([bytes], { type: out.mime }));
      await new Promise((resolve, reject) => {
        a.oncanplaythrough = () => resolve();
        a.onerror = () => reject(new Error('Couldn’t play the audio from Sarvam.'));
        a.load();
      });
      entry.audio = a; entry.state = 'ready';
    } catch (e) {
      entry.state = 'failed'; entry.error = e;
    }
    refreshSayButtons();
    return entry;
  })();
  clips.set(text, entry);
  return entry.promise;
}

// Buttons for text whose clip is still loading are hidden (sentence 🔊) or not tappable (word chips).
function refreshSayButtons() {
  thread.querySelectorAll('[data-say]').forEach((b) => {
    const c = useVoice() ? clips.get(b.dataset.say) : null;
    const waiting = !!c && c.state === 'loading';
    b.classList.toggle('pending', waiting);
    b.classList.toggle('ready', !!c && c.state === 'ready');
    b.disabled = waiting;
    const playing = !!player && playingText === b.dataset.say;
    b.classList.toggle('speaking', playing);
    // While it plays, the button's speaker icon turns into moving sound bars.
    const eq = b.querySelector(':scope > .eq');
    if (playing && !eq) {
      if (!b.classList.contains('w')) b.textContent = '';
      b.insertAdjacentHTML('beforeend', '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>');
    } else if (!playing && eq) {
      eq.remove();
      if (!b.classList.contains('w')) b.textContent = '🔊';
    }
  });
}

// Prepares every clip in a finished translation: the sentence first, then the words, two at a time.
async function prepareCard(card, r) {
  if (!useVoice()) return;
  const texts = [...new Set([r.sanskrit, ...(Array.isArray(r.words) ? r.words.map((w) => w.sa) : [])].filter(Boolean))];
  texts.forEach((t) => { if (!clips.has(t)) clips.set(t, { state: 'loading', promise: null, placeholder: true }); });
  refreshSayButtons();
  let done = 0;
  const show = () => { if (done < texts.length) pill(`<span class="spin-sm"></span><span>Preparing audio ${done + 1} of ${texts.length}…</span>`, 'loading'); };
  show();
  const queue = texts.slice();
  const worker = async () => {
    while (queue.length) {
      const t = queue.shift();
      const c = clips.get(t);
      if (c?.placeholder) clips.delete(t);
      const entry = await prepareClip(t);
      done++; show();
      if (done === texts.length) pill('');
      if (t === r.sanskrit && entry.state === 'failed') toast(entry.error?.hint || entry.error?.message || 'Couldn’t load the audio');
      if (t === r.sanskrit && entry.state === 'ready' && voice.autoRead && !player) speak(t, { auto: true });
    }
  };
  await Promise.all([worker(), worker()]);
}

function stopAudio() {
  if (player) { player.onended = player.onpause = null; player.pause(); player.currentTime = 0; player = null; }
  playingText = '';
  speechSynthesis.cancel();
  refreshSayButtons();
}

async function speak(text, { auto = false } = {}) {
  if (player && playingText === text) { if (!auto) stopAudio(); return; } // tap again to stop
  const c = useVoice() ? clips.get(text) : null;
  if (c && c.state === 'ready') {
    stopAudio();
    const a = c.audio;
    player = a; playingText = text;
    if (a.currentTime) a.currentTime = 0;
    // The clip is already in memory; still, start only when the browser says it can play it to the end.
    if (a.readyState < 4) await new Promise((resolve) => { a.oncanplaythrough = resolve; setTimeout(resolve, 1500); });
    if (player !== a) return; // stopped while waiting
    a.onended = a.onpause = () => { if (player === a) { player = null; playingText = ''; refreshSayButtons(); } };
    refreshSayButtons();
    try { await a.play(); } catch (e) {
      if (player === a) { player = null; playingText = ''; refreshSayButtons(); }
      if (e.name === 'NotAllowedError') { if (auto) toast('Tap 🔊 to hear it'); return; }
      toast(e.message);
    }
    return;
  }
  if (c && c.state === 'loading') return; // not ready yet: its button isn't tappable anyway
  if (auto) return; // reading aloud automatically only uses your voice
  stopAudio();
  browserSpeak(text); // no cloned voice, or Sarvam failed for this text
}
function browserSpeak(text) {
  const vs = speechSynthesis.getVoices().filter((v) => /^(sa|hi|mr|ne)\b/i.test(v.lang));
  const v = vs.find((x) => /^sa/i.test(x.lang)) || vs.find((x) => /natural|neural|premium|enhanced|google/i.test(x.name)) || vs[0];
  const u = new SpeechSynthesisUtterance(v && !/^sa/i.test(v.lang) ? text.replace(/ः/g, 'ह') : text);
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'hi-IN';
  u.rate = 0.85; speechSynthesis.cancel(); speechSynthesis.speak(u);
}
thread.addEventListener('click', (e) => { const s = e.target.closest('[data-say]'); if (s) speak(s.dataset.say); });

/* ---------------- voice (Sarvam AI cloned voice) ---------------- */
let voice = { ...VOICE_DEFAULTS };
let clip = null, recording = null, redo = false, deleteArmed = false;
async function loadVoice() {
  voice = { ...VOICE_DEFAULTS, ...((await chrome.storage.local.get('voice')).voice || {}) };
  $('sarvamKey').value = voice.sarvamKey;
  $('autoRead').checked = voice.autoRead;
  $('passage').textContent = CLONE_PASSAGE;
  refreshVoice();
}
async function saveVoice() { await chrome.storage.local.set({ voice }); refreshVoice(); }
let voiceT;
function refreshVoice() {
  const have = !!voice.voiceId;
  $('voiceHave').hidden = !have;
  $('voiceMake').hidden = have && !redo;
  $('voiceSum').textContent = have ? `✓ Translations are read aloud in your cloned voice (${voice.voiceName || 'My voice'}).` : '';
  setMeta('fmVoice', have ? 'Your cloned voice' : voice.sarvamKey ? 'No voice yet' : 'Browser voice', have);
  $('voiceCreate').disabled = !(clip && $('voiceConsent').checked && voice.sarvamKey);
  $('voiceDelete').textContent = deleteArmed ? 'Click again to delete' : 'Delete voice';
}
const note = (id, text, cls = '') => { $(id).textContent = text; $(id).className = `sum ${cls}`; };
$('sarvamKey').addEventListener('input', () => { voice.sarvamKey = $('sarvamKey').value.trim(); clearTimeout(voiceT); voiceT = setTimeout(saveVoice, 350); refreshVoice(); });
$('autoRead').addEventListener('change', () => { voice.autoRead = $('autoRead').checked; saveVoice(); });
$('voiceConsent').addEventListener('change', refreshVoice);

async function micState() {
  try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch { return 'prompt'; }
}
$('voiceRec').addEventListener('click', async () => {
  if (recording) return stopClip();
  const st = await micState();
  // The side panel can't show Chrome's permission prompt, so the microphone is allowed once in a tab.
  if (st === 'prompt') { chrome.tabs.create({ url: chrome.runtime.getURL('mic.html') }); return note('recSum', 'Allow the microphone in the new tab, then press Record again.'); }
  if (st === 'denied') return note('recSum', 'The microphone is blocked. Allow it at chrome://settings/content/microphone.', 'bad');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); } catch (e) { return note('recSum', `Microphone error: ${e.message}`, 'bad'); }
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    try {
      const w = await toWav(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), 24000);
      if (w.peak < 0.02) { clip = null; note('recSum', 'I couldn’t hear anything. Check your microphone.', 'bad'); }
      else if (w.seconds < 6) { clip = null; note('recSum', `Only ${w.seconds.toFixed(1)} s: please read the whole passage (10–15 s).`, 'bad'); }
      else {
        clip = w;
        $('recPlay').src = URL.createObjectURL(new Blob([w.bytes], { type: 'audio/wav' })); $('recPlay').hidden = false;
        note('recSum', `${w.seconds.toFixed(1)} s recorded. Listen back, then create your voice.`, 'ok');
      }
    } catch (e) { clip = null; note('recSum', `Couldn’t read the recording: ${e.message}`, 'bad'); }
    refreshVoice();
  };
  const t0 = Date.now();
  rec.start();
  recording = { rec, stop: setTimeout(stopClip, MAX_CLIP_SECONDS * 1000), tick: setInterval(() => note('recSum', `● Recording… ${Math.floor((Date.now() - t0) / 1000)} s of ${MAX_CLIP_SECONDS} · click Stop when done`), 250) };
  $('voiceRec').textContent = '⏹ Stop';
});
function stopClip() {
  if (!recording) return;
  clearTimeout(recording.stop); clearInterval(recording.tick);
  if (recording.rec.state !== 'inactive') recording.rec.stop();
  recording = null;
  $('voiceRec').textContent = '🎤 Record again';
}
$('voiceCreate').addEventListener('click', async () => {
  if (!clip) return;
  $('voiceCreate').disabled = true; note('createSum', 'Creating your voice…');
  if (voice.voiceId) await chrome.runtime.sendMessage({ type: 'voiceDelete' }).catch(() => {}); // replace the old voice
  const out = await chrome.runtime.sendMessage({ type: 'voiceCreate', audio: clip.base64, name: 'Sanskritam - my voice', sarvamKey: voice.sarvamKey }).catch((e) => ({ ok: false, error: e.message }));
  if (!out?.ok) { note('createSum', `${out?.error || 'Failed'}${out?.hint ? ` ${out.hint}` : ''}`, 'bad'); refreshVoice(); return; }
  Object.assign(voice, { voiceId: out.voiceId, voiceName: 'My voice', autoRead: true });
  $('autoRead').checked = true; $('voiceConsent').checked = false; $('recPlay').hidden = true;
  clip = null; redo = false; note('createSum', ''); note('recSum', ''); $('voiceRec').textContent = '🎤 Record';
  await saveVoice();
  toast('Your voice is ready');
  speak('नमस्ते। संस्कृतं पठामः।');
});
$('voiceTest').addEventListener('click', () => speak('नमस्ते। संस्कृतं पठामः। सत्यमेव जयते।'));
$('voiceRedo').addEventListener('click', () => { redo = true; refreshVoice(); });
$('voiceDelete').addEventListener('click', async () => {
  if (!deleteArmed) { deleteArmed = true; refreshVoice(); setTimeout(() => { deleteArmed = false; refreshVoice(); }, 4000); return; }
  deleteArmed = false;
  const out = await chrome.runtime.sendMessage({ type: 'voiceDelete' }).catch((e) => ({ ok: false, error: e.message }));
  if (!out?.ok) toast(out?.hint || out?.error || 'Could not delete the voice');
  voice.voiceId = ''; voice.voiceName = '';
  await saveVoice();
  toast('Voice deleted');
});

// Recording → mono 16-bit WAV at `rate` Hz, silence trimmed, as bytes and base64.
async function toWav(blob, rate) {
  const ctx = new OfflineAudioContext(1, 1, rate);
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  let data = audio.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; }
  const thr = Math.max(0.01, peak * 0.05);
  let a = 0, b = data.length - 1;
  while (a < b && Math.abs(data[a]) < thr) a++;
  while (b > a && Math.abs(data[b]) < thr) b--;
  data = data.subarray(Math.max(0, a - rate * 0.2), Math.min(data.length, b + rate * 0.3));
  const gain = peak > 0 ? Math.min(4, 0.9 / peak) : 1;
  const bytes = new Uint8Array(44 + data.length * 2);
  const dv = new DataView(bytes.buffer);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) bytes[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i] * gain)) * 32767, true);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { bytes, base64: btoa(bin), peak, seconds: data.length / rate };
}

/* ---------------- text selected on a web page ---------------- */
// The background stores the selection in session storage when it opens this panel.
let lastPending = 0;
async function takePending() {
  const { pendingTranslate: p } = await chrome.storage.session.get('pendingTranslate');
  if (!p || p.ts === lastPending || Date.now() - p.ts > 30000) return;
  lastPending = p.ts;
  await chrome.storage.session.remove('pendingTranslate');
  showTab('chat');
  if (port) stopStream('Replaced by a new selection');
  send(p.text, p);
}
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'session' && ch.pendingTranslate?.newValue) takePending(); });

/* ---------------- boot ---------------- */
await load();
await loadVoice();
await takePending();
$('send').disabled = true;
// Opening the panel from the toolbar icon shows the lessons; selections from a page switch to Translate.
if (location.hash === '#settings') showTab('settings');
else if (location.hash === '#request') { showTab('settings'); openFold('schema'); }
else if (location.hash === '#translate') showTab('chat');
