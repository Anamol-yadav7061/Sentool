#!/usr/bin/env node
/**
 * SENTOOL Lightweight Cross-Platform CLI
 * Commands:
 *   sentool version
 *   sentool doctor
 *   sentool health [url]
 *   sentool hash <file>
 *   sentool start
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const args = process.argv.slice(2);
const cmd = args[0] || 'help';
const rootDir = path.resolve(import.meta.dirname, '..');

function checkBinary(name) {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
    return out.split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
}

async function run() {
  if (cmd === 'version' || cmd === '-v' || cmd === '--version') {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    console.log(`SENTOOL v${pkg.version} (${process.platform}/${process.arch}, Node ${process.version})`);
    return;
  }

  if (cmd === 'doctor') {
    console.log('=== SENTOOL Environment Doctor ===');
    console.log(`Platform : ${process.platform} (${process.arch})`);
    console.log(`Node.js  : ${process.version}`);
    const major = Number(process.versions.node.split('.')[0]);
    console.log(`SQLite   : ${major >= 22 ? 'OK (built-in node:sqlite)' : 'REQUIRES Node 22+'}`);
    console.log(`Dist PWA : ${fs.existsSync(path.join(rootDir, 'dist', 'manifest.webmanifest')) ? 'OK' : 'Missing (run npm run build)'}`);
    const hasEng = fs.existsSync(path.join(rootDir, 'data', 'tessdata', 'eng.traineddata.gz')) || fs.existsSync(path.join(rootDir, 'data', 'tessdata', 'eng.traineddata'));
    const hasHin = fs.existsSync(path.join(rootDir, 'data', 'tessdata', 'hin.traineddata.gz')) || fs.existsSync(path.join(rootDir, 'data', 'tessdata', 'hin.traineddata'));
    const bundledLangs = [hasEng ? 'eng' : null, hasHin ? 'hin' : null].filter(Boolean);
    console.log(
      `OCR Data : ${bundledLangs.length > 0 ? `OK (${bundledLangs.join('+')})` : 'Not bundled (Tesseract.js downloads traineddata on first use, or populated from @tesseract.js-data/*)'}`
    );
    for (const bin of ['ffmpeg', 'ffprobe', 'tesseract', 'exiftool', 'tshark', 'python3', 'git']) {
      const found = checkBinary(bin);
      console.log(`${bin.padEnd(9)}: ${found ? `installed (${found})` : 'optional / not found'}`);
    }
    return;
  }

  if (cmd === 'health') {
    const targetUrl = args[1] || `http://${process.env.SENTOOL_HOST || '127.0.0.1'}:${process.env.PORT || 3000}/api/health`;
    const res = await fetch(targetUrl);
    if (!res.ok) {
      console.error(`Health check failed: HTTP ${res.status}`);
      process.exit(1);
    }
    const json = await res.json();
    console.log(JSON.stringify(json, null, 2));
    return;
  }

  if (cmd === 'hash') {
    const filePath = args[1];
    if (!filePath || !fs.existsSync(filePath)) {
      console.error('Usage: sentool hash <existing-file-path>');
      process.exit(1);
    }
    const data = fs.readFileSync(filePath);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    const sha512 = crypto.createHash('sha512').update(data).digest('hex');
    console.log(`File   : ${path.resolve(filePath)}`);
    console.log(`Bytes  : ${data.byteLength}`);
    console.log(`SHA-256: ${sha256}`);
    console.log(`SHA-512: ${sha512}`);
    return;
  }

  if (cmd === 'start') {
    const child = spawn(process.execPath, [path.join(rootDir, 'server.ts'), '--prod'], {
      cwd: rootDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        SENTOOL_HOST: process.env.SENTOOL_HOST || '127.0.0.1',
        PORT: process.env.PORT || '3000',
      },
    });
    child.on('exit', (code) => process.exit(code ?? 0));
    return;
  }

  console.log(`SENTOOL CLI — Usage:
  sentool version          Show version and runtime details
  sentool doctor           Inspect Node.js, PWA build, OCR data, and optional binaries
  sentool health [url]     Query running SENTOOL backend health endpoint
  sentool hash <file>      Compute read-only SHA-256 and SHA-512 digests locally
  sentool start            Start production localhost server (127.0.0.1:3000)`);
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
