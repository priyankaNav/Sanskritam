// Sarvam AI voice: Instant Voice Cloning, so every translation can be read aloud in the learner's own voice.
// No chrome.* calls here, so the extension and the self-test run the same code.
// Docs: https://docs.sarvam.ai/api/api-guides-tutorials/voice-cloning/overview

export const VOICE_DEFAULTS = {
  sarvamKey: '',
  sarvamBase: 'https://api.sarvam.ai',
  voiceId: '',        // set after the voice is created
  voiceName: '',
  language: 'hi-IN',  // Sarvam has no Sanskrit code; Devanagari is read with Hindi text normalisation
  autoRead: true,     // read every translation aloud once a voice exists
};

// About 12-15 seconds read aloud: the reference clip for the cloned voice.
export const CLONE_PASSAGE = 'नमस्ते। आज हम संस्कृत पढ़ेंगे। संस्कृत भारत की सबसे पुरानी भाषाओं में से एक है, और इसके शब्द बहुत सुंदर लगते हैं। धीरे-धीरे पढ़िए, और हर शब्द साफ़ बोलिए। सत्यमेव जयते।';

export const MAX_TEXT = 1000;       // characters per /voices/clone request
export const MAX_CLIP_SECONDS = 15; // Sarvam recommends a 10-15 s reference clip

async function sarvamError(res) {
  let body = '';
  try { body = await res.text(); } catch { /* ignore */ }
  let msg = body;
  try { const j = JSON.parse(body); msg = j.error?.message || j.detail?.message || (typeof j.detail === 'string' ? j.detail : '') || j.message || body; } catch { /* not JSON */ }
  const e = new Error(`Sarvam HTTP ${res.status}: ${String(msg).slice(0, 300)}`);
  e.status = res.status;
  if (res.status === 401 || res.status === 403) e.hint = 'Your Sarvam API key looks invalid. Get one at indus.sarvam.ai (the Sarvam developer dashboard), and paste it in Settings → Voice.';
  else if (res.status === 429) e.hint = 'Sarvam rate limit or credit limit reached. Wait a minute, or check your plan at indus.sarvam.ai.';
  else if (res.status === 404 && /voice/i.test(msg)) e.hint = 'That voice no longer exists. Create your voice again in Settings → Voice.';
  return e;
}

const need = (cfg) => {
  if (!cfg.sarvamKey) { const e = new Error('No Sarvam API key set.'); e.hint = 'Add your Sarvam API key in Settings → Voice.'; throw e; }
};
const url = (cfg, p) => `${(cfg.sarvamBase || VOICE_DEFAULTS.sarvamBase).replace(/\/$/, '')}${p}`;

// Saves a cloned voice from a WAV clip. Returns { voiceId, referenceText }.
export async function createVoice(cfgIn, { wav, name = 'My voice' }) {
  const cfg = { ...VOICE_DEFAULTS, ...cfgIn };
  need(cfg);
  const form = new FormData();
  form.append('name', name);
  form.append('language', cfg.language);
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'reference.wav');
  const res = await fetch(url(cfg, '/voices/create'), { method: 'POST', headers: { 'api-subscription-key': cfg.sarvamKey }, body: form });
  if (!res.ok) throw await sarvamError(res);
  const j = await res.json();
  const d = j.data || j;
  if (!d.voice_id) throw new Error('Sarvam did not return a voice_id.');
  return { voiceId: d.voice_id, referenceText: d.reference_text || '' };
}

// Speaks text in the saved voice. Returns { audio: base64, mime }.
export async function speakCloned(cfgIn, text, { signal } = {}) {
  const cfg = { ...VOICE_DEFAULTS, ...cfgIn };
  need(cfg);
  if (!cfg.voiceId) { const e = new Error('No cloned voice yet.'); e.hint = 'Create your voice in Settings → Voice.'; throw e; }
  const form = new FormData();
  form.append('voice_id', cfg.voiceId);
  form.append('text', String(text).trim().slice(0, MAX_TEXT));
  form.append('language_code', cfg.language);
  const res = await fetch(url(cfg, '/voices/clone'), { method: 'POST', signal, headers: { 'api-subscription-key': cfg.sarvamKey }, body: form });
  if (!res.ok) throw await sarvamError(res);
  const j = await res.json();
  const audio = j.audio_b64 || j.audio || (Array.isArray(j.audios) ? j.audios.join('') : '');
  if (!audio) throw new Error('Sarvam returned no audio.');
  return { audio, mime: 'audio/wav', requestId: j.request_id || '' };
}

export async function deleteVoice(cfgIn) {
  const cfg = { ...VOICE_DEFAULTS, ...cfgIn };
  need(cfg);
  if (!cfg.voiceId) return;
  const res = await fetch(url(cfg, `/voices/delete/${encodeURIComponent(cfg.voiceId)}`), { method: 'DELETE', headers: { 'api-subscription-key': cfg.sarvamKey } });
  if (!res.ok && res.status !== 404) throw await sarvamError(res);
}
