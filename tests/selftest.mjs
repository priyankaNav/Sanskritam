#!/usr/bin/env node
// `npm test`: checks streaming, schema validation and the one retry end to end,
// against a local mock of both Gemini and Ollama. No API key or model needed.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startMock, requests } from './mock-llm.mjs';
import { translate, validateTranslation, partialField, diagnose } from '../llm.js';
import { runBench, writeReport } from '../bench/lib.mjs';

const { server, url } = await startMock();
const gem = { provider: 'gemini', geminiKey: 'test-key', geminiModel: 'gemini-3.1-flash-lite', geminiBase: url };
const oll = { provider: 'ollama', ollamaModel: 'qwen2.5:7b', ollamaUrl: url };
let n = 0;
const ok = (name) => console.log(`✓ ${++n}. ${name}`);

try {
  // 1. Streaming: many chunks arrive, and the partial Sanskrit grows as they do.
  for (const cfg of [gem, oll]) {
    const seen = [];
    const out = await translate(cfg, 'Truth alone triumphs.', { onDelta: (raw) => seen.push(partialField(raw, 'sanskrit')) });
    assert.ok(seen.length > 5, 'expected many streamed chunks');
    assert.ok(seen.some((s) => s && s !== out.result.sanskrit), 'expected partial text before the end');
    assert.equal(out.ok, true); assert.equal(out.attempts, 1);
    ok(`${cfg.provider}: reply streams in ${seen.length} chunks`);
  }

  // 2. Schema validation catches bad replies.
  assert.deepEqual(validateTranslation({ sanskrit: 'x' }).length, 5);
  assert.match(validateTranslation({ draft: 'सत्यम्', corrections: [], sanskrit: 'satyam', transliteration: 'satyam', literal: 'truth', words: [{ sa: 'सत्यम्', tr: 'satyam', en: 'truth' }] })[0], /Devanagari/);
  ok('validator rejects missing fields and romanized Sanskrit');

  // 2b. Proofreading in the same reply: draft → corrections → final, one request.
  {
    requests.length = 0;
    const out = await translate(gem, 'Yoga and yoga postures improve health.');
    assert.equal(requests.length, 1, 'proofreading must not need a second request');
    assert.equal(out.result.corrections[0].to, 'योगासनानि'); assert.match(out.result.sanskrit, /योगासनानि/);
    ok('proofreading in one request: draft → corrections (yogasāni → yogāsanāni) → final');
  }

  // 3. Retry once with the error message, then succeed.
  for (const cfg of [gem, oll]) {
    let retryErrors = null;
    const out = await translate(cfg, 'The boy drinks water.', { onRetry: (e) => { retryErrors = e; } });
    assert.ok(retryErrors && retryErrors[0].includes('Devanagari'), 'retry should carry the validation error');
    assert.equal(out.ok, true); assert.equal(out.attempts, 2); assert.equal(out.firstTryValid, false);
    ok(`${cfg.provider}: invalid first reply → retried once with the error → valid`);
  }

  // 4. Fail validation once on purpose (wrong schema), then retry with the errors + correct schema.
  for (const cfg of [gem, oll]) {
    requests.length = 0;
    const out = await translate({ ...cfg, failFirst: true }, 'Truth alone triumphs.');
    assert.deepEqual(requests[0].schemaProps, ['translation', 'language'], 'attempt 1 must send the wrong schema');
    assert.ok(JSON.parse(out.attemptLog[0].raw).translation, 'model followed the wrong schema');
    assert.ok(out.attemptLog[0].errors.some((e) => e.includes('$.sanskrit: required')), 'validation must fail');
    assert.ok(requests[1].schemaProps.includes('sanskrit'), 'retry must send the correct schema');
    const retryMsg = requests[1].msgs.at(-1).text;
    assert.match(retryMsg, /failed validation/); assert.match(retryMsg, /"sanskrit"/);
    assert.equal(out.ok, true); assert.equal(out.attempts, 2);
    ok(`${cfg.provider}: wrong schema → validation fails → retry with error + correct schema → valid`);
  }

  // 5. Every reply invalid → loop ends in a hand-off; steps arrive in order and can pause.
  {
    const names = [];
    const out = await translate({ ...gem, failAll: true }, 'Truth alone triumphs.', {
      step: async (name) => { names.push(name); await new Promise((r) => setTimeout(r, 5)); }, // a UI would wait for Next here
    });
    assert.equal(out.ok, false); assert.equal(out.attempts, 2);
    assert.deepEqual(names, ['request', 'reply', 'validate', 'retry', 'request', 'reply', 'validate', 'handoff']);
    ok('every reply invalid → retry also fails → hand-off; step-through sees all 8 steps in order');
  }

  // 6. Prompt only: no schema sent to the API; a fenced JSON reply is still parsed and validated.
  for (const cfg of [gem, oll]) {
    requests.length = 0;
    const out = await translate({ ...cfg, promptOnly: true }, 'Truth alone triumphs.');
    assert.deepEqual(requests[0].schemaProps, [], 'no schema should be sent');
    assert.equal(out.ok, true);
    ok(`${cfg.provider}: prompt only → no schema in the request, reply still validated`);
  }

  // 7. Gemini "high demand" (503): wait and try again; give up with a clear hint if it stays busy.
  {
    const waits = [];
    const out = await translate({ ...gem, busyBaseMs: 20 }, 'Truth alone triumphs BUSY', { onWait: (w) => waits.push(w.status) });
    assert.deepEqual(waits, [503, 503]); assert.equal(out.ok, true); assert.equal(out.busyRetries, 2);
    let err;
    try { await translate({ ...gem, busyBaseMs: 10 }, 'Truth ALWAYSBUSY', {}); } catch (e) { err = e; }
    assert.equal(err?.status, 503); assert.match(err.hint, /traffic/);
    ok('Gemini busy (503) → waits and retries the same request → succeeds; stays busy → clear error after 4 tries');
  }

  // 8. Connection check explains problems.
  assert.equal((await diagnose(gem)).ok, true);
  const badModel = await diagnose({ ...gem, geminiModel: 'gemini-2.5-flash' });
  assert.equal(badModel.ok, false); assert.deepEqual(badModel.checks.at(-1).suggest, ['gemini-3.1-flash-lite']);
  assert.match((await diagnose({ ...gem, geminiKey: 'nope' })).checks[0].fix, /aistudio/);
  assert.match((await diagnose({ ...oll, ollamaModel: 'llama3.1:8b' })).checks.at(-1).fix, /ollama pull llama3\.1:8b/);
  ok('connection check: bad key, unavailable model (with suggestions), missing Ollama model');

  // 9. Benchmark on two models → table.
  const dir = await mkdtemp(path.join(tmpdir(), 'bench-'));
  const log = console.log; console.log = () => {};
  await runBench(gem, { only: ['t01', 't13', 't20'], delay: 0, outDir: dir });
  await runBench(oll, { only: ['t01', 't13', 't20'], delay: 0, outDir: dir });
  const { table } = await writeReport({ dir, outFile: path.join(dir, 'RESULTS.md'), readme: null });
  console.log = log;
  assert.match(table, /gemini: `gemini-3\.1-flash-lite` \| 100% \| 67% \| 100% \| 1 \|/);
  assert.match(table, /ollama: `qwen2\.5:7b` \| 100% \|/);
  ok('benchmark runs on two models and writes the results table');
  console.log(`\nAll ${n} checks passed.\n\n${table}(mock data, not real model results)`);
} finally {
  server.close();
}
