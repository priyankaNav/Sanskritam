// Sanskritam site.
// When the extension is live, paste its Chrome Web Store address here; every "Add to Chrome" button uses it.
// Until then the buttons point to the GitHub repository.
const STORE_URL = ''; // e.g. 'https://chromewebstore.google.com/detail/sanskritam/<extension-id>'

if (STORE_URL) document.querySelectorAll('[data-store]').forEach((a) => { a.href = STORE_URL; });

// The replica in the hero: tap the sentence, the side panel opens, tap 🔊 or a word to hear it.
const tryBox = document.querySelector('.try');
const sel = document.getElementById('sel');
const panel = document.getElementById('panel');
const hint = document.getElementById('hint');
if (tryBox && sel && panel) {
  // Show the संस्कृतम् button just under the end of the highlighted sentence, as the extension does.
  const pill = document.getElementById('pill');
  const page = sel.closest('.page');
  const place = () => {
    const rects = sel.getClientRects(); if (!rects.length) return;
    const end = rects[rects.length - 1], box = page.getBoundingClientRect();
    const left = Math.min(end.right - box.left - 24, box.width - pill.offsetWidth - 12);
    pill.style.left = `${Math.max(12, left)}px`;
    pill.style.top = `${end.bottom - box.top + 8}px`;
  };
  place();
  addEventListener('resize', place);
  document.fonts?.ready.then(place);
  tryBox.classList.add('ready');
  const toggle = () => {
    const open = panel.hidden;
    panel.hidden = !open;
    tryBox.classList.toggle('open', open);
    sel.setAttribute('aria-expanded', String(open));
    hint.textContent = open ? 'Tap the speaker or any word to hear it.' : 'Tap the highlighted sentence.';
    if (!open) stop();
    requestAnimationFrame(place);
  };
  sel.addEventListener('click', toggle);
  pill.addEventListener('click', () => { if (panel.hidden) toggle(); });
  sel.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
}

// One clip at a time; tapping the playing one again stops it.
let audio = null, btn = null;
function stop() {
  if (audio) { audio.pause(); audio = null; }
  if (btn) { btn.classList.remove('playing'); btn.removeAttribute('aria-pressed'); btn = null; }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-audio]');
  if (!b) return;
  if (btn === b) { stop(); return; }
  stop();
  audio = new Audio(b.dataset.audio);
  btn = b;
  b.classList.add('playing'); b.setAttribute('aria-pressed', 'true');
  const mine = audio;
  audio.addEventListener('ended', () => { if (audio === mine) stop(); });
  audio.play().catch(() => { if (audio === mine) stop(); });
});

// The top bar gets a rule and a whisper shadow once the page scrolls.
const topBar = document.getElementById('top');
if (topBar) {
  const onScroll = () => topBar.classList.toggle('scrolled', scrollY > 8);
  onScroll();
  addEventListener('scroll', onScroll, { passive: true });
}
