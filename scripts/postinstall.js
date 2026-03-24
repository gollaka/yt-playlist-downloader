#!/usr/bin/env node
// scripts/postinstall.js
// Downloads the latest yt-dlp binary into node_modules/youtube-dl-exec/bin/
// Runs automatically during `npm install` on Vercel and other CI environments.

const { execSync } = require('child_process');
const { mkdirSync, chmodSync, existsSync } = require('fs');
const { join } = require('path');
const https = require('https');
const fs = require('fs');

const binDir = join(__dirname, '../node_modules/youtube-dl-exec/bin');
const binPath = join(binDir, 'yt-dlp');

if (existsSync(binPath)) {
  console.log('[postinstall] yt-dlp binary already exists, skipping download.');
  process.exit(0);
}

mkdirSync(binDir, { recursive: true });

const url = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';
console.log('[postinstall] Downloading yt-dlp binary from GitHub…');

const file = fs.createWriteStream(binPath);
https.get(url, (res) => {
  // Follow redirect
  if (res.statusCode === 302 || res.statusCode === 301) {
    https.get(res.headers.location, (res2) => {
      res2.pipe(file);
      file.on('finish', () => {
        file.close();
        chmodSync(binPath, '755');
        console.log('[postinstall] yt-dlp downloaded and ready.');
      });
    });
  } else {
    res.pipe(file);
    file.on('finish', () => {
      file.close();
      chmodSync(binPath, '755');
      console.log('[postinstall] yt-dlp downloaded and ready.');
    });
  }
}).on('error', (err) => {
  console.error('[postinstall] Failed to download yt-dlp:', err.message);
  // Non-fatal: system yt-dlp may be available
});
