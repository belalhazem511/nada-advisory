import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const cwd = process.cwd();
const tempRoot = mkdtempSync(path.join(tmpdir(), 'nada-auth-qa-'));
const appDir = path.join(tempRoot, 'app');
const dataDir = path.join(tempRoot, 'data');
const mediaDir = path.join(tempRoot, 'media');
const certPath = path.join(tempRoot, 'cert.pem');
const keyPath = path.join(tempRoot, 'key.pem');
const origin = 'https://localhost:3443';

const EXCLUDED_TOP = new Set([
  '.env', '.env.local', '.env.production', '.env.development',
  '.git', '.next', '.nada-data', 'node_modules', '.vercel',
  'playwright-report', 'test-results', 'blob-report',
]);

function shouldCopy(src) {
  const base = path.basename(src);
  if (EXCLUDED_TOP.has(base)) return false;
  if (base.startsWith('.env')) return false;
  if (base.startsWith('tmp_') || base.startsWith('tmp-')) return false;
  return true;
}

function copyProject() {
  cpSync(cwd, appDir, { recursive: true, filter: shouldCopy });
}

function cleanEnv() {
  const env = { ...process.env };
  for (const key of [
    'DATABASE_CONNECTION_STRING','DB_SCHEMA','STORE_DRIVER','NADA_DATA_DIR','MEDIA_ROOT','MEDIA_URL_BASE',
    'ADMIN_PASSWORD','ADMIN_SESSION_SECRET','SMTP_HOST','SMTP_PORT','SMTP_SECURE','SMTP_USER','SMTP_PASSWORD','SMTP_PASS',
    'NOTIFY_FROM','NOTIFY_TO','APP_PASSWORD','APP_URL','BASE_URL','NEXT_PUBLIC_SITE_URL','CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET','CLOUDINARY_SECRET','CLOUDINARY_FOLDER','CLOUDINARY_DELIVERY_ORIGINS',
    'VERCEL','VERCEL_URL','VERCEL_BRANCH_URL','VERCEL_ENV','VERCEL_PROJECT_PRODUCTION_URL','PREVIEW_ALLOWED_ORIGINS',
  ]) delete env[key];

  const pwExec = process.env.PW_EXECUTABLE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const base = {
    ...env,
    STORE_DRIVER: 'json',
    NADA_DATA_DIR: dataDir,
    MEDIA_ROOT: mediaDir,
    NEXT_PUBLIC_SITE_URL: origin,
    BASE_URL: origin,
    AUTH_QA: '1',
    PW_EXECUTABLE_PATH: pwExec,
    ADMIN_PASSWORD: randomBytes(24).toString('hex'),
    ADMIN_SESSION_SECRET: randomBytes(32).toString('hex'),
    SMTP_HOST: '',
    SMTP_PORT: '',
    SMTP_SECURE: '',
    SMTP_USER: '',
    SMTP_PASSWORD: '',
    APP_PASSWORD: '',
    NOTIFY_FROM: '',
    NOTIFY_TO: '',
    CLOUDINARY_CLOUD_NAME: '',
    CLOUDINARY_API_KEY: '',
    CLOUDINARY_API_SECRET: '',
    CLOUDINARY_SECRET: '',
    CLOUDINARY_FOLDER: '',
    DATABASE_CONNECTION_STRING: '',
    DB_SCHEMA: '',
  };
  // npm ci must install devDependencies (needed for build/tools) even though
  // build/start run in production mode. Keep envs separate.
  const ciEnv = { ...base };
  delete ciEnv.NODE_ENV;
  const prodEnv = { ...base, NODE_ENV: 'production' };
  return { ciEnv, prodEnv };
}

function run(cmd, args, env, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: appDir, env, stdio: 'inherit', shell: process.platform === 'win32', ...options });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`QA command failed (${cmd} ${args.join(' ')}): ${code ?? `signal ${signal}`}`));
    });
  });
}

function runNode(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: appDir, env, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`QA command failed (node ${args.join(' ')}): ${code ?? `signal ${signal}`}`));
    });
  });
}

function waitForExit(child, timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, timeoutMs);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
}

async function main() {
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  copyProject();
  const env = cleanEnv();

  let server;
  let proxy;
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (proxy) {
      try { await new Promise((resolve) => proxy.close(() => resolve())); } catch {}
    }
    if (server && server.exitCode === null) {
      try { server.kill(); } catch {}
      await waitForExit(server, 5000);
    }
  };

  const { ciEnv, prodEnv } = env;
  try {
    console.log('QA: temp project prepared at ' + appDir);
    console.log('QA: running npm ci in temp copy');
    await run('npm', ['ci'], ciEnv);

  const openssl = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
  const generated = spawnSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certPath, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  if (generated.status !== 0) throw new Error('Test certificate generation failed');

    const nextBin = path.join(appDir, 'node_modules', 'next', 'dist', 'bin', 'next');
    if (!existsSync(nextBin)) throw new Error('Next.js binary not found after npm ci');

    console.log('QA: building production app in temp copy');
    await runNode([nextBin, 'build', '--webpack'], prodEnv);

    console.log('QA: starting production server in temp copy');
    server = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', '3444'], {
      cwd: appDir,
      env: prodEnv,
      stdio: 'inherit',
    });
    server.on('error', (err) => console.error('[qa] server process error', err.message));

    proxy = https.createServer({ key: await readFile(keyPath), cert: await readFile(certPath) }, (req, res) => {
      let responded = false;
      const safeWriteHead = (status, headers) => {
        if (responded || res.headersSent || res.writableEnded) return;
        responded = true;
        try { res.writeHead(status, headers); } catch {}
      };
      const safeFail = () => {
        if (res.writableEnded) return;
        if (!res.headersSent && !responded) {
          responded = true;
          try { res.writeHead(502); } catch { try { res.destroy(); } catch {} return; }
        }
        try { res.end(); } catch { try { res.destroy(); } catch {} }
      };

      const upstream = http.request({
        hostname: '127.0.0.1',
        port: 3444,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, 'x-forwarded-proto': 'https' },
      }, (response) => {
        safeWriteHead(response.statusCode || 502, response.headers);
        if (res.writableEnded) { response.destroy(); return; }
        response.pipe(res);
        response.on('error', () => { try { res.destroy(); } catch {} });
      });

      upstream.on('error', () => { safeFail(); });
      res.on('close', () => { if (!res.writableEnded) { try { upstream.destroy(); } catch {} } });
      req.on('error', () => { try { upstream.destroy(); } catch {} safeFail(); });
      req.pipe(upstream);
    });

    proxy.on('clientError', (_err, socket) => { try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch { try { socket.destroy(); } catch {} } });
    proxy.on('error', (err) => console.error('[qa] proxy error', err.message));

    await new Promise((resolve) => proxy.listen(3443, '127.0.0.1', resolve));
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      try { const r = await fetch('http://127.0.0.1:3444/admin'); if (r.status > 0) { ready = true; break; } } catch {}
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!ready) throw new Error('QA server did not start');

    console.log('QA: running Playwright auth suite with Edge');
    await runNode([path.join(appDir, 'tests', 'behavior.mjs')], prodEnv);
    console.log('PASS auth-browser-runner completed');
  } finally {
    await shutdown();
    const rel = path.relative(tmpdir(), tempRoot);
    if (!rel.startsWith('nada-auth-qa-') || rel.includes('..')) throw new Error(`Unexpected QA cleanup path: ${tempRoot}`);
    rmSync(tempRoot, { recursive: true, force: true });
    console.log('QA: cleaned temp directory');
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
