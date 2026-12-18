#!/usr/bin/env node
// Benchmark ONE model.
//   node bench/run.mjs --provider gemini --model gemini-3.1-flash-lite
//   node bench/run.mjs --provider ollama --model llama3.1:8b
// Options: --only t01,t02  --delay 4500  --price-in 0.25 --price-out 1.5  --skip-check
import { loadEnv, makeCfg, preflight, runBench } from './lib.mjs';
import { DEFAULTS } from '../llm.js';

await loadEnv();
const args = Object.fromEntries(process.argv.slice(2).join(' ').split(/\s*--/).filter(Boolean).map((a) => {
  const [k, ...v] = a.trim().split(/\s+/); return [k, v.join(' ') || true];
}));
const provider = args.provider || 'gemini';
const model = args.model || (provider === 'gemini' ? (process.env.GEMINI_MODEL || DEFAULTS.geminiModel) : (process.env.OLLAMA_MODEL || 'llama3.1:8b'));
const prices = args['price-in'] ? { [model]: { in: +args['price-in'], out: +args['price-out'] || 0 } } : undefined;
const cfg = makeCfg(provider, model, { geminiBase: args['gemini-base'], ollamaUrl: args['ollama-url'], prices });

if (!args['skip-check']) {
  console.log(`Checking ${provider}:${model}…`);
  if (!(await preflight(cfg))) { console.error('\nFix the problem above, then run again.'); process.exit(1); }
}
await runBench(cfg, {
  only: args.only ? String(args.only).split(',') : null,
  ...(args.delay !== undefined ? { delay: Number(args.delay) } : {}),
  ...(args.out ? { outDir: args.out } : {}),
});
console.log('\nNext: node bench/report.mjs');
