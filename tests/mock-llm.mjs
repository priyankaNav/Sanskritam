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
export function startMock(port = 0) {
  return new Promise((resolve) => {
  const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const j = body ? JSON.parse(body) : {};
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
