// Side panel / settings page: chat-style translator, editable request JSON, and provider settings.
import { DEFAULTS, SCHEMA, SYSTEM_PROMPT, listOllamaModels, partialField, diagnose, previewRequest, checkSchemaDefinition, checkReply } from './llm.js';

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
  if (e.target.closest('[data-pane="settings"]')) save();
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
  if (stick) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function renderResult(card, r) {
  const q = (sel) => card.querySelector(sel);
  if (typeof r.sanskrit === 'string') {
    q('.sa').textContent = r.sanskrit;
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
function speak(text) {
  const vs = speechSynthesis.getVoices().filter((v) => /^(sa|hi|mr|ne)\b/i.test(v.lang));
  const v = vs.find((x) => /^sa/i.test(x.lang)) || vs.find((x) => /natural|neural|premium|enhanced|google/i.test(x.name)) || vs[0];
  const u = new SpeechSynthesisUtterance(v && !/^sa/i.test(v.lang) ? text.replace(/ः/g, 'ह') : text);
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'hi-IN';
  u.rate = 0.85; speechSynthesis.cancel(); speechSynthesis.speak(u);
}
thread.addEventListener('click', (e) => { const s = e.target.closest('[data-say]'); if (s) speak(s.dataset.say); });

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
await takePending();
$('send').disabled = true;
// Opening the panel from the toolbar icon shows the lessons; selections from a page switch to Translate.
if (location.hash === '#settings') showTab('settings');
else if (location.hash === '#request') { showTab('settings'); openFold('schema'); }
else if (location.hash === '#translate') showTab('chat');
