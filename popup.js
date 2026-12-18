'use strict';
/* Sanskritam — a Duolingo-style Sanskrit trainer (popup UI).
   No inline handlers (MV3 CSP): everything goes through data-act delegation. */

const HAS_CHROME = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
const MAX_HEARTS = 5;
const HEART_MS = 30 * 60 * 1000; // one heart back every 30 minutes
const MAX_LEVEL = 3;
const LESSON_LEN = 10;
const QUIZ_LEN = 15;
const PASS_MARK = 0.8; // 80% to skip ahead

/* ---------------- state & storage ---------------- */
const defaults = () => ({
  xp: 0, streak: 0, lastActive: null, dailyXp: 0, dailyDate: null, dailyGoal: 20,
  hearts: MAX_HEARTS, heartsTs: Date.now(), units: {}, weak: {}, seen: {},
  sound: true, reminders: true, lessons: 0, bestStreak: 0, voiceName: '', speechRate: 0.85, noSpeakUntil: 0,
});
const Store = {
  async load() {
    let s = null;
    try {
      s = HAS_CHROME ? (await chrome.storage.local.get('state')).state : JSON.parse(localStorage.getItem('state'));
    } catch (e) { /* fresh start */ }
    return Object.assign(defaults(), s || {});
  },
  async save() {
    if (HAS_CHROME) await chrome.storage.local.set({ state: S });
    else localStorage.setItem('state', JSON.stringify(S));
  },
};

const dayStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayStr(d); };

let S;            // persisted state
let view = 'learn';
let openUnit = null;
let L = null;     // live lesson
let resetArmed = false;
let scrollTo = null;    // section to scroll into view on the next render
let justUnlocked = null; // first unit of a section unlocked by a test
let jumpTarget = null; // unit index of the section a learner wants to jump to

function tickState() {
  const now = Date.now();
  if (S.hearts < MAX_HEARTS) {
    const gained = Math.floor((now - S.heartsTs) / HEART_MS);
    if (gained > 0) {
      S.hearts = Math.min(MAX_HEARTS, S.hearts + gained);
      S.heartsTs = S.hearts >= MAX_HEARTS ? now : S.heartsTs + gained * HEART_MS;
    }
  } else S.heartsTs = now;
  if (S.dailyDate !== dayStr()) { S.dailyDate = dayStr(); S.dailyXp = 0; }
  if (S.lastActive && S.lastActive !== dayStr() && S.lastActive !== yesterday()) S.streak = 0;
}

/* ---------------- helpers ---------------- */
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const uniq = (a) => [...new Set(a)];

// Index items: each knows its unit.
const ITEMS = [];
COURSE.forEach((u, ui) => u.items.forEach((it, ii) => { it.key = `${u.id}:${ii}`; it.unit = u; it.ui = ui; ITEMS.push(it); }));
const byKey = Object.fromEntries(ITEMS.map((it) => [it.key, it]));
const meaning = (it) => (it.unit.kind === 'letters' ? it.tr : it.en);
const level = (u) => S.units[u.id] || 0;
const unlocked = (i) => i === 0 || level(COURSE[i - 1]) >= 1;

// Forgiving romanization compare: diacritics optional, "aa"=ā, "sh"=ś/ṣ, etc.
function normTr(s) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/aa/g, 'a').replace(/ii/g, 'i').replace(/uu/g, 'u').replace(/ee/g, 'e').replace(/oo/g, 'o')
    .replace(/sh/g, 's').replace(/ri/g, 'r').replace(/[^a-z]/g, '');
}
const normEn = (s) => s.toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim();

/* ---------------- audio ---------------- */
// Devanagari-reading voices, best first. Sanskrit voices are rare, so Hindi is the usual fallback;
// natural / neural / premium voices sound far better than the basic built-in ones.
let VOICES = [];
let VOICE = null;
const INDIC = /^(sa|hi|mr|ne)\b/i;
function voiceScore(v) {
  let s = /^sa/i.test(v.lang) ? 100 : /^hi/i.test(v.lang) ? 60 : 20;
  if (/natural|neural|premium|enhanced|online|wavenet/i.test(v.name)) s += 40;
  if (/google/i.test(v.name)) s += 30;
  if (/compact|eloquence/i.test(v.name)) s -= 20;
  if (!v.localService) s += 5;
  return s;
}
function pickVoice() {
  const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  VOICES = vs.filter((v) => INDIC.test(v.lang)).sort((a, b) => voiceScore(b) - voiceScore(a));
  const want = S && S.voiceName;
  VOICE = (want && VOICES.find((v) => v.name === want)) || VOICES[0] || null;
}
if (window.speechSynthesis) {
  pickVoice();
  speechSynthesis.onvoiceschanged = () => { const before = VOICES.length; pickVoice(); if (VOICES.length !== before && S && !L) render(); };
}
// Hindi voices drop the Sanskrit visarga (ः), so spell it as the "h" sound it makes: रामः → रामह (rāmah).
function ttsText(t) {
  t = t.replace(/[?]/g, '');
  if (VOICE && !/^sa/i.test(VOICE.lang)) t = t.replace(/ः/g, 'ह');
  return t;
}
function speak(text, slow = false) {
  if (!VOICE || !text) return;
  const u = new SpeechSynthesisUtterance(ttsText(text));
  u.voice = VOICE; u.lang = VOICE.lang;
  u.rate = slow ? 0.5 : (S && S.speechRate) || 0.85;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
let AC;
function tones(freqs, dur = 0.11) {
  if (!S.sound) return;
  try {
    AC = AC || new AudioContext();
    const t = AC.currentTime;
    freqs.forEach((f, i) => {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * dur);
      g.gain.exponentialRampToValueAtTime(0.18, t + i * dur + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (i + 1) * dur + 0.05);
      o.connect(g).connect(AC.destination); o.start(t + i * dur); o.stop(t + (i + 1) * dur + 0.08);
    });
  } catch (e) { /* audio unavailable */ }
}
const sfx = { right: () => tones([660, 990]), wrong: () => tones([240, 190], 0.14), done: () => tones([523, 659, 784, 1047], 0.1) };

/* ---------------- exercise generation ---------------- */
function distractors(it, get, n = 3) {
  const target = get(it);
  let pool = it.unit.items.filter((x) => get(x) !== target);
  if (pool.length < n) pool = pool.concat(ITEMS.filter((x) => x.unit !== it.unit && x.unit.kind === it.unit.kind && get(x) !== target));
  return uniq(shuffle(pool).map(get)).slice(0, n);
}

function makeEx(type, it) {
  if (type === 'speak' && !speakAvailable()) type = it.unit.kind === 'sentences' ? 'build_sa' : 'type';
  if (type === 'listen' && !VOICE) type = 'select';
  if (type.startsWith('build') && it.unit.kind !== 'sentences') type = 'reverse';
  if (type === 'type' && it.unit.kind === 'sentences') type = 'build_sa';
  const ex = { type, it };
  if (type === 'select') { ex.answer = meaning(it); ex.options = shuffle([ex.answer, ...distractors(it, meaning)]); }
  else if (type === 'reverse' || type === 'listen') { ex.answer = it.sa; ex.options = shuffle([it.sa, ...distractors(it, (x) => x.sa)]); }
  else if (type === 'type') { ex.answer = it.tr; }
  else if (type === 'build_en' || type === 'build_sa') {
    const toSa = type === 'build_sa';
    const words = toSa ? it.sa.split(' ') : it.en.split(' ');
    const others = it.unit.items.filter((x) => x !== it).flatMap((x) => (toSa ? x.sa : x.en).split(' '));
    const lower = words.map((w) => w.toLowerCase());
    const extra = uniq(shuffle(others)).filter((w) => !lower.includes(w.toLowerCase())).slice(0, Math.max(3, 6 - words.length));
    ex.words = words;
    ex.bank = shuffle([...words, ...extra]).map((w, i) => ({ id: i, w }));
  }
  return ex;
}

function buildLesson(ui) {
  const unit = COURSE[ui];
  const lvl = level(unit);
  const items = shuffle(unit.items);
  const review = ITEMS.filter((x) => x.ui < ui && level(x.unit) > 0);
  const plan = unit.kind === 'sentences'
    ? ['select', 'build_en', 'build_sa', 'build_en', 'reverse', 'build_sa', 'build_en', 'speak', 'select']
    : lvl === 0
      ? ['select', 'reverse', 'select', 'listen', 'reverse', 'type', 'speak', 'listen', 'type']
      : ['reverse', 'listen', 'speak', 'select', 'type', 'listen', 'reverse', 'speak', 'select'];
  const queue = [];
  let i = 0;
  plan.forEach((type, n) => {
    const it = review.length && (n === 4 || n === 8) && Math.random() < 0.7 ? pick(review) : items[i++ % items.length];
    queue.push(makeEx(type, it));
  });
  if (unit.kind !== 'sentences') queue.splice(5, 0, { type: 'match', items: shuffle(unit.items).slice(0, 5) });
  return queue.slice(0, LESSON_LEN);
}

function practicePool() {
  return ITEMS.filter((x) => level(x.unit) > 0);
}
function buildPractice() {
  const pool = practicePool();
  const weak = Object.entries(S.weak).filter(([k, v]) => v > 0 && byKey[k]).sort((a, b) => b[1] - a[1]).map(([k]) => byKey[k]);
  const chosen = uniq([...weak.slice(0, 6), ...shuffle(pool)]).slice(0, 8);
  const types = ['select', 'reverse', 'type', 'listen', 'build_en', 'build_sa', 'speak'];
  return shuffle(chosen.map((it) => makeEx(pick(types), it)));
}

// Units a learner would skip by jumping to the section starting at unit `ti`.
const skippedUnits = (ti) => COURSE.filter((u, i) => i < ti && level(u) === 0);
const sectionNo = (ti) => uniq(COURSE.slice(0, ti + 1).map((u) => u.section)).length;

function buildQuiz(ti) {
  let units = skippedUnits(ti);
  if (!units.length) units = COURSE.slice(0, ti);
  const pools = units.map((u) => shuffle(u.items));
  const picks = [];
  for (let r = 0; picks.length < QUIZ_LEN; r++) {
    const p = pools[r % pools.length];
    picks.push(p[Math.floor(r / pools.length) % p.length]); // round-robin: every skipped unit is tested
  }
  const types = ['reverse', 'type', 'listen', 'select', 'build_en', 'build_sa'];
  return shuffle(picks).map((it, i) => makeEx(types[i % types.length], it));
}

/* ---------------- lesson flow ---------------- */
function startLesson(ui, practice = false) {
  tickState();
  if (!practice && S.hearts <= 0) { view = 'nohearts'; return render(); }
  const queue = practice ? buildPractice() : buildLesson(ui);
  L = { ui, practice, quiz: null, queue, total: queue.length, correct: 0, mistakes: 0, firstTry: 0, phase: 'answer', cur: null, sel: null, tiles: [], matched: [], mSel: null, missed: new Set() };
  nextEx();
}

function startQuiz(ti) {
  tickState();
  const queue = buildQuiz(ti);
  L = { ui: ti, practice: false, quiz: ti, queue, total: queue.length, correct: 0, mistakes: 0, firstTry: 0, phase: 'answer', cur: null, sel: null, tiles: [], matched: [], mSel: null, missed: new Set() };
  nextEx();
}

function nextEx() {
  if (!L.queue.length) return finish();
  L.cur = L.queue.shift();
  stopRec(true);
  L.phase = 'answer'; L.sel = null; L.tiles = []; L.matched = []; L.mSel = null; L.mBad = null; L.typed = ''; L.rec = { state: 'idle', tries: 0 };
  L.isNew = !!(L.quiz === null && L.cur.it && L.cur.type === 'select' && !S.seen[L.cur.it.key]);
  if (L.cur.it) S.seen[L.cur.it.key] = 1;
  if (L.cur.type === 'match') {
    L.cur.left = shuffle(L.cur.items); L.cur.right = shuffle(L.cur.items);
  }
  view = 'lesson';
  render();
  const ex = L.cur;
  if (ex.type === 'listen' || ex.type === 'speak' || (ex.type === 'select' && ex.it.unit.kind !== 'sentences')) {
    setTimeout(() => { if (L && L.cur === ex) speak(ex.it.sa); }, 250);
  }
  const ta = $('.type-in'); if (ta) ta.focus();
}

function canCheck() {
  const ex = L.cur;
  if (ex.type === 'type') return L.typed.trim().length > 0;
  if (ex.type.startsWith('build')) return L.tiles.length > 0;
  if (ex.type === 'match' || ex.type === 'speak') return false; // graded when the recording has been checked
  return L.sel !== null;
}

function check() {
  if (L.phase !== 'answer' || !canCheck()) return;
  const ex = L.cur;
  let ok = false;
  if (ex.type === 'type') ok = normTr(L.typed) === normTr(ex.answer);
  else if (ex.type === 'build_en') {
    const said = normEn(L.tiles.map((id) => ex.bank[id].w).join(' '));
    ok = [ex.it.en, ...(ex.it.alt || [])].some((a) => normEn(a) === said);
  } else if (ex.type === 'build_sa') {
    // Sanskrit word order is free, so any order of the right words counts.
    const said = L.tiles.map((id) => ex.bank[id].w).sort().join(' ');
    ok = said === ex.words.slice().sort().join(' ');
  } else ok = L.sel === ex.answer;
  grade(ok);
}

function grade(ok) {
  const ex = L.cur;
  const key = ex.it && ex.it.key;
  L.phase = ok ? 'right' : 'wrong';
  if (ok) {
    L.correct++;
    if (key) { S.weak[key] = Math.max(0, (S.weak[key] || 0) - 1); if (!L.missed.has(ex)) L.firstTry++; }
    else L.firstTry++;
    sfx.right();
  } else {
    L.mistakes++;
    if (key) S.weak[key] = (S.weak[key] || 0) + 2;
    const again = ex.type === 'match' ? ex : makeEx(ex.type, ex.it);
    if (L.quiz === null) { L.missed.add(again); L.queue.push(again); }
    if (!L.practice && L.quiz === null) {
      if (S.hearts === MAX_HEARTS) S.heartsTs = Date.now();
      S.hearts = Math.max(0, S.hearts - 1);
    }
    sfx.wrong();
  }
  Store.save();
  render();
  if (!ok) { const body = $('.lesson-body'); if (body) body.classList.add('shake'); }
}

function cont() {
  if (!L.practice && L.quiz === null && S.hearts <= 0) { L = null; view = 'nohearts'; return render(); }
  nextEx();
}

function markActive(xp) {
  const today = dayStr();
  if (S.lastActive !== today) {
    S.streak = S.lastActive === yesterday() ? S.streak + 1 : 1;
    S.lastActive = today;
  }
  S.bestStreak = Math.max(S.bestStreak || 0, S.streak);
  const goalBefore = S.dailyXp >= S.dailyGoal;
  S.xp += xp; S.dailyXp += xp;
  return !goalBefore && S.dailyXp >= S.dailyGoal;
}

function finishQuiz() {
  const score = L.correct / L.total;
  const pct = Math.round(score * 100);
  const passed = score >= PASS_MARK;
  const skipped = skippedUnits(L.quiz);
  if (passed) skipped.forEach((u) => { S.units[u.id] = 1; });
  const xp = passed ? 20 : 5;
  const goalHit = markActive(xp);
  L.result = { xp, acc: pct, passed, goalHit, unlocked: skipped.length };
  Store.save();
  view = 'result';
  render();
  if (passed) { sfx.done(); confetti(); } else sfx.wrong();
}

function finish() {
  if (L.quiz !== null) return finishQuiz();
  const total = L.correct + L.mistakes;
  const acc = total ? Math.round((L.correct / total) * 100) : 100;
  let xp = L.practice ? 8 : 10;
  if (L.mistakes === 0) xp += 5;
  const goalHit = markActive(xp);
  S.lessons++;
  let levelUp = false;
  if (L.practice) S.hearts = Math.min(MAX_HEARTS, S.hearts + 1);
  else {
    const u = COURSE[L.ui];
    if (level(u) < MAX_LEVEL) { S.units[u.id] = level(u) + 1; levelUp = true; }
  }
  L.result = { xp, acc, goalHit, levelUp };
  Store.save();
  sfx.done();
  view = 'result';
  render();
  confetti();
}

function confetti() {
  const c = document.createElement('div'); c.className = 'confetti';
  const colors = ['#e8b44a', '#2fbf8f', '#3aa0e0', '#8b7bd8', '#f6cf78', '#7ff0c6'];
  for (let i = 0; i < 40; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + '%'; p.style.background = pick(colors);
    p.style.animationDelay = Math.random() * 0.5 + 's'; p.style.animationDuration = 1.2 + Math.random() + 's';
    c.appendChild(p);
  }
  document.body.appendChild(c); setTimeout(() => c.remove(), 3000);
}

/* ---------------- rendering ---------------- */
function render() {
  tickState();
  const app = $('#app');
  if (view === 'lesson') app.innerHTML = vLesson();
  else if (view === 'result') app.innerHTML = vResult();
  else if (view === 'nohearts') app.innerHTML = vNoHearts();
  else if (view === 'jump') app.innerHTML = vJump();
  else app.innerHTML = vTop() + `<main class="scroll">${({ learn: vLearn, practice: vPractice, letters: vLetters, profile: vProfile })[view]()}</main>` + vTabs();
  if (scrollTo !== null && view === 'learn') {
    const sec = document.querySelector(`.section[data-u="${scrollTo}"]`);
    scrollTo = null;
    if (sec) { sec.scrollIntoView({ block: 'start' }); return; }
  }
  const open = $('.pop'); if (open) open.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function streakAlive() { return S.lastActive === dayStr() || S.lastActive === yesterday(); }

function vTop() {
  return `<header class="topbar">
    <div class="brand"><img src="icons/icon48.png" alt=""><span class="name">Sanskritam</span></div>
    <div class="stats">
      <span class="stat fire ${S.lastActive === dayStr() ? '' : 'off'}" title="Day streak">🔥 ${streakAlive() ? S.streak : 0}</span>
      <span class="stat xp" title="Total XP">⚡ ${S.xp}</span>
      <span class="stat heart" title="Hearts">❤️ ${S.hearts}</span>
    </div></header>`;
}

function vTabs() {
  const t = [['learn', '🏠', 'Learn'], ['practice', '💪', 'Practice'], ['letters', 'अ', 'Letters'], ['profile', '👤', 'Profile']];
  return `<nav class="tabs">${t.map(([id, ico, label]) =>
    `<button class="tab ${view === id ? 'on' : ''}" data-act="nav" data-v="${id}"><span class="ico ${ico === 'अ' ? 'deva' : ''}">${ico}</span>${label}</button>`).join('')}</nav>`;
}

function vGoal() {
  const pct = Math.min(100, Math.round((S.dailyXp / S.dailyGoal) * 100));
  return `<div class="card goal"><div class="chest">${pct >= 100 ? '🏆' : '🎯'}</div><div class="meta">
    <div class="label"><span>Daily goal</span><span>${S.dailyXp} / ${S.dailyGoal} XP</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div></div></div>`;
}

function vLearn() {
  const offsets = [0, 44, 64, 44, 0, -44, -64, -44];
  const current = COURSE.findIndex((u, i) => unlocked(i) && level(u) === 0);
  let html = vGoal();
  let lastSection = null, sIdx = 0;
  html += COURSE.map((u, i) => {
    let head = '';
    if (u.section !== lastSection) {
      lastSection = u.section; sIdx++;
      head = `${lastSection === COURSE[0].section ? '' : '</div>'}<div class="section s${sIdx}" data-u="${i}"><div>Section ${sIdx}<small>${esc(u.section)}</small></div>${unlocked(i) ? '' : `<button class="jump" data-act="jump" data-u="${i}">Jump here?</button>`}</div><div class="path">`;
    }
    const lv = level(u), open = unlocked(i);
    const cls = !open ? 'locked' : lv >= MAX_LEVEL ? 'done' : '';
    const crowns = open ? '★'.repeat(lv) + '☆'.repeat(MAX_LEVEL - lv) : '';
    const pct = (lv / MAX_LEVEL) * 100;
    const ring = open && lv < MAX_LEVEL && lv > 0 ? `<span class="ring" style="background:conic-gradient(var(--gold) ${pct}%, var(--surface-2) 0);-webkit-mask:radial-gradient(circle, transparent 41px, #000 42px);mask:radial-gradient(circle, transparent 41px, #000 42px)"></span>` : '';
    const isDeva = /[ऀ-ॿ]/.test(u.icon);
    let pop = '';
    if (openUnit === i) {
      if (!open) pop = `<div class="pop locked"><h3>${esc(u.title)}</h3><p>Finish “${esc(COURSE[i - 1].title)}” to unlock this unit.</p></div>`;
      else {
        const firstOfSection = i === 0 || COURSE[i - 1].section !== u.section;
        const nextJ = firstOfSection && lv === 0
          ? COURSE.findIndex((x, j) => j > i && x.section !== COURSE[j - 1].section && !unlocked(j)) : -1;
        pop = `<div class="pop ${lv >= MAX_LEVEL ? 'done' : ''}">
        ${justUnlocked === i ? `<span class="unlock-note">🎉 Section ${sectionNo(i)} unlocked</span>` : ''}<h3>${esc(u.title)}</h3>
        <p>${esc(u.subtitle)} · ${lv >= MAX_LEVEL ? 'Mastered! Replay for XP' : `Level ${lv + 1} of ${MAX_LEVEL}`}</p>
        <button class="btn" data-act="start" data-u="${i}">${lv === 0 ? 'Start lesson' : lv >= MAX_LEVEL ? 'Practice +10 XP' : 'Continue'}</button>
        ${nextJ >= 0 ? `<button class="btn alt" data-act="jump" data-u="${nextJ}">🚀 Test out to Section ${sectionNo(nextJ)}</button>` : ''}</div>`;
      }
    }
    return `${head}<div class="node-wrap ${i === current && openUnit !== i ? 'cur' : ''}" style="transform:translateX(${offsets[i % offsets.length]}px)">
      ${i === current && openUnit !== i ? '<div class="bubble">START</div>' : ''}
      <button class="node ${cls} ${isDeva ? 'deva' : ''}" data-act="unit" data-u="${i}">${ring}${open ? esc(u.icon) : '🔒'}</button>
      <div class="crowns">${crowns}</div>
      <div class="node-title ${open ? '' : 'locked'}">${esc(u.title)}</div>${pop}</div>`;
  }).join('') + '</div>';
  return html;
}

function vPractice() {
  const pool = practicePool();
  const weakN = Object.entries(S.weak).filter(([k, v]) => v > 0 && byKey[k] && level(byKey[k].unit) > 0).length;
  const mins = S.hearts < MAX_HEARTS ? Math.ceil((HEART_MS - (Date.now() - S.heartsTs)) / 60000) : 0;
  return `<div class="h2">Practice</div>
    <div class="card"><div style="font-size:32px">💪</div>
      <p style="margin:6px 0 12px"><b>Strengthen weak words.</b><br><span class="muted">${pool.length ? `${weakN} item${weakN === 1 ? ' needs' : 's need'} review. Mistakes here never cost hearts, and finishing earns one back.` : 'Complete your first unit to unlock practice.'}</span></p>
      <button class="btn blue" data-act="practice" ${pool.length ? '' : 'disabled'}>Start practice</button></div>
    <div class="card"><div class="row"><span>❤️ Hearts</span><b>${S.hearts} / ${MAX_HEARTS}</b></div>
      <div class="row"><span>Next heart</span><b>${S.hearts >= MAX_HEARTS ? 'Full' : `in ${mins} min`}</b></div></div>`;
}

function vLetters() {
  const groups = COURSE.filter((u) => u.kind === 'letters');
  return `<div class="h2">Devanagari <span class="deva" style="color:var(--saffron)">वर्णमाला</span></div>
    <p class="muted" style="margin:-6px 0 12px">Tap a letter to hear it${VOICE ? '' : ' (install a Hindi or Sanskrit voice in your OS to enable audio)'}.</p>
    ${groups.map((u) => `<div class="alpha"><h3>${esc(u.title)} <span class="muted" style="font-weight:700">· ${esc(u.subtitle)}</span></h3>
      <div class="agrid">${u.items.map((it) => `<button class="acell" data-act="say" data-t="${esc(it.sa)}" title="${esc(it.hint)}"><span class="deva">${esc(it.sa)}</span><small>${esc(it.tr)}</small></button>`).join('')}</div></div>`).join('')}`;
}

function vProfile() {
  const mastered = COURSE.filter((u) => level(u) >= MAX_LEVEL).length;
  const goals = [[10, 'Casual'], [20, 'Regular'], [30, 'Serious'], [50, 'Intense']];
  return `<div class="h2">Your progress</div>
    <div class="statgrid">
      <div class="card"><span class="e">🔥</span><div><b>${streakAlive() ? S.streak : 0}</b><small>Day streak</small></div></div>
      <div class="card"><span class="e">⚡</span><div><b>${S.xp}</b><small>Total XP</small></div></div>
      <div class="card"><span class="e">📚</span><div><b>${S.lessons}</b><small>Lessons</small></div></div>
      <div class="card"><span class="e">👑</span><div><b>${mastered}/${COURSE.length}</b><small>Units mastered</small></div></div>
    </div>
    <div class="h2">Settings</div>
    <div class="card">
      <div class="row"><span>Daily goal</span><div class="seg">${goals.map(([g, n]) => `<button class="${S.dailyGoal === g ? 'on' : ''}" data-act="goal" data-g="${g}" title="${n}">${g} XP</button>`).join('')}</div></div>
      <div class="row"><span>Sound effects</span><button class="switch ${S.sound ? 'on' : ''}" data-act="toggle" data-k="sound" aria-label="Sound"></button></div>
      <div class="row"><span>Evening streak reminder</span><button class="switch ${S.reminders ? 'on' : ''}" data-act="toggle" data-k="reminders" aria-label="Reminders"></button></div>
      <div class="row"><span>Voice</span><select class="voice-sel" data-ch="voice">${VOICES.length
        ? `<option value="">Auto: ${esc(VOICES[0].name)}</option>` + VOICES.map((v) => `<option value="${esc(v.name)}" ${S.voiceName === v.name ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')
        : '<option value="">None installed</option>'}</select></div>
      <div class="row"><span>Speaking speed</span><div class="seg">${[[0.65, 'Slow'], [0.85, 'Normal'], [1, 'Fast']].map(([r, n]) => `<button class="${S.speechRate === r ? 'on' : ''}" data-act="rate" data-r="${r}">${n}</button>`).join('')}</div></div>
      <div class="row"><span>Hear a sample</span><button class="btn sm blue" style="width:auto" data-act="say" data-t="नमस्ते। संस्कृतं पठामः।" ${VOICE ? '' : 'disabled'}>🔊 Play</button></div>
      <div class="voice-tip">${voiceTip()}</div>
    </div>
    <button class="btn ${resetArmed ? 'red' : 'ghost'}" data-act="reset">${resetArmed ? 'Tap again to erase everything' : 'Reset progress'}</button>`;
}

function voiceTip() {
  const natural = VOICE && /natural|neural|premium|enhanced|online|google/i.test(VOICE.name);
  if (natural) return '✨ You have a high-quality voice. Sanskrit is read with a Hindi voice, so a few sounds are approximate.';
  const mac = /Mac/i.test(navigator.platform || navigator.userAgent);
  return mac
    ? 'For a more natural voice: System Settings → Accessibility → Spoken Content → System voice → Manage Voices → Hindi → download <b>Lekha (Premium)</b> or <b>(Enhanced)</b>, then restart Chrome.'
    : 'For a more natural voice: Windows Settings → Time &amp; language → Speech → Add voices → <b>Hindi</b>, then restart Chrome. In Chrome, “Google हिन्दी” is also good when online.';
}

function vLesson() {
  const ex = L.cur;
  const answered = L.correct + L.mistakes;
  const pct = Math.round(((L.quiz !== null ? answered : L.correct) / L.total) * 100);
  const hearts = L.quiz !== null
    ? `<span class="stat quizcount" title="Skip-ahead test">📝 ${Math.min(L.total, answered + (L.phase === 'answer' ? 1 : 0))}/${L.total}</span>`
    : L.practice ? '<span class="stat" title="Practice: no hearts lost">💪</span>' : `<span class="stat heart">❤️ ${S.hearts}</span>`;
  const locked = L.phase !== 'answer';
  const isNew = L.isNew;
  let body = '';
  const spk = (t, huge = false) => (VOICE
    ? `<div class="${huge ? 'listen-row' : 'sound-btns'}"><button class="speak ${huge ? 'huge' : ''}" data-act="say" data-t="${esc(t)}" title="Listen">🔊</button><button class="speak slow ${huge ? 'huge' : ''}" data-act="say" data-slow="1" data-t="${esc(t)}" title="Listen slowly">🐢</button></div>`
    : '');
  const kindWord = ex.it && ex.it.unit.kind === 'letters' ? 'letter' : 'Sanskrit';

  const optClass = (o) => {
    if (!locked) return L.sel === o ? 'sel' : '';
    if (o === ex.answer) return 'right';
    if (o === L.sel) return 'wrong';
    return '';
  };

  if (ex.type === 'select') {
    const isLetter = ex.it.unit.kind === 'letters';
    body = `${isNew ? '<div class="new-badge">✨ New ' + (isLetter ? 'letter' : 'word') + '</div>' : ''}
      <div class="prompt">${isLetter ? 'Which sound does this letter make?' : ex.it.unit.kind === 'sentences' ? 'What does this sentence mean?' : 'What does this mean?'}</div>
      <div class="qcard">${spk(ex.it.sa)}<span class="deva ${ex.it.sa.length > 6 ? 'mid' : 'big'}">${esc(ex.it.sa)}</span></div>
      <div class="options ${isLetter ? 'grid2' : ''}">${ex.options.map((o, i) => `<button class="opt ${optClass(o)}" data-act="opt" data-i="${i}" ${locked ? 'disabled' : ''}><kbd>${i + 1}</kbd>${esc(o)}</button>`).join('')}</div>`;
  } else if (ex.type === 'reverse' || ex.type === 'listen') {
    const head = ex.type === 'listen'
      ? `<div class="prompt">What do you hear?</div><div class="qcard">${spk(ex.it.sa, true)}</div>`
      : `<div class="prompt">Select the ${kindWord} for “${esc(meaning(ex.it))}”</div>`;
    body = `${head}<div class="options grid2">${ex.options.map((o, i) => `<button class="opt deva-opt ${optClass(o)}" data-act="opt" data-i="${i}" ${locked ? 'disabled' : ''} ${o.length > 6 ? 'style="font-size:19px"' : ''}><kbd>${i + 1}</kbd>${esc(o)}</button>`).join('')}</div>`;
  } else if (ex.type === 'type') {
    body = `<div class="prompt">Write this in Roman letters</div>
      <div class="qcard">${spk(ex.it.sa)}<span class="deva ${ex.it.sa.length > 6 ? 'mid' : 'big'}">${esc(ex.it.sa)}</span></div>
      <textarea class="type-in" placeholder="Type the transliteration…" ${locked ? 'disabled' : ''} spellcheck="false">${esc(L.typed)}</textarea>
      <div class="note">Diacritics are optional: “aa” or “a” for ā, “sh” or “s” for ś/ṣ.</div>`;
  } else if (ex.type === 'speak') {
    body = vSpeak(ex, spk, locked);
  } else if (ex.type === 'match') {
    const cell = (it, side) => {
      const done = L.matched.includes(it.key);
      const sel = L.mSel && L.mSel.side === side && L.mSel.key === it.key;
      const bad = L.mBad && L.mBad.includes(side + it.key);
      return `<button class="opt ${side === 'l' ? 'deva-opt' : ''} ${done ? 'gone' : sel ? 'sel' : bad ? 'wrong' : ''}" data-act="m" data-s="${side}" data-k="${it.key}">${esc(side === 'l' ? it.sa : meaning(it))}</button>`;
    };
    body = `<div class="prompt">Tap the matching pairs</div>
      <div class="match"><div class="col">${ex.left.map((it) => cell(it, 'l')).join('')}</div><div class="col">${ex.right.map((it) => cell(it, 'r')).join('')}</div></div>`;
  } else {
    const toSa = ex.type === 'build_sa';
    body = `<div class="prompt">${toSa ? 'Write this in Sanskrit' : 'Translate this sentence'}</div>
      <div class="qcard">${toSa ? '' : spk(ex.it.sa)}<span class="${toSa ? 'en' : 'deva mid'}">${esc(toSa ? ex.it.en : ex.it.sa)}${toSa ? '' : `<span class="sub">${esc(ex.it.tr)}</span>`}</span></div>
      <div class="answer-line">${L.tiles.map((id) => `<button class="tile ${toSa ? 'deva' : ''}" data-act="untile" data-id="${id}" ${locked ? 'disabled' : ''}>${esc(ex.bank[id].w)}</button>`).join('')}</div>
      ${locked ? '' : `<div class="edit-row"><span class="note">Tap a word to remove it</span><span>
        <button class="mini" data-act="undo" ${L.tiles.length ? '' : 'disabled'} title="Remove last word (Backspace)">↶ Undo</button>
        <button class="mini" data-act="clear" ${L.tiles.length ? '' : 'disabled'} title="Remove all words">✕ Clear</button></span></div>`}
      <div class="bank">${ex.bank.map((t) => `<button class="tile ${toSa ? 'deva' : ''} ${L.tiles.includes(t.id) ? 'used' : ''}" data-act="tile" data-id="${t.id}" ${locked ? 'disabled' : ''}>${esc(t.w)}</button>`).join('')}</div>`;
  }

  let foot;
  if (L.phase === 'answer') {
    foot = ex.type === 'match' || ex.type === 'speak' ? '' :
      `<div class="foot"><button class="btn" data-act="check" ${canCheck() ? '' : 'disabled'}>Check</button></div>`;
  } else {
    const ok = L.phase === 'right';
    const it = ex.it;
    let detail = '';
    if (it) {
      if (it.unit.kind === 'letters') detail = `<span class="deva">${esc(it.sa)}</span> = <b>${esc(it.tr)}</b> · ${esc(it.hint)}`;
      else if (ex.type === 'build_sa') detail = `<span class="deva">${esc(it.sa)}</span>${ok ? ' · word order is free in Sanskrit!' : ''}`;
      else detail = `<span class="deva">${esc(it.sa)}</span> (${esc(it.tr)}) = ${esc(it.en)}`;
      if (ex.type === 'speak' && L.rec.result) detail += ` · your score: <b>${L.rec.result.score}/100</b>`;
    }
    const praise = pick(['Excellent!', 'Great job!', 'Nicely done!', 'साधु! (Well done!)', 'Correct!']);
    foot = `<div class="foot ${ok ? 'ok' : 'bad'}"><div class="fb"><div class="icon">${ok ? '✔️' : '✖️'}</div><div>
      <h4>${ok ? praise : 'Correct answer:'}</h4><p>${detail || (ok ? 'All pairs matched.' : '')}</p></div></div>
      <button class="btn ${ok ? '' : 'red'}" data-act="cont">Continue</button></div>`;
  }

  return `<div class="lesson-top"><button class="x" data-act="quit" title="Quit lesson">✕</button>
      <div class="bar"><i style="width:${pct}%"></i></div>${hearts}</div>
    <div class="lesson-body">${body}</div>${foot}`;
}

function vJump() {
  const ti = jumpTarget;
  const units = skippedUnits(ti);
  const names = units.map((u) => u.title);
  return `<div class="center"><div class="hero">🚀</div>
    <h1 class="blue">Jump to Section ${sectionNo(ti)}?</h1>
    <p>Take a ${QUIZ_LEN}-question test on ${names.length > 3 ? `${names.length} units (${esc(names[0])} → ${esc(names[names.length - 1])})` : esc(names.join(', '))}.
      Score <b>${Math.round(PASS_MARK * 100)}% or higher</b> to unlock <b>${esc(COURSE[ti].section)}</b>.</p>
    <p class="small">No hearts are lost and wrong answers don't repeat, so give it your best shot.</p>
    <div class="stack"><button class="btn blue" data-act="quiz">Start test</button>
    <button class="btn ghost" data-act="home">Maybe later</button></div></div>`;
}

function vQuizResult() {
  const r = L.result;
  const ti = L.quiz;
  const need = Math.round(PASS_MARK * 100);
  return `<div class="center">
    <div class="hero">${r.passed ? '🚀' : '📚'}</div>
    <h1 class="${r.passed ? '' : 'red'}">${r.passed ? 'You passed!' : 'Not quite yet'}</h1>
    <p>${r.passed
      ? `Section ${sectionNo(ti)}: ${esc(COURSE[ti].section)} is unlocked. ${r.unlocked} unit${r.unlocked === 1 ? '' : 's'} marked complete.`
      : `You scored ${r.acc}%, and you need ${need}% to skip ahead. Keep learning, or try again.`}${r.goalHit ? ' · Daily goal reached! 🏆' : ''}</p>
    <div class="tiles3">
      <div class="tile3 ${r.passed ? 'g' : 'r'}"><b>Score</b><span>🎯 ${r.acc}%</span></div>
      <div class="tile3"><b>XP</b><span>⚡ ${r.xp}</span></div>
      <div class="tile3 o"><b>Correct</b><span>✅ ${L.correct}/${L.total}</span></div>
    </div>
    <div class="stack">${r.passed ? `<button class="btn" data-act="landed" data-u="${ti}">Go to Section ${sectionNo(ti)}</button>`
      : `<button class="btn blue" data-act="retry" data-u="${ti}">Try again</button><button class="btn ghost" data-act="home">Back to path</button>`}</div></div>`;
}

function vResult() {
  if (L.quiz !== null) return vQuizResult();
  const r = L.result;
  const u = COURSE[L.ui];
  return `<div class="center">
    <div class="hero">${r.levelUp && level(u) >= MAX_LEVEL ? '👑' : '🎉'}</div>
    <h1>${L.practice ? 'Practice complete!' : 'Lesson complete!'}</h1>
    <p>${L.practice ? '+1 heart restored ❤️' : r.levelUp ? `${esc(u.title)} reached level ${level(u)} of ${MAX_LEVEL}` : `${esc(u.title)} reviewed`}${r.goalHit ? ' · Daily goal reached! 🏆' : ''}</p>
    <div class="tiles3">
      <div class="tile3"><b>Total XP</b><span>⚡ ${r.xp}</span></div>
      <div class="tile3 g"><b>Accuracy</b><span>🎯 ${r.acc}%</span></div>
      <div class="tile3 o"><b>Streak</b><span>🔥 ${S.streak}</span></div>
    </div>
    <div class="stack"><button class="btn" data-act="home">Continue</button></div></div>`;
}

function vNoHearts() {
  const mins = Math.ceil((HEART_MS - (Date.now() - S.heartsTs)) / 60000);
  const canPractice = practicePool().length > 0;
  return `<div class="center"><div class="hero">💔</div><h1 class="red">You ran out of hearts</h1>
    <p>Your next heart refills in ${mins} min. Practice earns one back right away.</p>
    <div class="stack">${canPractice ? '<button class="btn blue" data-act="practice">Practice to earn a heart</button>' : ''}
    <button class="btn ghost" data-act="home">Back to path</button></div></div>`;
}

/* ---------------- Speak exercise: record, then Gemini checks it ---------------- */
const SPEAK = { key: false };
const speakAvailable = () => HAS_CHROME && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.MediaRecorder
  && SPEAK.key && !(S.noSpeakUntil > Date.now());
async function loadSpeakKey() {
  if (!HAS_CHROME) return;
  try { SPEAK.key = !!((await chrome.storage.local.get('ai')).ai || {}).geminiKey; } catch { SPEAK.key = false; }
}
if (HAS_CHROME) chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.ai) loadSpeakKey(); });

let REC = null; // the recording in progress
const MAX_REC_MS = { letters: 3000, words: 4000, sentences: 8000 };

async function micState() {
  try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch { return 'prompt'; }
}
// The side panel can't show Chrome's permission prompt, so the microphone is allowed once in a normal tab.
function openMicTab() {
  if (HAS_CHROME && chrome.tabs) chrome.tabs.create({ url: chrome.runtime.getURL('mic.html') });
  else window.open('mic.html');
  if (L) { L.rec = { ...L.rec, state: 'waitmic' }; render(); }
  watchMic();
}
async function watchMic() {
  try {
    const st = await navigator.permissions.query({ name: 'microphone' });
    st.onchange = () => { if (st.state === 'granted' && L && L.cur && L.cur.type === 'speak' && L.rec.state === 'waitmic') { L.rec = { ...L.rec, state: 'idle' }; render(); } };
  } catch { /* permissions API missing */ }
}

async function startRec() {
  const ex = L.cur;
  const state = await micState();
  if (state === 'prompt') return openMicTab();
  if (state === 'denied') { L.rec = { ...L.rec, state: 'nomic' }; return render(); }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    L.rec = { ...L.rec, state: e.name === 'NotAllowedError' ? 'nomic' : 'error', error: e.name === 'NotAllowedError' ? '' : `Microphone error: ${e.message}` };
    return render();
  }
  if (!L || L.cur !== ex) { stream.getTracks().forEach((t) => t.stop()); return; }
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (!rec.discard) finishRec(ex, new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
  };
  REC = { rec, timer: setTimeout(() => stopRec(), MAX_REC_MS[ex.it.unit.kind] || 5000) };
  rec.start();
  L.rec = { ...L.rec, state: 'recording', error: '' };
  render();
}
function stopRec(discard = false) {
  if (!REC) return;
  clearTimeout(REC.timer);
  REC.rec.discard = discard;
  if (REC.rec.state !== 'inactive') REC.rec.stop();
  REC = null;
  if (!discard && L) { L.rec = { ...L.rec, state: 'checking' }; render(); }
}

async function finishRec(ex, blob) {
  if (!L || L.cur !== ex) return;
  L.rec = { ...L.rec, state: 'checking' }; render();
  let out;
  try {
    const wav = await toWav16k(blob);
    if (wav.peak < 0.02 || wav.seconds < 0.25) {
      L.rec = { ...L.rec, state: 'error', error: 'I couldn’t hear anything. Check your microphone and speak a little louder.' };
      return render();
    }
    out = await chrome.runtime.sendMessage({
      type: 'assessSpeech', audio: wav.base64, mime: 'audio/wav',
      target: { sa: ex.it.sa, tr: ex.it.tr, en: ex.it.en || '', kind: ex.it.unit.kind },
    });
  } catch (e) { out = { ok: false, error: e.message }; }
  if (!L || L.cur !== ex) return;
  if (!out || !out.ok) {
    L.rec = { ...L.rec, state: 'error', error: out?.error || 'Your recording couldn’t be checked. Try again.', hint: out?.hint || '' };
    return render();
  }
  const r = out.result;
  const tries = L.rec.tries + 1;
  const passed = r.verdict === 'correct' || (r.verdict === 'close' && r.score >= 60);
  L.rec = { state: 'done', tries, result: r };
  if (passed) return grade(true);
  if (tries >= 3) return grade(false); // three tries, then it counts as a mistake
  render();
}

// Recorded audio (webm/opus) → 16 kHz mono 16-bit WAV, trimmed and normalised, as base64.
async function toWav16k(blob) {
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  let data = audio.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; }
  const thr = Math.max(0.01, peak * 0.06);
  let a = 0, b = data.length - 1;
  while (a < b && Math.abs(data[a]) < thr) a++;
  while (b > a && Math.abs(data[b]) < thr) b--;
  data = data.subarray(Math.max(0, a - 2400), Math.min(data.length, b + 4000));
  const gain = peak > 0 ? Math.min(6, 0.9 / peak) : 1;
  const bytes = new Uint8Array(44 + data.length * 2);
  const dv = new DataView(bytes.buffer);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) bytes[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 16000, true); dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i] * gain)) * 32767, true);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { base64: btoa(bin), peak, seconds: data.length / 16000 };
}

// "Can't speak now": no speaking exercises for 15 minutes, without losing a heart.
function skipSpeaking() {
  stopRec(true);
  S.noSpeakUntil = Date.now() + 15 * 60 * 1000;
  Store.save();
  L.queue = L.queue.map((x) => (x.type === 'speak' ? makeEx('speak', x.it) : x));
  L.total = Math.max(1, L.total - 1);
  nextEx();
}

function vSpeak(ex, spk, locked) {
  const r = L.rec || { state: 'idle', tries: 0 };
  const sent = ex.it.unit.kind === 'sentences';
  const left = 3 - r.tries;
  let panel = '';
  if (r.state === 'recording') panel = `<button class="mic on" data-act="rec" title="Stop">⏹</button><div class="mic-label">Listening… tap to stop</div>`;
  else if (r.state === 'checking') panel = `<div class="mic busy"><span class="spin"></span></div><div class="mic-label">Checking your pronunciation…</div>`;
  else if (r.state === 'waitmic') panel = `<div class="speak-msg">Allow the microphone in the tab that just opened, then come back here.</div><button class="mini" data-act="micAllow">Open that tab again</button>`;
  else if (r.state === 'nomic') panel = `<div class="speak-msg bad">The microphone is blocked for Sanskritam. Allow it in Chrome’s settings (chrome://settings/content/microphone), then try again.</div><button class="mic" data-act="rec">🎤</button>`;
  else {
    let card = '';
    if (r.state === 'error') card = `<div class="speak-msg bad">${esc(r.error)}${r.hint ? `<br><small>${esc(r.hint)}</small>` : ''}</div>`;
    if (r.state === 'done' && r.result) {
      const x = r.result;
      card = `<div class="pron ${x.verdict}">
        <div class="pron-head"><span class="pron-score"><b>${x.score}</b>/100</span><span class="pron-bar"><i style="width:${x.score}%"></i></span></div>
        <div class="pron-heard">I heard: <span class="deva">${esc(x.heard || '—')}</span>${x.heard_tr ? ` <i>${esc(x.heard_tr)}</i>` : ''}</div>
        ${x.words.length > 1 ? `<div class="pron-words">${x.words.map((w) => `<span class="pw ${w.ok ? 'ok' : 'no'}"><span class="deva">${esc(w.target)}</span>${w.ok ? '' : ` → <span class="deva">${esc(w.heard || '?')}</span>`}</span>`).join('')}</div>` : ''}
        <div class="pron-tip">💡 ${esc(x.tip)}</div></div>`;
    }
    const again = r.state === 'done' || r.state === 'error';
    panel = `${card}${locked ? '' : `<button class="mic" data-act="rec" title="Record">🎤</button>
      <div class="mic-label">${again ? (r.state === 'done' ? `Try again · ${left} ${left === 1 ? 'try' : 'tries'} left` : 'Try again') : 'Tap, then say it'}</div>`}`;
  }
  return `<div class="prompt">Say this out loud</div>
    <div class="qcard">${spk(ex.it.sa)}<span class="deva ${sent || ex.it.sa.length > 6 ? 'mid' : 'big'}">${esc(ex.it.sa)}<span class="sub">${esc(ex.it.tr)}${ex.it.en ? ` · ${esc(ex.it.en)}` : ''}</span></span></div>
    <div class="speak-area">${panel}</div>
    ${locked ? '' : '<div class="speak-skip"><button class="link" data-act="skipSpeak">Can’t speak now</button></div>'}`;
}

/* ---------------- events ---------------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act !== 'reset') resetArmed = false;
  switch (act) {
    case 'nav': view = el.dataset.v; openUnit = null; justUnlocked = null; render(); break;
    case 'unit': { const i = +el.dataset.u; openUnit = openUnit === i ? null : i; justUnlocked = null; render(); break; }
    case 'landed': { const ti = +el.dataset.u; L = null; view = 'learn'; openUnit = ti; justUnlocked = ti; scrollTo = ti; render(); break; }
    case 'rate': S.speechRate = +el.dataset.r; Store.save(); render(); speak('नमस्ते'); break;
    case 'start': openUnit = null; startLesson(+el.dataset.u); break;
    case 'practice': startLesson(null, true); break;
    case 'jump': jumpTarget = +el.dataset.u; openUnit = null; view = 'jump'; render(); break;
    case 'quiz': startQuiz(jumpTarget); break;
    case 'retry': startQuiz(+el.dataset.u); break;
    case 'home': L = null; view = 'learn'; render(); break;
    case 'quit': stopRec(true); L = null; view = 'learn'; Store.save(); render(); break;
    case 'rec': if (L && L.phase === 'answer') (REC ? stopRec() : startRec()); break;
    case 'micAllow': openMicTab(); break;
    case 'skipSpeak': skipSpeaking(); break;
    case 'say': speak(el.dataset.t, el.dataset.slow === '1'); break;
    case 'opt': if (L.phase === 'answer') { L.sel = L.cur.options[+el.dataset.i]; render(); if (L.cur.type !== 'listen') speakIfDeva(L.sel); } break;
    case 'check': check(); break;
    case 'cont': cont(); break;
    case 'tile': if (L.phase === 'answer') { L.tiles.push(+el.dataset.id); render(); } break;
    case 'undo': if (L.phase === 'answer' && L.tiles.length) { L.tiles.pop(); render(); } break;
    case 'clear': if (L.phase === 'answer' && L.tiles.length) { L.tiles = []; render(); } break;
    case 'untile': if (L.phase === 'answer') { L.tiles = L.tiles.filter((id) => id !== +el.dataset.id); render(); } break;
    case 'm': matchTap(el.dataset.s, el.dataset.k); break;
    case 'goal': S.dailyGoal = +el.dataset.g; Store.save(); render(); break;
    case 'toggle': S[el.dataset.k] = !S[el.dataset.k]; Store.save(); render(); break;
    case 'reset':
      if (!resetArmed) { resetArmed = true; render(); break; }
      resetArmed = false; S = defaults(); Store.save(); view = 'learn'; render(); break;
  }
});

function speakIfDeva(t) { if (/[ऀ-ॿ]/.test(t)) speak(t); }

function matchTap(side, key) {
  if (L.phase !== 'answer' || L.matched.includes(key)) return;
  L.mBad = null;
  if (side === 'l') speak(byKey[key].sa);
  if (!L.mSel || L.mSel.side === side) { L.mSel = { side, key }; return render(); }
  if (L.mSel.key === key) {
    L.matched.push(key); L.mSel = null;
    tones([700], 0.06);
    if (L.matched.length === L.cur.items.length) return grade(true);
  } else {
    L.mBad = ['l' + (side === 'l' ? key : L.mSel.key), 'r' + (side === 'r' ? key : L.mSel.key)];
    L.mSel = null;
    tones([200], 0.12);
    setTimeout(() => { if (L && L.mBad) { L.mBad = null; render(); } }, 450);
  }
  render();
}

document.addEventListener('change', (e) => {
  if (e.target.dataset.ch === 'voice') {
    S.voiceName = e.target.value; pickVoice(); Store.save(); speak('नमस्ते। संस्कृतं पठामः।');
  }
});

document.addEventListener('input', (e) => {
  if (e.target.classList.contains('type-in') && L) {
    L.typed = e.target.value;
    const b = document.querySelector('[data-act="check"]');
    if (b) b.disabled = !canCheck();
  }
});

document.addEventListener('keydown', (e) => {
  if (view !== 'lesson' || !L) return;
  if (e.key === 'Backspace' && L.phase === 'answer' && L.cur.type.startsWith('build') && L.tiles.length) {
    e.preventDefault(); L.tiles.pop(); render(); return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (L.phase === 'answer') check(); else cont();
    return;
  }
  if (L.phase === 'answer' && L.cur.options && /^[1-9]$/.test(e.key) && document.activeElement.tagName !== 'TEXTAREA') {
    const o = L.cur.options[+e.key - 1];
    if (o !== undefined) { L.sel = o; render(); if (L.cur.type !== 'listen') speakIfDeva(o); }
  }
});

/* ---------------- boot ---------------- */
// Inside the side panel's Learn tab, the course fills the panel instead of a fixed popup size.
if (window.top !== window) document.documentElement.classList.add('embedded');
(async () => {
  S = await Store.load();
  await loadSpeakKey();
  pickVoice();
  tickState();
  render();
})();
