#!/usr/bin/env node
// One command for the whole assignment table:
//   npm run bench
// Checks both connections, runs the task set on Gemini and on Ollama, then writes
// RESULTS.md and the table in README.md. Settings come from .env (see .env.example).
import { loadEnv, makeCfg, preflight, runBench, writeReport } from './lib.mjs';
import { DEFAULTS } from '../llm.js';

await loadEnv();
const models = [
  ['gemini', process.env.GEMINI_MODEL || DEFAULTS.geminiModel],
  ['ollama', process.env.OLLAMA_MODEL || 'llama3.1:8b'],
];

const ready = [];
for (const [provider, model] of models) {
  console.log(`\nChecking ${provider}:${model}…`);
  if (await preflight(makeCfg(provider, model))) ready.push([provider, model]);
  else console.log(`  → skipping ${provider} until this is fixed.`);
}
if (!ready.length) { console.error('\nNeither model is ready. Fix the problems above and run again.'); process.exit(1); }

for (const [provider, model] of ready) await runBench(makeCfg(provider, model));

const { table, outFile } = await writeReport();
console.log(`\n${table}\nWrote ${outFile} and updated the table in README.md.`);
if (ready.length < 2) console.log('Only one model ran. Fix the other and run again to get both rows.');
