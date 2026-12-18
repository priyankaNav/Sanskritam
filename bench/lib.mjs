// Benchmark library shared by run.mjs (one model) and run-all.mjs (both models + report).
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { translate, DEFAULTS, diagnose } from '../llm.js';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nfc = (s) => (s || '').normalize('NFC');

// Minimal .env loader (no dependencies). Existing environment variables win.
export async function loadEnv(file = path.join(ROOT, '.env')) {
  try {
    for (const line of (await readFile(file, 'utf8')).split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch { /* no .env file */ }
}

export function makeCfg(provider, model, extra = {}) {
  return {
    provider,
    geminiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: model, ollamaModel: model,
    geminiBase: extra.geminiBase || process.env.GEMINI_BASE || DEFAULTS.geminiBase,
    ollamaUrl: extra.ollamaUrl || process.env.OLLAMA_URL || DEFAULTS.ollamaUrl,
    ...(extra.prices ? { prices: extra.prices } : {}),
  };
}

export async function preflight(cfg) {
  const d = await diagnose(cfg);
  for (const c of d.checks) {
    console.log(`  ${c.ok ? '✓' : '✕'} ${c.name}: ${c.detail}`);
    if (c.fix) console.log(`      → ${c.fix}`);
    if (c.suggest?.length) console.log(`      → ${c.suggest.slice(0, 10).join(', ')}`);
  }
  return d.ok;
}

export async function runBench(cfg, { only = null, delay = cfg.provider === 'gemini' ? 4500 : 0, outDir = path.join(HERE, 'results') } = {}) {
  const model = cfg.provider === 'gemini' ? cfg.geminiModel : cfg.ollamaModel;
  const { tasks: all } = JSON.parse(await readFile(path.join(HERE, 'tasks.json'), 'utf8'));
  const tasks = only ? all.filter((t) => only.includes(t.id)) : all;
  console.log(`\nRunning ${tasks.length} tasks on ${cfg.provider}:${model}`);
  const rows = [];
  for (const [i, t] of tasks.entries()) {
    if (i && delay) await sleep(delay);
    let row = { id: t.id, kind: t.kind, text: t.text };
    try {
      let out;
      for (let tries = 0; ; tries++) { // back off on rate limits; not counted as model failures
        try { out = await translate(cfg, t.text); break; } catch (e) {
          if (e.status === 429 && tries < 3) { console.log('  rate-limited, waiting 30 s…'); await sleep(30000); continue; }
          throw e;
        }
      }
      const sa = nfc(out.result?.sanskrit);
      const missing = out.ok ? t.expect.filter((g) => !g.some((stem) => sa.includes(nfc(stem)))) : [];
      row = {
        ...row, ok: out.ok, firstTryValid: out.firstTryValid, attempts: out.attempts,
        success: out.ok && missing.length === 0, missing: missing.map((g) => g.join('|')),
        latencyMs: out.latencyMs, ttftMs: out.ttftMs, usage: out.usage, costUSD: out.costUSD,
        sanskrit: out.result?.sanskrit ?? null, errors: out.errors,
        raw: out.ok ? undefined : out.rawAttempts,
      };
    } catch (e) {
      row = { ...row, ok: false, firstTryValid: false, attempts: 0, success: false, requestError: e.message };
    }
    rows.push(row);
    const mark = row.success ? '✓' : row.ok ? '~' : '✕';
    console.log(`  ${mark} ${t.id} ${String(row.latencyMs ?? '-').padStart(6)} ms ${row.attempts === 2 ? '(retried) ' : ''}${row.sanskrit || row.requestError || row.errors?.join('; ') || ''}${row.missing?.length ? `  [missing: ${row.missing.join(', ')}]` : ''}`);
  }
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, `${cfg.provider}-${model.replace(/[^\w.-]+/g, '_')}.json`);
  const run = { provider: cfg.provider, model, ranAt: new Date().toISOString(), rows };
  await writeFile(file, JSON.stringify(run, null, 2));
  console.log(`  saved ${path.relative(process.cwd(), file)}`);
  return run;
}

/* ---------------- report ---------------- */
const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const p95 = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]; };
const sec = (ms) => (ms == null ? '–' : `${(ms / 1000).toFixed(2)} s`);
const usd = (x) => (x == null ? 'price not set' : x === 0 ? '$0' : `$${x < 0.01 ? x.toFixed(5) : x.toFixed(4)}`);

export function summaryTable(runs) {
  let md = `| Model | Success | Valid JSON (1st try) | Valid JSON (after retry) | Retries | Median latency | p95 latency | Median first token | Tokens in / out | Cost (this run) | Paid-tier equivalent |
|---|---|---|---|---|---|---|---|---|---|---|
`;
  for (const r of runs) {
    const rows = r.rows, n = rows.length;
    const lat = rows.filter((x) => x.latencyMs != null).map((x) => x.latencyMs);
    const ttft = rows.filter((x) => x.ttftMs != null).map((x) => x.ttftMs);
    const tin = rows.reduce((s, x) => s + (x.usage?.in || 0), 0), tout = rows.reduce((s, x) => s + (x.usage?.out || 0), 0);
    const paid = rows.some((x) => x.usage && x.costUSD == null) ? null : rows.reduce((s, x) => s + (x.costUSD || 0), 0);
    md += `| ${r.provider}: \`${r.model}\` | ${pct(rows.filter((x) => x.success).length, n)} | ${pct(rows.filter((x) => x.firstTryValid).length, n)} | ${pct(rows.filter((x) => x.ok).length, n)} | ${rows.filter((x) => x.attempts === 2).length} | ${sec(median(lat))} | ${sec(p95(lat))} | ${sec(median(ttft))} | ${tin} / ${tout} | ${r.provider === 'gemini' ? 'free tier: $0' : '$0 (local)'} | ${r.provider === 'gemini' ? usd(paid) : '$0'} |\n`;
  }
  return md;
}

export async function loadRuns(dir = path.join(HERE, 'results')) {
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json')).sort();
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(dir, f), 'utf8'))));
}

export async function writeReport({ dir = path.join(HERE, 'results'), outFile = path.join(ROOT, 'RESULTS.md'), readme = path.join(ROOT, 'README.md') } = {}) {
  const runs = await loadRuns(dir);
  if (!runs.length) throw new Error(`No results in ${dir}. Run the benchmark first.`);
  const table = summaryTable(runs);
  let md = `# Benchmark results: translate selection to Sanskrit

Task set: \`bench/tasks.json\` (${runs[0].rows.length} inputs in English, Hindi and Sanskrit: simple sentences, questions, names, numbers, idioms, web text).
Every reply must be JSON matching \`SCHEMA\` in \`llm.js\`; an invalid reply is retried once with the validation errors.

${table}
**How to read this:** *Success* = valid JSON and the Sanskrit contains the expected key-word stems.
*Valid JSON* = the reply parses and passes the schema plus content checks (Devanagari in \`sanskrit\`, IAST in \`transliteration\`).
Latency is wall-clock time for the whole answer, including a retry if there was one; *first token* is when streaming starts.
Paid-tier cost uses \`PRICES\` in \`llm.js\`; Ollama runs locally, so it costs nothing per call.

## Per-task results
`;
  for (const r of runs) {
    md += `\n### ${r.provider}: \`${r.model}\` (run ${r.ranAt.slice(0, 16).replace('T', ' ')} UTC)\n\n| Task | Input | Result | Sanskrit | Latency |\n|---|---|---|---|---|\n`;
    for (const x of r.rows) {
      const res = x.success ? '✓' : x.requestError ? '✕ request error' : !x.ok ? '✕ invalid JSON' : `~ missing ${x.missing.join(', ')}`;
      md += `| ${x.id} ${x.kind} | ${x.text.replace(/\|/g, '/')} | ${res}${x.attempts === 2 ? ' (retried)' : ''} | ${(x.sanskrit || x.requestError || '').replace(/\|/g, '/').replace(/\n/g, ' ')} | ${sec(x.latencyMs)} |\n`;
    }
  }
  await writeFile(outFile, md);
  // Also put the summary table in the README, between the RESULTS markers.
  if (readme) {
    try {
      const rd = await readFile(readme, 'utf8');
      const re = /(<!-- RESULTS:START -->)[\s\S]*?(<!-- RESULTS:END -->)/;
      if (re.test(rd)) await writeFile(readme, rd.replace(re, `$1\n${table}\nFull per-task results: [RESULTS.md](RESULTS.md)\n$2`));
    } catch { /* no README */ }
  }
  return { outFile, table };
}
