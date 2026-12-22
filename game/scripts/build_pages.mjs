import { execSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const distDir = join(process.cwd(), 'dist');

execSync('npm run build', { stdio: 'inherit' });

if (!existsSync(join(distDir, 'remaster', 'index.html'))) {
  throw new Error('Expected dist/remaster/index.html after Vite build.');
}

const redirectHtml = `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="refresh" content="0;url=./remaster/" />
  <title>大航海時代 II · 文藝復興油畫重製版</title>
  <script>location.replace('./remaster/' + location.search + location.hash);</script>
</head>
<body style="background:#141016;color:#e6c989;font-family:serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <a href="./remaster/" style="color:#e6c989;text-decoration:none;">正在進入《大航海時代 II · 文藝復興油畫重製版》…</a>
</body>
</html>
`;

const headersTxt = `/assets/*
  Cache-Control: public, max-age=31536000, immutable

/emulators/*
  Cache-Control: public, max-age=31536000, immutable

/*.wasm
  Content-Type: application/wasm
`;

writeFileSync(join(distDir, 'index.html'), redirectHtml, 'utf8');
writeFileSync(join(distDir, '_headers'), headersTxt, 'utf8');
console.log('[build:pages] Wrote dist/index.html (redirect -> ./remaster/) and dist/_headers');
