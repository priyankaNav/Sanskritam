#!/usr/bin/env node
// `npm run narrate`: speaks the demo video's narration (narration/lines.json) in your Sarvam cloned voice
// and saves one audio file per line in narration/audio/. Needs SARVAM_API_KEY in .env.
// Options: --voice-id <id>   use this voice (otherwise SARVAM_VOICE_ID, or your saved "Sanskritam" voice)
//          --lang <code>     language, default en-IN      --only <id,id>   just these lines
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../bench/lib.mjs';
import { speakCloned, VOICE_DEFAULTS } from '../voice.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : ''; };
await loadEnv();

const key = process.env.SARVAM_API_KEY || '';
const base = process.env.SARVAM_BASE || VOICE_DEFAULTS.sarvamBase;
if (!key) {
  console.error('Add your Sarvam API key to .env first:\n  SARVAM_API_KEY=your-key   (the same key you pasted in Settings → Voice)');
  process.exit(1);
}

// Find the voice: --voice-id, SARVAM_VOICE_ID, or the voice the extension created ("Sanskritam - my voice").
let voiceId = arg('voice-id') || process.env.SARVAM_VOICE_ID || '';
if (!voiceId) {
  const res = await fetch(`${base.replace(/\/$/, '')}/voices`, { headers: { 'api-subscription-key': key } });
  if (!res.ok) { console.error(`Couldn't list your Sarvam voices (HTTP ${res.status}). Pass --voice-id <id> or set SARVAM_VOICE_ID in .env.`); process.exit(1); }
  const j = await res.json();
  const list = j.voices || j.data?.voices || (Array.isArray(j.data) ? j.data : []) || [];
  const pick = list.find((v) => /sanskritam/i.test(v.name || '')) || list[0];
  if (!pick) { console.error('No cloned voice found in your Sarvam account. Create one in the extension: Settings → Voice.'); process.exit(1); }
  voiceId = pick.voice_id || pick.id;
  console.log(`Using voice "${pick.name || voiceId}" (${voiceId})`);
}

const spec = JSON.parse(await readFile(path.join(ROOT, 'narration', 'lines.json'), 'utf8'));
const language = arg('lang') || spec.language || 'en-IN';
const only = arg('only') ? arg('only').split(',') : null;
const outDir = path.join(ROOT, 'narration', 'audio');
await mkdir(outDir, { recursive: true });

const ext = (b) => (b.subarray(0, 4).toString() === 'RIFF' ? 'wav' : b.subarray(0, 3).toString() === 'ID3' || b[0] === 0xff ? 'mp3' : b.subarray(0, 4).toString() === 'OggS' ? 'ogg' : 'bin');
let ok = 0;
for (const line of spec.lines) {
  if (only && !only.includes(line.id)) continue;
  try {
    const out = await speakCloned({ sarvamKey: key, sarvamBase: base, voiceId, language }, line.text);
    const buf = Buffer.from(out.audio, 'base64');
    const file = path.join(outDir, `${line.id}.${ext(buf)}`);
    await writeFile(file, buf);
    ok++;
    console.log(`✓ ${line.id}  ${(buf.length / 1024).toFixed(0)} KB  "${line.text.slice(0, 50)}${line.text.length > 50 ? '…' : ''}"`);
  } catch (e) {
    console.error(`✕ ${line.id}: ${e.message}${e.hint ? `\n  ${e.hint}` : ''}`);
  }
}
console.log(`\n${ok} file(s) in narration/audio/. Tell Claude when they're ready to put in the video.`);
