import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createApiHandler } from './server/paymentApi.js';
import { createMixDoctorHandler } from './server/mixDoctorApi.js';
import { createLeadsApiHandler } from './server/leadsApi.js';
import { createStemMasterHandler } from './server/stemMasterApi.js';
import { injectSeoMetaIntoHtml, resolveRequestOrigin } from './server/ogHtmlInjector.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');
const port = Number(process.env.PORT) || 8080;
const paystackSecretKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();
const geminiApiKey = (process.env.GEMINI_API_KEY || '').trim();
const stemGpuWorkerUrl = (process.env.STEM_GPU_WORKER_URL || '').trim();
const stemGpuWorkerToken = (process.env.STEM_GPU_WORKER_TOKEN || '').trim();
const stemGpuWorkerModel = (process.env.STEM_GPU_WORKER_MODEL || 'bs-roformer-htdemucs-v4').trim();

// Load Firebase project/database config for server-side Auth verification & Firestore transactions
let firebaseProjectId = process.env.GOOGLE_CLOUD_PROJECT || '';
let firestoreDatabaseId = '(default)';
try {
  const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (!firebaseProjectId && cfg.projectId) firebaseProjectId = cfg.projectId;
    if (cfg.firestoreDatabaseId) firestoreDatabaseId = cfg.firestoreDatabaseId;
  }
} catch {
  // Ignore config read errors
}

const handlePaymentApi = createApiHandler({
  paystackSecretKey,
  firebaseProjectId,
  firestoreDatabaseId,
});

const handleMixDoctorApi = createMixDoctorHandler({
  geminiApiKey,
});

const handleLeadsApi = createLeadsApiHandler({
  firebaseProjectId,
  firestoreDatabaseId,
});

const handleStemMasterApi = createStemMasterHandler({
  gpuWorkerUrl: stemGpuWorkerUrl,
  gpuWorkerToken: stemGpuWorkerToken,
  gpuWorkerModel: stemGpuWorkerModel,
});

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.xml']);

let cachedIndexHtml = null;
function loadIndexHtml() {
  const indexPath = path.join(distDir, 'index.html');
  if (cachedIndexHtml === null && fs.existsSync(indexPath)) {
    cachedIndexHtml = fs.readFileSync(indexPath, 'utf8');
  }
  return cachedIndexHtml;
}

const server = http.createServer(async (req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];

  if (rawUrl.startsWith('/api/')) {
    if (await handlePaymentApi(req, res, rawUrl)) return;
    if (await handleMixDoctorApi(req, res, rawUrl)) return;
    if (await handleLeadsApi(req, res, rawUrl)) return;
    if (await handleStemMasterApi(req, res, rawUrl)) return;
    res.writeHead(404, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(JSON.stringify({ error: 'Not Found' }));
    return;
  }

  let safePath;
  try {
    safePath = path.normalize(decodeURIComponent(rawUrl)).replace(/^(\.\.[/\\])+/, '');
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  let filePath = path.join(distDir, safePath === '/' ? 'index.html' : safePath);
  if (!filePath.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let isSpaHtmlRoute = false;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html');
    isSpaHtmlRoute = true;
  } else if (path.basename(filePath) === 'index.html') {
    isSpaHtmlRoute = true;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const shouldGzip = COMPRESSIBLE_EXTS.has(ext) && acceptEncoding.includes('gzip');

  // Inject route-specific OpenGraph / WhatsApp / Twitter / JSON-LD tags server-side for every HTML page
  if (isSpaHtmlRoute) {
    const template = loadIndexHtml();
    if (!template) {
      res.writeHead(500);
      res.end('App build missing');
      return;
    }
    const origin = resolveRequestOrigin(req);
    const renderedHtml = injectSeoMetaIntoHtml(template, rawUrl, origin);
    const bodyBuf = Buffer.from(renderedHtml, 'utf8');
    const headers = {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (shouldGzip) {
      const zipped = zlib.gzipSync(bodyBuf, { level: 6 });
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
      res.writeHead(200, headers);
      res.end(zipped);
    } else {
      res.writeHead(200, headers);
      res.end(bodyBuf);
    }
    return;
  }

  const isImmutableAsset =
    filePath.includes(`${path.sep}assets${path.sep}`) || filePath.includes(`${path.sep}og${path.sep}`);
  const cacheControl = isImmutableAsset ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';

  const headers = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  };

  if (shouldGzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(zlib.createGzip({ level: 6 })).pipe(res);
  } else {
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Afromaster Studio listening on port ${port}`);
});
