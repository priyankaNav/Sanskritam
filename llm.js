// Shared LLM layer for the "translate selection to Sanskrit" feature.
// Plain ES module with no chrome.* calls, so the extension's service worker
// and the Node benchmark (bench/run.mjs) run exactly the same code.

/* ------------------------------------------------------------------ */
/* Output schema                                                       */
/* ------------------------------------------------------------------ */
// Proofreading happens inside the same reply: the model writes a "draft", lists "corrections",
// and only then the final "sanskrit". Order matters: corrections come before the final answer,
// so the model really checks its draft instead of justifying a finished answer.
export const SCHEMA = {
  type: 'object',
  properties: {
    draft: { type: 'string', minLength: 1, description: 'First attempt at the translation, in Devanagari.' },
    corrections: {
      type: 'array', maxItems: 10,
      description: 'Proofreading of the draft: every fix to spelling, sandhi, compounds, case endings, verb forms or needless repetition. Empty if the draft is already correct.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', minLength: 1, description: 'The wrong form, as in the draft' },
          to: { type: 'string', minLength: 1, description: 'The corrected form' },
          reason: { type: 'string', minLength: 1, description: 'Short reason, e.g. "yoga + āsana → yogāsana (vowel sandhi)"' },
        },
        required: ['from', 'to', 'reason'],
      },
    },
    sanskrit: { type: 'string', minLength: 1, description: 'The final, corrected translation in classical Sanskrit, written in Devanagari script (the draft with all corrections applied).' },
    transliteration: { type: 'string', minLength: 1, description: 'The same Sanskrit in IAST romanization (ā, ī, ṛ, ṃ, ḥ, ś, ṣ …).' },
    literal: { type: 'string', minLength: 1, description: 'A word-for-word English back-translation of the Sanskrit.' },
    words: {
      type: 'array', minItems: 1, maxItems: 16,
      description: 'The main Sanskrit words of the translation, in order.',
      items: {
        type: 'object',
        properties: {
          sa: { type: 'string', minLength: 1, description: 'Word in Devanagari' },
          tr: { type: 'string', minLength: 1, description: 'Word in IAST' },
          en: { type: 'string', minLength: 1, description: 'English meaning, with case/person if useful' },
        },
        required: ['sa', 'tr', 'en'],
      },
    },
    notes: { type: 'string', description: 'Optional: one short note on grammar or word choice.' },
  },
  required: ['draft', 'corrections', 'sanskrit', 'transliteration', 'literal', 'words'],
};

// Deliberately WRONG schema, used only by the "fail validation once" demo:
// it asks for a romanized "translation" and none of the required fields, so the
// model's own (schema-following) reply fails validation, and the retry has to fix it.
export const WRONG_SCHEMA = {
  type: 'object',
  properties: {
    translation: { type: 'string', description: 'The translation written in Latin letters (romanized), not Devanagari.' },
    language: { type: 'string', description: 'Name of the target language.' },
  },
  required: ['translation', 'language'],
};

export const MAX_INPUT = 600; // characters of selected text sent to the model

export const SYSTEM_PROMPT = `You are a careful translator into classical Sanskrit (saṃskṛtam).
Translate the user's text into simple, grammatical Sanskrit written in Devanagari script.
- Use correct case endings, verb forms and sandhi suitable for a learner (prefer light sandhi; keep words separable).
- Keep proper names, but give them Sanskrit endings (e.g. रामः).
- If a modern word has no classical equivalent, use the accepted modern Sanskrit coinage, or a clear descriptive phrase.
- If the text is already Sanskrit, return it unchanged and say so in "notes".
- Avoid repeating a word when Sanskrit would say it once (use a compound or a pronoun instead).

Proofread before you answer, inside the JSON:
1. "draft": write a first translation.
2. "corrections": check the draft word by word: spelling, sandhi, compounds (for example yoga + āsana → yogāsana, plural yogāsanāni), case endings, verb forms and needless repetition. List each fix as {from, to, reason}. Use [] if the draft is already correct.
3. "sanskrit": the final translation, with every correction applied. "transliteration", "literal" and "words" must describe this final version.

Reply with a single JSON object only, matching the given schema. No markdown, no extra text.`;

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */
const DEVANAGARI = /[ऀ-ॿ]/;

// Minimal JSON Schema validator (the subset SCHEMA uses).
export function validateSchema(value, schema, path = '$') {
  const errs = [];
  const t = schema.type;
  const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (t === 'integer') { if (!Number.isInteger(value)) return [`${path}: expected integer, got ${actual}`]; }
  else if (t && actual !== t) return [`${path}: expected ${t}, got ${actual}`];
  if (schema.enum && !schema.enum.includes(value)) errs.push(`${path}: must be one of ${schema.enum.map((x) => JSON.stringify(x)).join(', ')}`);
  if (t === 'string') {
    if (schema.minLength && value.trim().length < schema.minLength) errs.push(`${path}: must not be empty`);
  } else if (t === 'array') {
    if (schema.minItems && value.length < schema.minItems) errs.push(`${path}: needs at least ${schema.minItems} item(s)`);
    if (schema.maxItems && value.length > schema.maxItems) errs.push(`${path}: at most ${schema.maxItems} items allowed`);
    if (schema.items) value.forEach((v, i) => errs.push(...validateSchema(v, schema.items, `${path}[${i}]`)));
  } else if (t === 'object') {
    for (const k of schema.required || []) if (!(k in value)) errs.push(`${path}.${k}: required field is missing`);
    for (const [k, sub] of Object.entries(schema.properties || {})) {
      if (k in value) errs.push(...validateSchema(value[k], sub, `${path}.${k}`));
    }
  }
  return errs;
}

// Schema check plus content checks a schema can't express (only for the standard fields that exist).
export function validateTranslation(obj, schema = SCHEMA) {
  const errs = validateSchema(obj, schema);
  if (errs.length) return errs;
  if (typeof obj.sanskrit === 'string' && !DEVANAGARI.test(obj.sanskrit)) errs.push('$.sanskrit: must be written in Devanagari script, not romanized');
  if (typeof obj.draft === 'string' && !DEVANAGARI.test(obj.draft)) errs.push('$.draft: must be written in Devanagari script, not romanized');
  if (typeof obj.transliteration === 'string' && DEVANAGARI.test(obj.transliteration)) errs.push('$.transliteration: must be IAST (Latin letters), not Devanagari');
  if (Array.isArray(obj.words)) obj.words.forEach((w, i) => { if (w && typeof w.sa === 'string' && !DEVANAGARI.test(w.sa)) errs.push(`$.words[${i}].sa: must be Devanagari`); });
  return errs;
}

// Checks a schema typed in the settings UI before it is used.
const TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean'];
export function checkSchemaDefinition(s, path = 'schema') {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return [`${path}: must be a JSON object`];
  if (!TYPES.includes(s.type)) return [`${path}.type: must be one of ${TYPES.join(', ')}`];
  const errs = [];
  if (path === 'schema' && s.type !== 'object') errs.push('schema.type: the top level must be "object"');
  if (s.type === 'object') {
    if (!s.properties || typeof s.properties !== 'object' || !Object.keys(s.properties).length) errs.push(`${path}.properties: add at least one property`);
    else for (const [k, v] of Object.entries(s.properties)) errs.push(...checkSchemaDefinition(v, `${path}.properties.${k}`));
    for (const k of s.required || []) if (!s.properties?.[k]) errs.push(`${path}.required: "${k}" is not in properties`);
  }
  if (s.type === 'array') {
    if (!s.items) errs.push(`${path}.items: arrays need an "items" schema`);
    else errs.push(...checkSchemaDefinition(s.items, `${path}.items`));
  }
  return errs;
}

// Parse a model reply; tolerate ```json fences, which some local models add.
export function parseReply(raw) {
  let s = (raw || '').trim();
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) s = fence[1];
  try {
    return { value: JSON.parse(s), errors: [] };
  } catch (e) {
    return { value: null, errors: [`Reply is not valid JSON (${e.message})`] };
  }
}

// Pull a string field out of half-finished JSON, for live display while streaming.
export function partialField(raw, key) {
  const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(raw || '');
  if (!m) return '';
  let s = m[1].replace(/\\$/, '').replace(/\\u[0-9a-fA-F]{0,3}$/, '');
  try { return JSON.parse(`"${s}"`); } catch { return s.replace(/\\(.)/g, '$1'); }
}

/* ------------------------------------------------------------------ */
/* Pricing (USD per 1M tokens, paid tier). Edit as Google changes it.  */
/* Free-tier use costs $0; these give the paid-equivalent cost.        */
/* ------------------------------------------------------------------ */
// From ai.google.dev/gemini-api/docs/pricing. Add a model here (or pass --price-in/--price-out
// to the benchmark) when Google publishes its price.
export const PRICES = {
  'gemini-3.1-flash-lite': { in: 0.25, out: 1.50 },
  'gemini-3.5-flash': { in: 1.50, out: 9.00 },
  'gemini-2.5-flash': { in: 0.30, out: 2.50 },
};
export function costUSD(provider, model, usage, prices = PRICES) {
  if (provider !== 'gemini') return 0; // local Ollama models
  const p = prices[model];
  if (!p || !usage) return null;
  return (usage.in * p.in + usage.out * p.out) / 1e6;
}

/* ------------------------------------------------------------------ */
/* Providers: each streams text chunks and resolves with token usage   */
/* ------------------------------------------------------------------ */
export const DEFAULTS = {
  provider: 'gemini',
  geminiModel: 'gemini-3.1-flash-lite',
  geminiKey: '',
  geminiBase: 'https://generativelanguage.googleapis.com',
  ollamaUrl: 'http://localhost:11434',
  ollamaModel: 'qwen2.5:7b',
  temperature: 0.2,
};

function toGeminiSchema(s) {
  const out = { type: s.type.toUpperCase() };
  if (s.description) out.description = s.description;
  if (s.properties) {
    out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
    out.propertyOrdering = Object.keys(s.properties);
  }
  if (s.required) out.required = s.required;
  if (s.enum) out.enum = s.enum.map(String);
  if (s.items) out.items = toGeminiSchema(s.items);
  if (s.minItems) out.minItems = String(s.minItems);
  if (s.maxItems) out.maxItems = String(s.maxItems);
  return out;
}

async function httpError(res, provider) {
  let body = '';
  try { body = await res.text(); } catch { /* ignore */ }
  let msg = body;
  try { msg = JSON.parse(body).error?.message || JSON.parse(body).error || body; } catch { /* not JSON */ }
  const e = new Error(`${provider} HTTP ${res.status}: ${String(msg).slice(0, 300)}`);
  e.status = res.status;
  // How long the server asks us to wait (Retry-After header, or Gemini's RetryInfo "retryDelay": "23s").
  const ra = Number(res.headers?.get?.('retry-after'));
  const rd = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  if (ra > 0) e.retryAfterMs = ra * 1000; else if (rd) e.retryAfterMs = Math.ceil(+rd[1] * 1000);
  if (provider === 'ollama' && res.status === 403) {
    e.hint = 'Ollama refused the request from the extension. Restart Ollama with OLLAMA_ORIGINS="chrome-extension://*" (see README).';
  }
  if (provider === 'gemini' && (res.status === 400 || res.status === 403) && /key/i.test(msg)) e.hint = 'Your Gemini API key looks invalid. Check it in Settings.';
  if (provider === 'gemini' && res.status === 404) e.hint = 'That Gemini model name was not found. Pick another model in Settings.';
  if (res.status === 429) e.hint = 'Rate limit reached (free tier). Wait a minute and try again.';
  if (res.status === 503 || res.status === 500 || res.status === 502 || res.status === 504) {
    e.hint = provider === 'gemini'
      ? 'Gemini is getting a lot of traffic right now and stayed busy after several tries. Try again in a minute, or switch to Ollama.'
      : 'Ollama returned a server error. Check that the model is downloaded and Ollama is running.';
  }
  return e;
}

async function* lines(body) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { yield buf.slice(0, i); buf = buf.slice(i + 1); }
  }
  buf += dec.decode();
  if (buf) yield buf;
}

// Builds the exact HTTP request for a provider. Used for sending AND for the settings preview.
export function buildRequest(cfgIn, messages, schema) {
  const cfg = { ...DEFAULTS, ...cfgIn };
  schema = schema || activeSchema(cfg);
  // promptOnly: the schema is only described in the prompt, not sent as the API's schema setting,
  // so the model isn't forced into the right shape and real validation failures happen more often.
  const promptOnly = !!cfg.promptOnly;
  const system = (cfg.systemPrompt || SYSTEM_PROMPT)
    + (promptOnly ? `\n\nReturn only a JSON object that matches this JSON schema:\n${JSON.stringify(schema)}` : '');
  const temperature = Number.isFinite(+cfg.temperature) ? +cfg.temperature : DEFAULTS.temperature;
  if (cfg.provider === 'gemini') {
    const model = cfg.geminiModel;
    const generationConfig = promptOnly ? { temperature } : { responseMimeType: 'application/json', responseSchema: toGeminiSchema(schema), temperature };
    if (/^gemini-2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 }; // faster; translation needs no thinking
    return {
      url: `${cfg.geminiBase.replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.geminiKey },
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig,
      },
    };
  }
  return {
    url: `${cfg.ollamaUrl.replace(/\/$/, '')}/api/chat`,
    headers: { 'Content-Type': 'application/json' },
    body: {
      model: cfg.ollamaModel,
      stream: true,
      ...(promptOnly ? {} : { format: schema }), // Ollama structured outputs: constrains decoding to the schema
      options: { temperature },
      messages: [{ role: 'system', content: system }, ...messages],
    },
  };
}

export const activeSchema = (cfg) => (cfg && cfg.schema && typeof cfg.schema === 'object' ? cfg.schema : SCHEMA);
export const firstMessage = (text) => [{ role: 'user', content: `Translate into Sanskrit:\n"""${String(text).replace(/\s+/g, ' ').trim().slice(0, MAX_INPUT)}"""` }];

export function redactRequest(req) {
  const headers = { ...req.headers };
  if (headers['x-goog-api-key']) headers['x-goog-api-key'] = '•••• (hidden)';
  return { method: 'POST', url: req.url, headers, body: req.body };
}
// What the settings UI shows: the first request, with the API key hidden.
export function previewRequest(cfg, text) {
  return redactRequest(buildRequest(cfg, firstMessage(text || 'The boy drinks water.')));
}

// Checks a JSON reply a person typed or fixed (the hand-off editor).
export function checkReply(raw, cfg) {
  const parsed = parseReply(raw);
  if (parsed.errors.length) return { ok: false, errors: parsed.errors, value: null };
  const errors = validateTranslation(parsed.value, activeSchema(cfg));
  return { ok: !errors.length, errors, value: parsed.value };
}

async function streamGemini(cfg, messages, onChunk, signal, schema) {
  if (!cfg.geminiKey) {
    const e = new Error('No Gemini API key set.');
    e.hint = 'Add a free Gemini API key in Settings (get one at aistudio.google.com/apikey).';
    throw e;
  }
  const req = buildRequest(cfg, messages, schema);
  const res = await fetch(req.url, { method: 'POST', signal, headers: req.headers, body: JSON.stringify(req.body) });
  if (!res.ok) throw await httpError(res, 'gemini');
  let usage = null;
  for await (const line of lines(res.body)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    const ev = JSON.parse(data);
    if (ev.error) { const e = new Error(`gemini: ${ev.error.message}`); e.status = ev.error.code; throw e; }
    const parts = ev.candidates?.[0]?.content?.parts || [];
    for (const p of parts) if (p.text && !p.thought) onChunk(p.text);
    if (ev.usageMetadata) {
      usage = { in: ev.usageMetadata.promptTokenCount || 0, out: (ev.usageMetadata.candidatesTokenCount || 0) + (ev.usageMetadata.thoughtsTokenCount || 0) };
    }
    const fr = ev.candidates?.[0]?.finishReason;
    if (fr && fr !== 'STOP' && fr !== 'MAX_TOKENS') throw new Error(`gemini stopped early: ${fr}`);
  }
  return usage;
}

async function streamOllama(cfg, messages, onChunk, signal, schema) {
  const req = buildRequest(cfg, messages, schema);
  const res = await fetch(req.url, { method: 'POST', signal, headers: req.headers, body: JSON.stringify(req.body) });
  if (!res.ok) throw await httpError(res, 'ollama');
  let usage = null;
  for await (const line of lines(res.body)) {
    if (!line.trim()) continue;
    const ev = JSON.parse(line);
    if (ev.error) throw new Error(`ollama: ${ev.error}`);
    if (ev.message?.content) onChunk(ev.message.content);
    if (ev.done) usage = { in: ev.prompt_eval_count || 0, out: ev.eval_count || 0 };
  }
  return usage;
}

const PROVIDERS = { gemini: streamGemini, ollama: streamOllama };

/* Busy / overloaded servers: wait and try the same request again (separate from the validation retry). */
export const BUSY_RETRIES = 3; // extra tries after the first, so up to 4 requests
const TRANSIENT = new Set([429, 500, 502, 503, 504]);
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Stopped', 'AbortError')); }, { once: true });
});
async function withBusyRetries(fn, { provider, signal, onWait, baseMs = 1500 }) {
  for (let n = 0; ; n++) {
    try { return await fn(); } catch (e) {
      if (e.name === 'AbortError' || signal?.aborted) throw e;
      // Gemini network blips are retried too; for Ollama a network error means it isn't running, so fail fast.
      const transient = e.status ? TRANSIENT.has(e.status) : (provider === 'gemini' && e instanceof TypeError);
      if (!transient || n >= BUSY_RETRIES) throw e;
      if (e.status === 429 && e.retryAfterMs > 30000) throw e; // free-tier quota: waiting this long isn't useful
      const waitMs = e.retryAfterMs ? Math.min(e.retryAfterMs, 30000) : Math.min(baseMs * 2 ** n, 10000) + Math.floor(Math.random() * Math.min(500, baseMs));
      onWait?.({ tryNo: n + 2, of: BUSY_RETRIES + 1, waitMs, status: e.status || 0, message: e.message });
      await sleep(waitMs, signal);
    }
  }
}
export const modelOf = (cfg) => (cfg.provider === 'gemini' ? cfg.geminiModel : cfg.ollamaModel);

/* ------------------------------------------------------------------ */
/* Translate: stream → parse → validate → retry once with the errors    */
/* ------------------------------------------------------------------ */
// hooks: onDelta(fullTextSoFar, attempt), onRetry(errors, retryMessage), onAttempt(attempt, schemaName), signal,
//        step(name, data) — awaited at each step of the loop (request, reply, validate, retry, handoff),
//        so a UI can show the loop and pause it until the user clicks Next.
// Demo options: cfg.failFirst / cfg.simulateBadFirst → the first request uses WRONG_SCHEMA;
//               cfg.failAll → every request does, so the loop ends in a hand-off to a person.
export async function translate(cfgIn, text, hooks = {}) {
  const cfg = { ...DEFAULTS, ...cfgIn };
  const stream = PROVIDERS[cfg.provider];
  if (!stream) throw new Error(`Unknown provider: ${cfg.provider}`);
  const input = String(text).replace(/\s+/g, ' ').trim().slice(0, MAX_INPUT);
  if (!input) throw new Error('Nothing selected to translate.');

  const schema = activeSchema(cfg);
  const schemaErrs = checkSchemaDefinition(schema);
  if (schemaErrs.length) { const e = new Error(`Invalid output schema: ${schemaErrs[0]}`); e.hint = 'Fix the output schema in Settings → Output schema, or reset it.'; throw e; }
  const messages = firstMessage(input);
  const t0 = Date.now();
  let ttft = null;
  const usage = { in: 0, out: 0 };
  const attempts = [];
  let totalBusy = 0;
  const step = async (name, data) => { if (hooks.step) await hooks.step(name, data); };

  for (let attempt = 1; attempt <= 2; attempt++) {
    let raw = '';
    const useWrong = cfg.failAll || (attempt === 1 && (cfg.failFirst || cfg.simulateBadFirst));
    const reqSchema = useWrong ? WRONG_SCHEMA : schema;
    const schemaName = (useWrong ? 'WRONG_SCHEMA (demo)' : schema === SCHEMA ? 'SCHEMA' : 'custom schema') + (cfg.promptOnly ? ', prompt only' : '');
    hooks.onAttempt?.(attempt, schemaName);
    await step('request', { attempt, schema: schemaName, request: redactRequest(buildRequest(cfg, messages, reqSchema)) });
    const u = await withBusyRetries(() => {
      if (raw) { raw = ''; hooks.onDelta?.('', attempt); } // a busy error mid-stream: start this reply again
      return stream(cfg, messages, (chunk) => {
        if (ttft === null) ttft = Date.now() - t0;
        raw += chunk;
        hooks.onDelta?.(raw, attempt);
      }, hooks.signal, reqSchema);
    }, { provider: cfg.provider, signal: hooks.signal, baseMs: cfg.busyBaseMs, onWait: (w) => { totalBusy++; hooks.onWait?.({ ...w, attempt }); } });
    if (u) { usage.in += u.in; usage.out += u.out; }
    await step('reply', { attempt, raw });

    const parsed = parseReply(raw);
    const errors = parsed.errors.length ? parsed.errors : validateTranslation(parsed.value, schema);
    attempts.push({ attempt, schema: schemaName, raw, errors });
    await step('validate', { attempt, errors });
    if (!errors.length) {
      return { ...meta(cfg, { ok: true, result: parsed.value, attempts, ttft, t0, usage, input }), busyRetries: totalBusy };
    }
    if (attempt === 1) {
      // Retry once: give the model its reply, the exact validation errors, and the correct schema.
      const retryMessage = `Your reply failed validation:\n- ${errors.join('\n- ')}\n\n`
        + `Reply again with only a corrected JSON object that matches this JSON schema:\n${JSON.stringify(schema)}`;
      hooks.onRetry?.(errors, retryMessage);
      attempts[0].retryMessage = retryMessage;
      await step('retry', { retryMessage });
      messages.push({ role: 'assistant', content: raw || '(empty reply)' });
      messages.push({ role: 'user', content: retryMessage });
    }
  }
  await step('handoff', { errors: attempts.at(-1).errors });
  return { ...meta(cfg, { ok: false, result: null, attempts, ttft, t0, usage, input }), busyRetries: totalBusy };
}

function meta(cfg, { ok, result, attempts, ttft, t0, usage, input }) {
  const model = modelOf(cfg);
  return {
    ok, result, input,
    provider: cfg.provider, model,
    attempts: attempts.length,
    firstTryValid: attempts[0].errors.length === 0,
    errors: attempts[attempts.length - 1].errors,
    rawAttempts: attempts.map((a) => a.raw),
    attemptLog: attempts,
    ttftMs: ttft, latencyMs: Date.now() - t0,
    usage, costUSD: costUSD(cfg.provider, model, usage, cfg.prices || PRICES),
  };
}

export async function listOllamaModels(url = DEFAULTS.ollamaUrl) {
  const res = await fetch(`${url.replace(/\/$/, '')}/api/tags`);
  if (!res.ok) throw await httpError(res, 'ollama');
  return (await res.json()).models.map((m) => m.name);
}

/* ------------------------------------------------------------------ */
/* Connection check: says exactly what is wrong and how to fix it      */
/* ------------------------------------------------------------------ */
const ver = (v) => (v || '0').split(/[.-]/).map(Number);
const atLeast = (v, min) => { const a = ver(v), b = ver(min); for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); } return true; };

async function getJSON(url, headers = {}) {
  const res = await fetch(url, { headers });
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  return { status: res.status, ok: res.ok, body };
}

export async function geminiFlashModels(cfgIn) {
  const cfg = { ...DEFAULTS, ...cfgIn };
  const r = await getJSON(`${cfg.geminiBase.replace(/\/$/, '')}/v1beta/models?pageSize=200`, { 'x-goog-api-key': cfg.geminiKey });
  if (!r.ok) return [];
  return (r.body.models || [])
    .filter((m) => /flash/i.test(m.name) && (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => !/image|tts|audio|live|embedding/i.test(n));
}

export async function diagnose(cfgIn, { fromExtension = false } = {}) {
  const cfg = { ...DEFAULTS, ...cfgIn };
  const checks = [];
  const add = (name, ok, detail, fix = '', extra = {}) => checks.push({ name, ok, detail, fix, ...extra });
  try {
    if (cfg.provider === 'gemini') {
      if (!cfg.geminiKey) { add('API key', false, 'No Gemini API key is set.', 'Get a free key at aistudio.google.com/apikey and paste it here.'); return { ok: false, checks }; }
      const base = cfg.geminiBase.replace(/\/$/, '');
      const r = await getJSON(`${base}/v1beta/models/${encodeURIComponent(cfg.geminiModel)}`, { 'x-goog-api-key': cfg.geminiKey });
      const msg = r.body?.error?.message || '';
      if (r.status === 400 || r.status === 401 || r.status === 403) {
        add('API key', false, msg || `HTTP ${r.status}`, 'Copy the key again from aistudio.google.com/apikey. Make sure there are no spaces.');
      } else if (r.status === 404) {
        add('API key', true, 'Key accepted.');
        const models = await geminiFlashModels(cfg);
        add('Model', false, `“${cfg.geminiModel}” isn't available to your key.`, models.length ? 'Pick one of the Flash models your key can use:' : 'Pick another model.', { suggest: models });
      } else if (!r.ok) {
        add('Gemini', false, msg || `HTTP ${r.status}`, r.status === 429 ? 'Rate limit reached. Wait a minute.' : '');
      } else {
        add('API key', true, 'Key accepted.');
        add('Model', true, `${r.body.displayName || cfg.geminiModel} is available.`);
      }
    } else {
      const base = cfg.ollamaUrl.replace(/\/$/, '');
      let v;
      try { v = await getJSON(`${base}/api/version`); } catch {
        add('Ollama running', false, `Nothing is answering at ${base}.`, 'Open the Ollama app (or run: ollama serve).');
        return { ok: false, checks };
      }
      if (v.status === 403) {
        add('Ollama running', true, `Ollama is answering at ${base}.`);
        add('Extension allowed', false, 'Ollama refused the request from the extension (HTTP 403).',
          'In Terminal run: launchctl setenv OLLAMA_ORIGINS "chrome-extension://*" — then quit Ollama from the menu bar and open it again.');
        return { ok: false, checks };
      }
      add('Ollama running', true, `Ollama ${v.body?.version || ''} at ${base}.`);
      if (fromExtension) add('Extension allowed', true, 'Ollama accepts requests from the extension.');
      if (v.body?.version && !atLeast(v.body.version, '0.5.0')) {
        add('Ollama version', false, `Version ${v.body.version} can't follow a JSON schema.`, 'Update Ollama from ollama.com (0.5 or newer).');
      }
      const tags = await getJSON(`${base}/api/tags`);
      const names = (tags.body?.models || []).map((m) => m.name);
      const has = names.includes(cfg.ollamaModel) || names.includes(`${cfg.ollamaModel}:latest`);
      if (!has) {
        add('Model', false, `“${cfg.ollamaModel}” isn't downloaded.${names.length ? ` Installed: ${names.join(', ')}.` : ' No models are installed.'}`,
          `In Terminal run: ollama pull ${cfg.ollamaModel}`, { suggest: names });
      } else add('Model', true, `${cfg.ollamaModel} is installed.`);
    }
  } catch (e) {
    add('Connection', false, e.message, '');
  }
  return { ok: checks.every((c) => c.ok), checks };
}

/* ------------------------------------------------------------------ */
/* Speak exercise: Gemini listens to a recording and checks it          */
/* ------------------------------------------------------------------ */
export const PRON_SCHEMA = {
  type: 'object',
  properties: {
    heard: { type: 'string', description: 'What the learner actually said, in Devanagari. Empty if nothing intelligible.' },
    heard_tr: { type: 'string', description: 'The same in IAST transliteration.' },
    score: { type: 'integer', description: '0-100: how close the pronunciation is to the target.' },
    verdict: { type: 'string', enum: ['correct', 'close', 'incorrect', 'silent'] },
    words: {
      type: 'array', maxItems: 16,
      items: {
        type: 'object',
        properties: { target: { type: 'string' }, heard: { type: 'string' }, ok: { type: 'boolean' } },
        required: ['target', 'heard', 'ok'],
      },
    },
    tip: { type: 'string', description: 'One short, friendly, specific tip in English.' },
  },
  required: ['heard', 'heard_tr', 'score', 'verdict', 'words', 'tip'],
};

export const PRON_PROMPT = `You are a patient Sanskrit pronunciation coach. You will hear a learner trying to say a Sanskrit letter, word or sentence. Listen carefully and compare what they actually said with the target.
- heard: what you actually heard, in Devanagari ("" if there is no speech).
- heard_tr: the same in IAST.
- score: 0-100 for how close the pronunciation is to the target. Vowel length (a/ā, i/ī, u/ū), aspiration (k/kh, g/gh…), retroflex vs dental (ṭ/t, ḍ/d, ṇ/n), the three sibilants (ś/ṣ/s), visarga (ḥ) and anusvāra (ṃ) all matter.
- verdict: "correct" = clearly the target (score 80 or more); "close" = recognisable with small errors (score 50-79); "incorrect" = a different word, or badly off (score below 50); "silent" = no speech, only noise (score 0).
- words: one entry per word of the target, in order: the target word, what you heard for it, and ok true/false. For a single letter or word, one entry.
- tip: one short, encouraging, specific tip in English (25 words at most), naming the sound to fix. If it was correct, say what was good.
Judge pronunciation only. Do not penalise a regional accent, speed or a pause between words.`;

const PRON_BANDS = { correct: [80, 100], close: [50, 79], incorrect: [0, 49], silent: [0, 0] };

// Schema check plus checks a schema can't express: score range, verdict matches score, scripts.
export function validatePronunciation(obj, target = {}) {
  const errs = validateSchema(obj, PRON_SCHEMA);
  if (errs.length) return errs;
  if (obj.score < 0 || obj.score > 100) errs.push('$.score: must be between 0 and 100');
  const band = PRON_BANDS[obj.verdict];
  if (band && (obj.score < band[0] || obj.score > band[1])) errs.push(`$.verdict: "${obj.verdict}" needs a score of ${band[0]}-${band[1]}, got ${obj.score}`);
  if (obj.verdict !== 'silent' && obj.heard && !DEVANAGARI.test(obj.heard)) errs.push('$.heard: must be Devanagari');
  if (DEVANAGARI.test(obj.heard_tr)) errs.push('$.heard_tr: must be IAST (Latin letters), not Devanagari');
  const n = String(target.sa || '').trim().split(/\s+/).filter(Boolean).length;
  if (obj.verdict !== 'silent' && n && obj.words.length === 0) errs.push('$.words: needs one entry per target word');
  if (n && obj.words.length > n + 3) errs.push(`$.words: the target has ${n} word(s), got ${obj.words.length} entries`);
  return errs;
}

export function pronRequest(cfgIn, messages) {
  const cfg = { ...DEFAULTS, ...cfgIn };
  const model = cfg.geminiModel;
  const generationConfig = { responseMimeType: 'application/json', responseSchema: toGeminiSchema(PRON_SCHEMA), temperature: 0 };
  if (/^gemini-2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
  return {
    url: `${cfg.geminiBase.replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.geminiKey },
    body: { systemInstruction: { parts: [{ text: PRON_PROMPT }] }, contents: messages, generationConfig },
  };
}

// target: { sa, tr, en, kind }; audio: base64 WAV (16 kHz mono). Returns { ok, result, attempts, errors, latencyMs, usage }.
export async function assessPronunciation(cfgIn, { target, audio, mime = 'audio/wav' }, hooks = {}) {
  const cfg = { ...DEFAULTS, ...cfgIn };
  if (!cfg.geminiKey) {
    const e = new Error('Speaking exercises need a Gemini API key.');
    e.hint = 'Add a free Gemini API key in Settings → Model provider.';
    throw e;
  }
  const what = target.kind === 'letters' ? 'letter' : target.kind === 'sentences' ? 'sentence' : 'word';
  const ask = `Target ${what}: ${target.sa} (${target.tr})${target.en ? `, meaning "${target.en}"` : ''}.\nThe recording is the learner trying to say it. Check the pronunciation.`;
  const messages = [{ role: 'user', parts: [{ text: ask }, { inline_data: { mime_type: mime, data: audio } }] }];
  const t0 = Date.now();
  let usage = null, errors = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const req = pronRequest(cfg, messages);
    const json = await withBusyRetries(async () => {
      const res = await fetch(req.url, { method: 'POST', signal: hooks.signal, headers: req.headers, body: JSON.stringify(req.body) });
      if (!res.ok) throw await httpError(res, 'gemini');
      return res.json();
    }, { provider: 'gemini', signal: hooks.signal, onWait: hooks.onWait, baseMs: cfg.busyBaseMs });
    const u = json.usageMetadata;
    if (u) usage = { in: (usage?.in || 0) + (u.promptTokenCount || 0), out: (usage?.out || 0) + (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
    const raw = (json.candidates?.[0]?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
    const parsed = parseReply(raw);
    errors = parsed.errors.length ? parsed.errors : validatePronunciation(parsed.value, target);
    if (!errors.length) return { ok: true, result: parsed.value, attempts: attempt, errors: [], latencyMs: Date.now() - t0, usage };
    if (attempt === 2) break;
    hooks.onRetry?.(errors);
    // One retry: show the model its reply and exactly what was wrong (the audio stays in the first message).
    messages.push({ role: 'model', parts: [{ text: raw || '(empty reply)' }] });
    messages.push({ role: 'user', parts: [{ text: `Your reply failed validation:\n- ${errors.join('\n- ')}\nReturn the corrected JSON only, matching the schema.` }] });
  }
  return { ok: false, result: null, attempts: 2, errors, latencyMs: Date.now() - t0, usage };
}
