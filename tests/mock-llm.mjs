// Mock Gemini + Ollama server used by `npm test` (no API key or local model needed).
// Its first reply for sentences containing "boy" is deliberately invalid, to exercise the retry.
import http from 'node:http';
const log = [];
const GOOD = (text) => {
  const t = text.toLowerCase();
  if (t.includes('yoga')) return { draft: 'योगः योगसानि च स्वास्थ्यं वर्धयन्ति।', corrections: [{ from: 'योगसानि', to: 'योगासनानि', reason: 'yoga + āsana → yogāsana (vowel sandhi); neuter plural yogāsanāni' }, { from: 'योगः योगासनानि', to: 'योगासनानि', reason: 'avoid repeating "yoga"' }], sanskrit: 'योगासनानि स्वास्थ्यं वर्धयन्ति।', transliteration: 'yogāsanāni svāsthyaṃ vardhayanti', literal: 'yoga-postures health increase', words: [{ sa: 'योगासनानि', tr: 'yogāsanāni', en: 'yoga postures (nom. pl.)' }, { sa: 'स्वास्थ्यं', tr: 'svāsthyaṃ', en: 'health (acc.)' }, { sa: 'वर्धयन्ति', tr: 'vardhayanti', en: 'they increase' }] };
  if (t.includes('boy')) return { draft: 'बालकः प्रतिदिनं प्रातः जलं पिबति।', corrections: [], sanskrit: 'बालकः प्रतिदिनं प्रातः जलं पिबति।', transliteration: 'bālakaḥ pratidinaṃ prātaḥ jalaṃ pibati', literal: 'boy every-day in-the-morning water drinks', words: [{ sa: 'बालकः', tr: 'bālakaḥ', en: 'boy (nom.)' }, { sa: 'जलं', tr: 'jalaṃ', en: 'water (acc.)' }, { sa: 'पिबति', tr: 'pibati', en: 'drinks' }], notes: 'Sanskrit word order is flexible; the verb usually comes last.' };
  return { draft: 'सत्यमेव जयते।', corrections: [], sanskrit: 'सत्यमेव जयते।', transliteration: 'satyam eva jayate', literal: 'truth alone triumphs', words: [{ sa: 'सत्यम्', tr: 'satyam', en: 'truth' }, { sa: 'एव', tr: 'eva', en: 'alone' }, { sa: 'जयते', tr: 'jayate', en: 'triumphs' }] };
};
const BAD = { draft: 'बालकः जलं पिबति', corrections: [], sanskrit: 'baalakah jalam pibati', transliteration: 'bālakaḥ jalaṃ pibati', literal: 'boy water drinks', words: [{ sa: 'बालकः', tr: 'bālakaḥ', en: 'boy' }] };
export const requests = [];
const busy = {};
function reply(msgs, schemaProps) {
  const first = msgs.filter((m) => m.role === 'user').length === 1;
  const text = msgs.find((m) => m.role === 'user').text;
  requests.push({ msgs, schemaProps });
  // Like a real schema-constrained model, it follows whatever schema it was given.
  if (schemaProps.includes('translation')) return JSON.stringify({ translation: 'baalakah jalam pibati', language: 'Sanskrit' });
  const obj = first && /boy/i.test(text) ? { ...BAD } : GOOD(text);
  for (const k of schemaProps) if (!(k in obj)) obj[k] = 'नमूना उत्तरम्'; // fill fields added by a custom schema
  return JSON.stringify(obj);
}
const chunks = (s) => s.match(/[\s\S]{1,12}/g);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A real, playable WAV (a soft 440 Hz tone), so the side panel can play the mock's audio.
function toneWav(seconds, rate = 16000) {
  const n = Math.round(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 6000), 44 + i * 2);
  return b;
}
export function startMock(port = 0) {
  return new Promise((resolve) => {
  const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  let j = {}; try { j = body ? JSON.parse(body) : {}; } catch { /* multipart form (Sarvam) */ }
  log.push({ url: req.url, origin: req.headers.origin });
  if (req.url === '/__log') { res.end(JSON.stringify({ log, requests: requests.map((r) => r.msgs[0].text) })); return; }
  if (req.url === '/api/version') { res.end('{"version":"0.12.3"}'); return; }
  if (req.url.startsWith('/v1beta/models')) {
    const ok = req.headers['x-goog-api-key'] === 'test-key';
    if (req.method === 'GET') {
      if (!ok) { res.writeHead(400); res.end('{"error":{"message":"API key not valid."}}'); return; }
      if (req.url.startsWith('/v1beta/models?')) { res.end(JSON.stringify({ models: [{ name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'] }] })); return; }
      if (req.url === '/v1beta/models/gemini-3.1-flash-lite') { res.end('{"displayName":"Gemini 3.1 Flash-Lite"}'); return; }
      res.writeHead(404); res.end('{"error":{"message":"model not found"}}'); return;
    }
  }
  if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.2:3b' }] })); return; }
  if (req.url === '/api/chat') {
    const msgs = j.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, text: m.content }));
    // No "format" = prompt-only mode: answer in a ```json fence, as unconstrained models often do.
    const text = j.format ? reply(msgs, Object.keys(j.format.properties || {})) : '```json\n' + reply(msgs, []) + '\n```';
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    for (const c of chunks(text)) { res.write(JSON.stringify({ message: { role: 'assistant', content: c }, done: false }) + '\n'); await sleep(25); }
    res.end(JSON.stringify({ done: true, prompt_eval_count: 210, eval_count: 95 }) + '\n'); return;
  }
  // Sarvam AI voice cloning (multipart form bodies).
  if (req.url === '/voices' && req.method === 'GET') {
    if (req.headers['api-subscription-key'] !== 'sarvam-test') { res.writeHead(403); res.end('{"error":{"message":"Invalid API key"}}'); return; }
    res.end(JSON.stringify({ voices: [{ voice_id: 'voice_mock_1', name: 'Sanskritam - my voice' }] })); return;
  }
  if (req.url === '/voices/create' || req.url === '/voices/clone' || req.url.startsWith('/voices/delete/')) {
    if (req.headers['api-subscription-key'] !== 'sarvam-test') { res.writeHead(403); res.end('{"error":{"message":"Invalid API key"}}'); return; }
    if (req.url.startsWith('/voices/delete/')) { res.end('{"ok":true}'); return; }
    const field = (name) => (new RegExp(`name="${name}"[^\\r\\n]*\\r\\n(?:[^\\r\\n]+\\r\\n)*\\r\\n([\\s\\S]*?)\\r\\n--`).exec(body) || [])[1];
    if (req.url === '/voices/create') {
      if (!/name="file"; filename="reference\.wav"/.test(body) || !body.includes('RIFF') || !field('name')) { res.writeHead(400); res.end('{"error":{"message":"file and name are required"}}'); return; }
      res.end(JSON.stringify({ data: { voice_id: 'voice_mock_1', reference_text: 'नमस्ते। आज हम संस्कृत पढ़ेंगे।' } })); return;
    }
    const vid = field('voice_id'), text = field('text');
    if (vid !== 'voice_mock_1') { res.writeHead(404); res.end('{"error":{"message":"voice not found"}}'); return; }
    if (!text) { res.writeHead(400); res.end('{"error":{"message":"text is required"}}'); return; }
    requests.push({ msgs: [{ role: 'user', text: `SARVAM ${field('language_code')} ${text}` }] });
    await sleep(+(process.env.MOCK_SARVAM_DELAY_MS || 0)); // network latency, for UI tests
    res.end(JSON.stringify({ request_id: 'req_1', audio: toneWav(2.5).toString('base64') })); return;
  }
  // Speak exercise: non-streaming generateContent with an audio part. The audio data picks the answer:
  // "BADPRON" → the first reply breaks a rule (verdict/score mismatch), the retry is fine; "CLOSE" → a near miss.
  const pm = req.url.match(/^\/v1beta\/models\/([^:]+):generateContent$/);
  if (pm) {
    if (req.headers['x-goog-api-key'] !== 'test-key') { res.writeHead(400); res.end('{"error":{"message":"API key not valid."}}'); return; }
    const parts = j.contents[0].parts;
    const audio = parts.find((x) => x.inline_data)?.inline_data;
    const gc = j.generationConfig || {};
    if (!audio || gc.responseSchema?.properties?.score?.type !== 'INTEGER') { res.writeHead(400); res.end('{"error":{"message":"bad pronunciation request"}}'); return; }
    const target = (/Target \w+: (.+?) \(/.exec(parts[0].text) || [])[1] || '';
    const marker = Buffer.from(audio.data, 'base64').toString();
    const words = target.split(/\s+/).filter(Boolean).map((w) => ({ target: w, heard: w, ok: true }));
    let obj = { heard: target, heard_tr: 'mock', score: 92, verdict: 'correct', words, tip: 'Clear vowels, well done.' };
    if (marker === 'CLOSE') obj = { ...obj, score: 55, verdict: 'close', words: words.map((w, i) => (i ? w : { ...w, heard: 'नमसते', ok: false })), tip: 'Make the s in namaste a bit longer.' };
    if (marker === 'BADPRON' && j.contents.length === 1) obj = { ...obj, score: 30 };
    requests.push({ msgs: [{ role: 'user', text: parts[0].text }] });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 320, candidatesTokenCount: 60 } }));
    return;
  }
  const m = req.url.match(/^\/v1beta\/models\/([^:]+):streamGenerateContent\?alt=sse$/);
  if (m) {
    if (req.headers['x-goog-api-key'] !== 'test-key') { res.writeHead(400); res.end('{"error":{"message":"API key not valid. Please pass a valid API key."}}'); return; }
    const gc = j.generationConfig || {};
    const promptOnly = !gc.responseSchema;
    if (!promptOnly && (gc.responseMimeType !== 'application/json' || gc.responseSchema.type !== 'OBJECT')) { res.writeHead(400); res.end('{"error":{"message":"bad generationConfig"}}'); return; }
    const msgs = j.contents.map((c) => ({ role: c.role === 'model' ? 'assistant' : 'user', text: c.parts[0].text }));
    // Simulate Google's "high demand" 503: "BUSY" in the text fails twice then works; "ALWAYSBUSY" always fails.
    const first = msgs[0].text;
    if (/BUSY/.test(first)) {
      busy[first] = (busy[first] || 0) + 1;
      if (/ALWAYSBUSY/.test(first) || busy[first] <= 2) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end('{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}');
        return;
      }
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const cs = chunks(promptOnly ? '```json\n' + reply(msgs, []) + '\n```' : reply(msgs, Object.keys(gc.responseSchema.properties || {})));
    for (const [i, c] of cs.entries()) {
      const ev = { candidates: [{ content: { role: 'model', parts: [{ text: c }] }, ...(i === cs.length - 1 ? { finishReason: 'STOP' } : {}) }] };
      if (i === cs.length - 1) ev.usageMetadata = { promptTokenCount: 230, candidatesTokenCount: 88 };
      res.write(`data: ${JSON.stringify(ev)}\r\n\r\n`); await sleep(25);
    }
    res.end(); return;
  }
  res.writeHead(404); res.end('{"error":"not found"}');
  });
  server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startMock(+(process.argv[2] || 11434)).then(({ url }) => console.log('mock on', url));
}
