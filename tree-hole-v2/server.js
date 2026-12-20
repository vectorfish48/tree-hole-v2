const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const config = require('./src/config');
const { openDatabase, createPostRepository, validatePostInput } = require('./src/db');
const { getClientIp, lookupIpLocation } = require('./src/geo');

const db = openDatabase(config.databasePath);
const posts = createPostRepository(db);
const indexTemplate = fs.readFileSync(path.join(config.publicDir, 'index.html'), 'utf8');
const staticFiles = new Map([
  ['/styles.css', path.join(config.publicDir, 'styles.css')],
  ['/app.js', path.join(config.publicDir, 'app.js')],
]);

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml; charset=utf-8',
};

const rateLimitStore = new Map();

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(requestUrl.pathname);

  setSecurityHeaders(response);

  if (request.method === 'GET' && pathname === '/healthz') {
    return sendJson(response, 200, { ok: true, app: 'tree-hole-v2' });
  }

  if (pathname === '/' || pathname === '') {
    response.writeHead(302, { Location: `${config.basePath}/` });
    return response.end();
  }

  if (pathname === config.basePath) {
    response.writeHead(301, { Location: `${config.basePath}/` });
    return response.end();
  }

  if (request.method === 'GET' && pathname === `${config.basePath}/`) {
    return sendHtml(response, indexTemplate.replaceAll('%APP_BASE%', `${config.basePath}/`));
  }

  if (request.method === 'GET' && pathname.startsWith(`${config.basePath}/assets/`)) {
    const assetName = pathname.slice(`${config.basePath}/assets/`.length);
    return sendFile(response, path.join(config.publicDir, 'assets', assetName));
  }

  if (request.method === 'GET' && staticFiles.has(pathname.slice(config.basePath.length))) {
    return sendFile(response, staticFiles.get(pathname.slice(config.basePath.length)));
  }

  const endpoint = pathname.slice(config.basePath.length);

  if (request.method === 'GET' && endpoint === '/api/posts') {
    return sendJson(response, 200, {
      posts: posts.list(requestUrl.searchParams.get('limit')),
      stats: posts.stats(),
    });
  }

  if (request.method === 'POST' && endpoint === '/api/posts') {
    return handleCreatePost(request, response);
  }

  const likeMatch = endpoint.match(/^\/api\/posts\/(\d+)\/like$/);
  if (request.method === 'POST' && likeMatch) {
    return handleLike(request, response, Number(likeMatch[1]));
  }

  if (pathname.startsWith(`${config.basePath}/api/`)) {
    return sendJson(response, 404, { error: '接口不存在。' });
  }

  if (request.method === 'GET') {
    return sendHtml(response, renderNotFound(), 404);
  }

  return sendJson(response, 405, { error: '不支持的请求方法。' });
});

async function handleCreatePost(request, response) {
  const ip = getClientIp(request);
  if (!withinRateLimit(`post:${ip}`, 12, 60_000)) {
    return sendJson(response, 429, { error: '留言太频繁，请稍后再试。' });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return sendJson(response, error.status || 400, { error: error.message });
  }

  const validation = validatePostInput(body);
  if (!validation.valid) {
    return sendJson(response, 422, { error: '请检查留言内容。', fields: validation.errors });
  }

  const location = await lookupIpLocation(ip, config.geoLookupEnabled);
  const post = posts.create({
    ...validation.value,
    ipAddress: ip,
    ipProvince: location.province,
    ipMasked: location.masked,
  });

  return sendJson(response, 201, { post, stats: posts.stats() });
}

function handleLike(request, response, id) {
  if (!Number.isInteger(id) || id < 1) {
    return sendJson(response, 400, { error: '留言编号无效。' });
  }

  const ip = getClientIp(request);
  if (!withinRateLimit(`like:${ip}`, 60, 60_000)) {
    return sendJson(response, 429, { error: '点赞太频繁，请稍后再试。' });
  }

  const post = posts.like(id);
  if (!post) {
    return sendJson(response, 404, { error: '这条留言不存在。' });
  }

  return sendJson(response, 200, { post, stats: posts.stats() });
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let raw = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      raw += chunk;
      if (Buffer.byteLength(raw, 'utf8') > 32_768) {
        const error = new Error('请求内容过大。');
        error.status = 413;
        request.destroy();
        reject(error);
      }
    });
    request.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const error = new Error('请求格式无效。');
        error.status = 400;
        reject(error);
      }
    });
    request.on('error', reject);
  });
}

function withinRateLimit(key, max, windowMs) {
  const now = Date.now();
  const current = rateLimitStore.get(key);
  if (!current || now - current.startedAt >= windowMs) {
    rateLimitStore.set(key, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= max;
}

function sendFile(response, filePath) {
  const resolved = path.resolve(filePath);
  const allowedRoot = path.resolve(config.publicDir);
  if (!resolved.startsWith(`${allowedRoot}${path.sep}`)) {
    return sendJson(response, 403, { error: '禁止访问。' });
  }

  fs.readFile(resolved, (error, content) => {
    if (error) {
      return sendJson(response, 404, { error: '文件不存在。' });
    }
    response.writeHead(200, {
      'Content-Type': contentTypes[path.extname(resolved).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': resolved.includes(`${path.sep}assets${path.sep}`)
        ? 'public, max-age=86400'
        : 'no-cache',
    });
    response.end(content);
  });
}

function sendHtml(response, html, status = 200) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(html);
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(data));
}

function setSecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
}

function renderNotFound() {
  return `<!doctype html>
  <html lang="zh-CN">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>页面不存在 · 树洞</title>
      <link rel="stylesheet" href="${config.basePath}/styles.css">
    </head>
    <body class="not-found-page">
      <main class="not-found">
        <p class="eyebrow">404</p>
        <h1>这条小路没有通向树洞</h1>
        <p>也许是想访问的页面已经离开了。</p>
        <a class="primary-button" href="${config.basePath}/">回到树洞</a>
      </main>
    </body>
  </html>`;
}

server.listen(config.port, config.host, () => {
  console.log(`Tree Hole V2 is running at http://localhost:${config.port}${config.basePath}/`);
  console.log(`Student ID path: ${config.basePath}`);
  console.log(`Database: ${config.databasePath}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
