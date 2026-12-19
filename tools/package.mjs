#!/usr/bin/env node
// `npm run package`: builds dist/sanskritam-<version>.zip for the Chrome Web Store.
// Only the files the extension needs go in (no tests, benchmark, videos, .env or keys), and every file
// that the manifest, pages or scripts refer to is checked to be inside the ZIP.
import { readFile, mkdir, rm, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = [
  'manifest.json', 'LICENSE',
  'background.js', 'content.js', 'llm.js', 'voice.js', 'lessons.js',
  'options.html', 'options.css', 'options.js',
  'popup.html', 'popup.css', 'popup.js',
  'mic.html', 'mic.js',
  'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png',
  'fonts/NotoSansDevanagari-400.woff2', 'fonts/NotoSansDevanagari-700.woff2', 'fonts/OFL-LICENSE.txt',
];
const exists = async (f) => !!(await stat(path.join(ROOT, f)).catch(() => null));
const problems = [];

const manifest = JSON.parse(await readFile(path.join(ROOT, 'manifest.json'), 'utf8'));
if (manifest.manifest_version !== 3) problems.push('manifest_version must be 3');
if ((manifest.description || '').length > 132) problems.push(`description is ${manifest.description.length} characters (max 132)`);
if ((manifest.name || '').length > 75) problems.push('name is longer than 75 characters');

// Files the manifest refers to.
const refs = new Set([
  ...Object.values(manifest.icons || {}), ...Object.values(manifest.action?.default_icon || {}),
  manifest.background?.service_worker, manifest.options_page, manifest.side_panel?.default_path,
  ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
].filter(Boolean));
// Files the pages and scripts refer to: src/href, imports, getURL(...), url(...).
for (const f of FILES.filter((x) => /\.(html|js|css)$/.test(x))) {
  const text = await readFile(path.join(ROOT, f), 'utf8');
  const re = /(?:src|href)="([^"#:]+\.(?:js|css|html|png))"|from '\.\/([^']+)'|getURL\('([^'$]+)'\)|url\(['"]?([^'")]+\.(?:woff2|png))['"]?\)/g;
  for (const m of text.matchAll(re)) refs.add((m[1] || m[2] || m[3] || m[4]).replace(/^\.\//, ''));
}
for (const r of refs) if (!FILES.includes(r)) problems.push(`${r} is used but not in the package list`);
for (const f of FILES) if (!(await exists(f))) problems.push(`${f} is missing`);
// Nothing that looks like a key may ship.
for (const f of FILES.filter((x) => /\.(js|html|json)$/.test(x))) {
  const text = await readFile(path.join(ROOT, f), 'utf8');
  if (/AIza[0-9A-Za-z_-]{30,}/.test(text)) problems.push(`${f} contains something that looks like a Google API key`);
}
// Every script must parse (a syntax error would break the extension after upload).
for (const f of FILES.filter((x) => x.endsWith('.js'))) {
  try { execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' }); }
  catch (e) { problems.push(`${f} has a syntax error: ${String(e.stderr || e.message).split('\n').slice(0, 3).join(' ')}`); }
}
if (problems.length) { console.error('✕ Not packaged:\n- ' + problems.join('\n- ')); process.exit(1); }

const out = process.env.PACKAGE_OUT || path.join(ROOT, 'dist', `sanskritam-${manifest.version}.zip`);
await mkdir(path.dirname(out), { recursive: true });
await rm(out, { force: true });
execFileSync('zip', ['-q', '-X', out, ...FILES], { cwd: ROOT, stdio: 'inherit' });
const kb = ((await stat(out)).size / 1024).toFixed(0);
console.log(`✓ dist/sanskritam-${manifest.version}.zip (${FILES.length} files, ${kb} KB)\n  Upload it at https://chrome.google.com/webstore/devconsole`);
