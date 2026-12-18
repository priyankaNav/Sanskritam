#!/usr/bin/env node
// Writes RESULTS.md (and the table in README.md) from bench/results/*.json.
//   node bench/report.mjs [resultsDir] [outFile]
import { writeReport } from './lib.mjs';
const [dir, outFile] = process.argv.slice(2);
try {
  const { outFile: f, table } = await writeReport({ ...(dir ? { dir } : {}), ...(outFile ? { outFile, readme: null } : {}) });
  console.log(table);
  console.log(`Wrote ${f}`);
} catch (e) { console.error(e.message); process.exit(1); }
