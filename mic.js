'use strict';
// Opened from a Speak exercise: the side panel can't show Chrome's permission prompt, so it is asked for here, once.
const msg = document.getElementById('msg');
const btn = document.getElementById('allow');
async function ask() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    msg.className = 'ok';
    msg.textContent = 'Done! You can go back to your lesson. This tab will close.';
    btn.hidden = true;
    setTimeout(() => window.close(), 1500);
  } catch (e) {
    msg.className = 'bad';
    msg.textContent = e.name === 'NotAllowedError'
      ? 'The microphone was blocked. Click the icon at the right of the address bar to allow it, or open chrome://settings/content/microphone.'
      : `Couldn't use the microphone: ${e.message}`;
  }
}
btn.addEventListener('click', ask);
ask();
