#!/usr/bin/env node
// Serves the demo page at http://localhost:8080 (content scripts don't run on file:// pages by default).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 8080);
http.createServer(async (req, res) => {
  try {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(await readFile(path.join(here, 'index.html')));
  } catch (e) { res.writeHead(500); res.end(e.message); }
}).listen(PORT, () => console.log(`Demo page: http://localhost:${PORT}  (Ctrl+C to stop)`));
