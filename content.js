// Content script: select text on any page → "संस्कृतम्" button (or right-click menu)
// → a panel that streams the Sanskrit translation from the background worker.
(() => {
  // After the extension is reloaded or updated, Chrome cuts the old copy of this script off from
  // the extension ("context invalidated"). The new copy tells the old one to remove itself.
  window.dispatchEvent(new CustomEvent('sanskritam:teardown'));
  window.dispatchEvent(new CustomEvent('sanskritpath:teardown')); // copies from version 1.4.2
  window.__sanskritTranslateLoaded = true;
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const cleanups = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)); };
  function teardown() {
    cleanups.splice(0).forEach((f) => f());
    try { if (port) port.disconnect(); } catch {}
    if (host) host.remove();
  }
  on(window, 'sanskritam:teardown', teardown);

  const MAX = 600;
  const FONT = (w) => chrome.runtime.getURL(`fonts/NotoSansDevanagari-${w}.woff2`);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Same partial-JSON reader as llm.js (content scripts can't import modules).
  function partialField(raw, key) {
    const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(raw || '');
    if (!m) return '';
    const s = m[1].replace(/\\$/, '').replace(/\\u[0-9a-fA-F]{0,3}$/, '');
    try { return JSON.parse(`"${s}"`); } catch { return s.replace(/\\(.)/g, '$1'); }
  }

  const CSS = `
  @font-face { font-family: SkDeva; src: url(${FONT(400)}) format('woff2'); font-weight: 400; }
  @font-face { font-family: SkDeva; src: url(${FONT(700)}) format('woff2'); font-weight: 700; }
  :host { all: initial; }
  * { box-sizing: border-box; }
  .ui { font: 600 13px/1.45 ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif, SkDeva; color: #eef7f2; }
  .deva { font-family: SkDeva, 'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Nirmala UI', sans-serif; }
  button { font: inherit; cursor: pointer; }
  .fab { position: fixed; z-index: 2147483647; display: flex; align-items: center; gap: 6px; padding: 6px 11px 6px 7px; border: 0; border-radius: 999px;
    background: #153b41; color: #e8b44a; box-shadow: 0 3px 0 #0a2226, 0 6px 18px rgba(0,0,0,.25); font-size: 14px; font-weight: 700; animation: pop .12s ease-out; }
  .fab:hover { background: #1b474e; }
  .fab .dot { width: 20px; height: 20px; border-radius: 6px; background: #e8b44a; color: #153b41; display: grid; place-items: center; font-size: 13px; }
  .panel { position: fixed; z-index: 2147483647; width: 360px; max-height: min(480px, calc(100vh - 24px)); display: flex; flex-direction: column;
    background: #0f2e33; border: 2px solid #235a62; border-radius: 16px; box-shadow: 0 14px 40px rgba(0,0,0,.35); overflow: hidden; animation: pop .15s ease-out; }
  @keyframes pop { from { opacity: 0; transform: translateY(4px) scale(.98); } }
  .hd { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 2px solid #235a62; }
  .hd .t { flex: 1; color: #e8b44a; font-size: 15px; font-weight: 700; }
  .hd .m { color: #8fb7b2; font-size: 11px; font-weight: 700; background: #153b41; border-radius: 8px; padding: 2px 7px; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .x { border: 0; background: none; color: #8fb7b2; font-size: 18px; line-height: 1; padding: 2px 4px; }
  .x:hover { color: #eef7f2; }
  .bd { padding: 12px 14px; overflow-y: auto; min-height: 0; flex: 1 1 auto; overscroll-behavior: contain; }
  .src { color: #8fb7b2; font-weight: 600; font-size: 12px; border-left: 3px solid #235a62; padding-left: 8px; margin-bottom: 12px;
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .sa { font-size: 22px; line-height: 1.5; font-weight: 700; color: #eef7f2; min-height: 33px; word-wrap: break-word; }
  .caret::after { content: '▍'; color: #2fbf8f; animation: blink 1s steps(2) infinite; margin-left: 1px; }
  @keyframes blink { 50% { opacity: 0; } }
  .tr { color: #f6cf78; font-style: italic; margin-top: 4px; }
  .lit { color: #8fb7b2; margin-top: 6px; }
  .lit b { color: #eef7f2; font-weight: 700; }
  .words { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
  .w { background: #153b41; color: #eef7f2; border: 2px solid #235a62; border-radius: 10px; padding: 4px 8px; display: flex; flex-direction: column; align-items: flex-start; text-align: left; }
  .w:hover { border-color: #e8b44a; }
  .w .d { font-size: 16px; font-weight: 700; }
  .w small { color: #8fb7b2; font-size: 11px; font-weight: 700; }
  .note { margin-top: 10px; font-size: 12px; color: #8fb7b2; background: #153b41; border-radius: 10px; padding: 8px 10px; }
  .banner { margin: 8px 0; padding: 7px 10px; border-radius: 10px; font-size: 12px; font-weight: 700; }
  .banner.warn { background: #3d3420; color: #f6cf78; }
  .banner.bad { background: #3d2a33; color: #ffadb0; }
  .banner ul { margin: 4px 0 0 16px; padding: 0; font-weight: 600; }
  .step { margin: 8px 0; padding: 8px 10px; border-radius: 10px; background: #0a2226; border-left: 3px solid #e8b44a; font-size: 12px; }
  .step .st { font-weight: 700; } .step.ok { border-color: #2fbf8f; } .step.bad { border-color: #f47174; }
  .step ul { margin: 3px 0 0 16px; padding: 0; color: #ffadb0; }
  .step pre { margin: 6px 0 0; max-height: 110px; }
  .ho textarea { width: 100%; min-height: 130px; background: #0a2226; color: #eef7f2; border: 2px solid #235a62; border-radius: 10px; padding: 8px; font: 11.5px/1.45 ui-monospace, Menlo, monospace; outline: none; resize: vertical; }
  .ho textarea.bad { border-color: #f47174; }
  .ho .vm { font-size: 11.5px; font-weight: 700; margin: 4px 0 8px; } .ho .vm.ok { color: #2fbf8f; } .ho .vm.bad { color: #f47174; }
  .b:disabled { opacity: .45; cursor: default; }
  .skel { height: 14px; border-radius: 7px; background: linear-gradient(90deg, #153b41, #1b474e, #153b41); background-size: 200% 100%; animation: sh 1.2s infinite; margin: 8px 0; }
  @keyframes sh { to { background-position: -200% 0; } }
  .ft { display: flex; align-items: center; gap: 6px; padding: 9px 12px; border-top: 2px solid #235a62; }
  .meta { flex: 1; color: #5f8f8a; font-size: 11px; font-weight: 700; }
  .meta .ok { color: #2fbf8f; } .meta .warn { color: #e8b44a; } .meta .bad { color: #f47174; }
  .b { border: 2px solid #235a62; background: #153b41; color: #eef7f2; border-radius: 10px; padding: 4px 9px; font-size: 12px; font-weight: 700; }
  .b:hover { border-color: #e8b44a; }
  .b.pri { background: #2fbf8f; border-color: #2fbf8f; color: #06231c; }
  details { margin-top: 8px; color: #8fb7b2; font-size: 11px; }
  pre { white-space: pre-wrap; word-break: break-all; background: #0a2226; padding: 8px; border-radius: 8px; max-height: 120px; overflow: auto; }
  `;

  let host, root, fab, panel, port = null, lastText = '';

  function ensureRoot() {
    if (host && document.documentElement.contains(host)) return;
    host = document.createElement('sanskrit-translate');
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><div class="ui"></div>`;
    document.documentElement.appendChild(host);
  }
  const ui = () => root.querySelector('.ui');

  /* ---------- floating button on selection ---------- */
  function hideFab() { if (fab) { fab.remove(); fab = null; } }
  function showStale() {
    if (!fab) return;
    fab.innerHTML = '<span class="dot deva">अ</span><span>Sanskritam was updated. Refresh this page.</span>';
    setTimeout(hideFab, 4000);
  }
  function showFab(rect, text) {
    ensureRoot(); hideFab();
    fab = document.createElement('button');
    fab.className = 'fab';
    fab.title = 'Translate to Sanskrit';
    fab.innerHTML = '<span class="dot deva">अ</span><span class="deva">संस्कृतम्</span>';
    const x = Math.min(window.innerWidth - 130, Math.max(8, rect.right - 60));
    const below = rect.bottom + 44 < window.innerHeight;
    fab.style.left = `${x}px`;
    fab.style.top = `${below ? rect.bottom + 8 : Math.max(8, rect.top - 40)}px`;
    fab.addEventListener('mousedown', (e) => e.preventDefault()); // keep the selection
    fab.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!alive()) { showStale(); return; }
      hideFab();
      // Translate in the side panel. The small on-page panel is only a fallback for a Chrome that can't open side panels.
      try {
        chrome.runtime.sendMessage({ type: 'translateInPanel', text, title: document.title, url: location.href })
          .then((r) => { if (!r?.ok) openPanel(text, rect); })
          .catch(() => (alive() ? openPanel(text, rect) : showStale()));
      } catch { showStale(); }
    });
    ui().appendChild(fab);
  }

  function selectionInfo() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = sel.toString().trim();
    if (!text || !/[\p{L}]/u.test(text)) return null;
    if (host && host.contains(sel.anchorNode)) return null;
    const a = sel.anchorNode?.parentElement;
    if (a && a.closest('input, textarea, [contenteditable="true"]')) return null;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect.width && !rect.height) return null;
    return { text, rect };
  }

  on(document, 'mouseup', (e) => {
    if (host && e.composedPath().includes(host)) return;
    setTimeout(() => {
      const s = selectionInfo();
      if (s) showFab(s.rect, s.text); else hideFab(); // always offered on a selection
    }, 10);
  }, true);
  on(document, 'mousedown', (e) => {
    if (host && e.composedPath().includes(host)) return;
    hideFab();
    if (panel && !panel.dataset.pinned) closePanel();
  }, true);
  on(window, 'scroll', hideFab, { passive: true, capture: true });
  on(document, 'keydown', (e) => { if (e.key === 'Escape') { hideFab(); closePanel(); } });

  /* ---------- panel ---------- */
  function closePanel() {
    if (port) { try { port.disconnect(); } catch { /* already closed */ } port = null; }
    if (panel) { panel.remove(); panel = null; }
    speechSynthesis.cancel();
  }

  function place(rect) {
    const W = 360, H = Math.min(480, window.innerHeight - 24);
    const r = rect || { left: window.innerWidth - W - 16, bottom: 16, top: 16 };
    let left = Math.min(window.innerWidth - W - 12, Math.max(12, r.left));
    let top = r.bottom + 10;
    if (top + 260 > window.innerHeight) top = Math.max(12, Math.min(r.top - 10 - H, window.innerHeight - H - 12));
    if (top < 12) top = 12;
    panel.style.left = `${left}px`; panel.style.top = `${top}px`;
  }

  function openPanel(text, rect) {
    ensureRoot(); closePanel(); hideFab();
    lastText = text;
    const clipped = text.length > MAX;
    panel = document.createElement('div');
    panel.className = 'panel';
    panel.innerHTML = `
      <div class="hd"><span class="t">Sanskritam</span><span class="m" data-r="model">…</span><button class="x" data-a="close" title="Close (Esc)">✕</button></div>
      <div class="bd">
        <div class="src">${esc(text.slice(0, MAX))}${clipped ? '…' : ''}</div>
        ${clipped ? `<div class="banner warn">Only the first ${MAX} characters are translated.</div>` : ''}
        <div data-r="banner"></div>
        <div data-r="step"></div>
        <div class="sa deva caret" data-r="sa"></div>
        <div data-r="rest"><div class="skel" style="width:70%"></div><div class="skel" style="width:45%"></div></div>
      </div>
      <div class="ft"><span class="meta" data-r="meta">Waiting for the model…</span>
        <button class="b" data-a="speak" title="Listen" disabled>🔊</button>
        <button class="b" data-a="copy" disabled>Copy</button></div>`;
    panel.addEventListener('click', onPanelClick);
    // Keep wheel scrolling inside the panel: scroll its body, never the page behind it.
    panel.addEventListener('wheel', (e) => {
      const bd = panel.querySelector('.bd');
      const ta = e.target.closest && e.target.closest('textarea, pre');
      const el = ta && ta.scrollHeight > ta.clientHeight ? ta : bd;
      e.preventDefault(); e.stopPropagation();
      el.scrollTop += e.deltaY;
    }, { passive: false });
    ui().appendChild(panel);
    place(rect);
    stream(text);
  }

  const $r = (k) => panel && panel.querySelector(`[data-r="${k}"]`);
  let current = null;

  function stream(text) {
    current = null;
    port = chrome.runtime.connect({ name: 'translate' });
    port.onMessage.addListener((m) => {
      if (!panel) return;
      if (m.type === 'start') { $r('model').textContent = m.model; $r('model').title = `${m.provider}: ${m.model}`; $r('meta').textContent = 'Translating…'; }
      else if (m.type === 'delta') {
        if (m.attempt === 2 && m.raw) $r('banner').innerHTML = ''; // the retry is under way: drop the failure box
        $r('sa').textContent = partialField(m.raw, 'sanskrit'); // only the final translation, never the internal draft
        const tr = partialField(m.raw, 'transliteration');
        if (tr) $r('rest').innerHTML = `<div class="tr">${esc(tr)}</div><div class="skel" style="width:55%"></div>`;
      } else if (m.type === 'step') {
        showStep(m);
      } else if (m.type === 'retry') {
        $r('sa').textContent = ''; $r('meta').textContent = 'Retrying…'; // handled internally
      } else if (m.type === 'done') { showResult(m.out); port.disconnect(); port = null; }
      else if (m.type === 'error') { showError(m); port.disconnect(); port = null; }
    });
    port.postMessage({ text });
  }

  function metaLine(out) {
    const secs = (out.latencyMs / 1000).toFixed(1);
    const status = !out.ok ? '<span class="bad">✕ invalid JSON</span>'
      : out.firstTryValid ? '<span class="ok">✓ valid JSON</span>' : '<span class="warn">✓ valid after retry</span>';
    return `${status} · ${secs}s`;
  }

  function showResult(out) {
    current = out;
    $r('sa').classList.remove('caret');
    $r('meta').innerHTML = metaLine(out);
    $r('step').innerHTML = '';
    if (!out.ok) { // hand-off to a person: fix the JSON, validated as you type
      $r('sa').textContent = '';
      $r('banner').innerHTML = `<div class="banner bad">🙋 Hand-off to a person: the reply still failed validation after one retry.<ul>${out.errors.slice(0, 3).map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
      let pretty = out.rawAttempts.at(-1);
      try { pretty = JSON.stringify(JSON.parse(pretty), null, 2); } catch { /* leave as is */ }
      $r('rest').innerHTML = `<div class="ho"><textarea spellcheck="false">${esc(pretty)}</textarea><div class="vm"></div>
        <div style="display:flex;gap:6px"><button class="b pri" data-a="accept" disabled>Accept my fix</button><button class="b" data-a="again">Try again</button></div></div>`;
      const ta = panel.querySelector('.ho textarea');
      let fixT;
      const check = () => chrome.runtime.sendMessage({ type: 'checkReply', raw: ta.value }).then((c) => {
        if (!panel || !panel.contains(ta)) return;
        panel.querySelector('[data-a="accept"]').disabled = !c.ok;
        ta.classList.toggle('bad', !c.ok);
        const vm = panel.querySelector('.ho .vm');
        vm.className = `vm ${c.ok ? 'ok' : 'bad'}`;
        vm.textContent = c.ok ? '✓ Valid: matches the schema' : `✕ ${c.errors[0]}`;
        fixed = c.ok ? c.value : null;
      });
      ta.addEventListener('input', () => { clearTimeout(fixT); fixT = setTimeout(check, 200); });
      check();
      return;
    }
    const r = out.result;
    if (typeof r.sanskrit !== 'string') { // custom schema without "sanskrit": show the fields as they are
      $r('sa').textContent = '';
      $r('rest').innerHTML = Object.entries(r).map(([k, v]) => `<div class="lit"><b>${esc(k)}:</b> ${esc(typeof v === 'string' ? v : JSON.stringify(v))}</div>`).join('');
      return;
    }
    $r('banner').innerHTML = ''; // a successful retry is noted in the status line, not a box
    $r('sa').textContent = r.sanskrit;
    $r('rest').innerHTML = `
      ${r.transliteration ? `<div class="tr">${esc(r.transliteration)}</div>` : ''}
      ${r.literal ? `<div class="lit"><b>Literally:</b> ${esc(r.literal)}</div>` : ''}
      <div class="words">${(Array.isArray(r.words) ? r.words : []).map((w) => `<button class="w" data-a="say" data-t="${esc(w.sa)}" title="Listen"><span class="d deva">${esc(w.sa)}</span><small>${esc(w.tr)} · ${esc(w.en)}</small></button>`).join('')}</div>
      ${r.notes ? `<div class="note">💡 ${esc(r.notes)}</div>` : ''}`;
    panel.querySelector('[data-a="speak"]').disabled = false;
    panel.querySelector('[data-a="copy"]').disabled = false;
  }

  let fixed = null;
  function showStep(m) {
    if (!m.wait) return; // the page panel only shows steps in step-through mode
    const d = m.data || {};
    const pre = (t) => `<pre>${esc(t)}</pre>`;
    const pj = (raw) => { try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; } };
    let cls = '', body = '';
    if (m.name === 'request') body = `<div class="st">→ Request ${d.attempt} · schema: ${esc(d.schema)}</div>${pre(JSON.stringify(d.request.body, null, 2))}`;
    else if (m.name === 'reply') body = `<div class="st">← Reply ${d.attempt} received</div>${pre(pj(d.raw))}`;
    else if (m.name === 'validate') {
      cls = d.errors.length ? 'bad' : 'ok';
      body = d.errors.length ? `<div class="st">✕ Reply ${d.attempt} failed validation</div><ul>${d.errors.slice(0, 4).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : `<div class="st">✓ Reply ${d.attempt} passed validation</div>`;
    } else if (m.name === 'retry') body = `<div class="st">↻ Retry once with the error message</div>${pre(d.retryMessage)}`;
    else if (m.name === 'handoff') { cls = 'bad'; body = '<div class="st">🙋 Hand-off to a person</div>'; }
    $r('step').innerHTML = `<div class="step ${cls}">${body}<div style="margin-top:8px"><button class="b pri" data-a="next">Next ▸</button></div></div>`;
    $r('meta').textContent = 'Paused · click Next';
  }

  function showError(m) {
    $r('sa').classList.remove('caret');
    $r('sa').textContent = '';
    $r('meta').innerHTML = '<span class="bad">✕ request failed</span>';
    $r('banner').innerHTML = `<div class="banner bad">${esc(m.hint || 'Something went wrong.')}<ul><li>${esc(m.message)}</li></ul></div>`;
    $r('rest').innerHTML = `<div style="display:flex;gap:6px;margin-top:6px"><button class="b pri" data-a="settings">Open settings</button><button class="b" data-a="again">Try again</button></div>`;
  }

  /* ---------- audio ---------- */
  function speak(text) {
    const vs = speechSynthesis.getVoices().filter((v) => /^(sa|hi|mr|ne)\b/i.test(v.lang));
    const v = vs.find((x) => /^sa/i.test(x.lang)) || vs.find((x) => /natural|neural|premium|enhanced|google/i.test(x.name)) || vs[0];
    const u = new SpeechSynthesisUtterance(v && !/^sa/i.test(v.lang) ? text.replace(/ः/g, 'ह') : text);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'hi-IN';
    u.rate = 0.85;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  function onPanelClick(e) {
    panel.dataset.pinned = '1'; // once the user interacts, outside clicks don't close it
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') closePanel();
    else if (a === 'next') { b.closest('.step')?.remove(); port?.postMessage({ type: 'next' }); }
    else if (a === 'accept' && fixed) {
      const out = { ...current, ok: true, firstTryValid: false, result: fixed };
      showResult(out);
      $r('banner').innerHTML = '<div class="banner warn">🙋 Fixed by a person after the model failed validation twice.</div>';
      $r('meta').innerHTML = '<span class="ok">✓ fixed by a person</span>';
    }
    else if (a === 'speak' && current?.result) speak(current.result.sanskrit);
    else if (a === 'say') speak(b.dataset.t);
    else if (a === 'copy' && current?.result) {
      const r = current.result;
      navigator.clipboard.writeText(`${r.sanskrit}\n${r.transliteration}`).then(() => { b.textContent = 'Copied ✓'; setTimeout(() => { b.textContent = 'Copy'; }, 1200); });
    } else if (a === 'again') { const rect = panel.getBoundingClientRect(); openPanel(lastText, { left: rect.left, top: rect.top - 10, bottom: rect.top - 10 }); }
    else if (a === 'settings') chrome.runtime.sendMessage({ type: 'openOptions' });
  }

  // Right-click menu path.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'translate') return;
    const s = selectionInfo();
    openPanel(s?.text || msg.text, s?.rect);
  });
})();
