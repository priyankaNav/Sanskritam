#!/usr/bin/env node
// Shows the validate → retry loop step by step, against a real model.
// The first request uses a deliberately wrong schema, so the model's reply fails validation;
// the retry sends the error message plus the correct schema.
//   npm run demo:retry                                   (Gemini, from .env)
//   npm run demo:retry -- --provider ollama --model llama3.1:8b
//   npm run demo:retry -- --text "Truth alone triumphs."
import { loadEnv, makeCfg } from './lib.mjs';
import { translate, DEFAULTS, WRONG_SCHEMA } from '../llm.js';

await loadEnv();
const args = Object.fromEntries(process.argv.slice(2).join(' ').split(/\s*--/).filter(Boolean).map((a) => {
  const [k, ...v] = a.trim().split(/\s+/); return [k, v.join(' ') || true];
}));
const provider = args.provider || 'gemini';
const model = args.model || (provider === 'gemini' ? (process.env.GEMINI_MODEL || DEFAULTS.geminiModel) : (process.env.OLLAMA_MODEL || 'llama3.1:8b'));
const text = typeof args.text === 'string' ? args.text : 'The boy drinks water every morning.';
// --fail-all: every reply invalid (ends in a hand-off) · --prompt-only: don't send the schema to the API
const cfg = { ...makeCfg(provider, model, { geminiBase: args['gemini-base'], ollamaUrl: args['ollama-url'] }), failFirst: true, failAll: !!args['fail-all'], promptOnly: !!args['prompt-only'] };

const c = { b: (s) => `\x1b[1m${s}\x1b[0m`, g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, y: (s) => `\x1b[33m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m` };
const pretty = (raw) => { try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; } };

console.log(c.b(`\nRetry demo · ${provider}:${model}`));
console.log(`Input: "${text}"\n`);
let printed = 0, lastRaw = '';
const showReply = (raw) => console.log(c.d(`\n   reply:\n${pretty(raw).split('\n').map((l) => `   ${l}`).join('\n')}`));
try {
  const out = await translate(cfg, text, {
    onAttempt: (n, schema) => {
      console.log(c.b(`── Attempt ${n} ─ request schema: ${schema}`));
      if (n === 1) console.log(c.d(`   ${JSON.stringify(WRONG_SCHEMA)}`));
      process.stdout.write('   streaming');
    },
    onDelta: (raw) => { lastRaw = raw; if (++printed % 4 === 0) process.stdout.write('.'); },
    onRetry: (errors, retryMessage) => {
      showReply(lastRaw);
      console.log(c.r('\n   ✕ validation failed:'));
      errors.forEach((e) => console.log(c.r(`     - ${e}`)));
      console.log(c.y('\n   Retry message sent to the model:'));
      console.log(c.y(retryMessage.split('\n').map((l) => `   │ ${l.length > 150 ? l.slice(0, 150) + '…' : l}`).join('\n')));
      console.log();
    },
  });
  showReply(out.attemptLog.at(-1).raw);
  console.log();
  if (out.ok) {
    console.log(c.g(`✓ Attempt ${out.attempts}: valid JSON that matches SCHEMA`));
    console.log(`  ${c.b(out.result.sanskrit)}   ${out.result.transliteration}`);
  } else {
    console.log(c.r(`✕ Still invalid after the retry → hand-off to a person: ${out.errors.join('; ')}`));
  }
  console.log(c.d(`  ${out.attempts} requests · ${(out.latencyMs / 1000).toFixed(1)} s · ${out.usage.in}/${out.usage.out} tokens\n`));
} catch (e) {
  console.error(c.r(`\nRequest failed: ${e.message}${e.hint ? `\n${e.hint}` : ''}`));
  process.exit(1);
}
