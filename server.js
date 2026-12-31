'use strict';
/**
 * 真人房间制棋牌 · 零依赖本地服务器
 *
 *   node server.js            # 默认 http://127.0.0.1:8787
 *   PORT=9000 node server.js  # 指定端口
 *
 * 数据只落在同目录 data.json（可删除重置），不需要数据库、不需要装任何依赖。
 * 牌局规则全部在 src/engine.js 里，本文件只负责：HTTP 解析、游客登录、静态文件、读写文档。
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const engine = require('./src/engine');

const PORT = Number(process.env.PORT || 8787);
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

/* ---------------- 文档（内存 + data.json 持久化） ---------------- */
function blankDoc() {
  return { users: [], gameRooms: [], gameSetting: { enable: true }, seq: { user: 0, room: 0 }, createdAt: Date.now() };
}
function loadDoc() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (d && Array.isArray(d.users)) return Object.assign(blankDoc(), d);
    }
  } catch (e) { console.warn('[warn] data.json 读取失败，已重建：', e.message); }
  return blankDoc();
}
let doc = loadDoc();
let saveTimer = null;
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { fs.writeFileSync(DATA_FILE, JSON.stringify(doc)); } catch (e) { console.warn('[warn] 写入 data.json 失败：', e.message); }
  }, 120);
}

/* ---------------- 响应封装（与云函数版同一口径） ---------------- */
const ok = (data = {}) => ({ status: 200, payload: { ok: true, ...data } });
const fail = (status, message) => ({ status, payload: { ok: false, message } });
const ROUTES = [];
const route = (method, pattern, handler) => ROUTES.push({ method, pattern, handler: wrap(handler) });

/* 401/403 等通过抛错表达，统一在这里转成 fail 响应 */
function wrap(handler) {
  return async (ctx) => {
    try { return await handler(ctx); } catch (e) {
      if (e && e.status) return fail(e.status, e.message);
      console.error('[error]', e);
      return fail(500, '服务异常，请稍后再试');
    }
  };
}

/* ---------------- 游客登录与身份 ---------------- */
const TOKENS = new Map(); // token -> userId
const RESERVED = ['admin', 'administrator', 'root', 'system', '管理员', '系统', '官方', '平台'];
const normNick = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 12);

function findUserByNick(nick) {
  const k = normNick(nick).toLowerCase();
  return k ? doc.users.find((u) => normNick(u.nickName).toLowerCase() === k) : null;
}
function tokenFor(userId) {
  for (const [t, id] of TOKENS) if (id === userId) return t;
  const t = crypto.randomBytes(18).toString('hex');
  TOKENS.set(t, userId);
  return t;
}
function requireUser(ctx) {
  const raw = String(ctx.headers.authorization || '');
  const token = raw.replace(/^Bearer\s+/i, '').trim();
  const uid = token && TOKENS.get(token);
  const u = uid != null && doc.users.find((x) => x.id === uid);
  if (!u) throw { status: 401, message: '请先登录昵称' };
  return u;
}
const guardBanned = (u) => { if (u.banned) throw { status: 403, message: '该账号已被限制进入桌游' }; };

route('POST', '/api/auth/guest', async (ctx) => {
  const nick = normNick(ctx.body.nickname);
  if (nick.length < 2) return fail(400, '昵称至少 2 个字');
  if (RESERVED.includes(nick.toLowerCase())) return fail(400, '该昵称不可用');
  let u = findUserByNick(nick);
  if (!u) {
    doc.seq.user = (Number(doc.seq.user) || 0) + 1;
    u = { id: doc.seq.user, nickName: nick, avatar: '🧑', chips: engine.DEFAULT_CHIPS, createdAt: Date.now() };
    doc.users.push(u);
    ctx.dirty = true;
  }
  return ok({ token: tokenFor(u.id), user: { id: u.id, nickname: u.nickName, chips: u.chips } });
});

route('GET', '/api/me', async (ctx) => {
  const u = requireUser(ctx);
  return ok({ user: { id: u.id, nickname: u.nickName, chips: u.chips } });
});

/* ---------------- 挂载牌局引擎 ---------------- */
engine.register(route, ok, fail, requireUser, guardBanned);

/* ---------------- HTTP ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(body);
}

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
    res.end();
    return;
  }
  if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);

  let body = {};
  if (req.method === 'POST') {
    const raw = await new Promise((resolve) => {
      let buf = '';
      req.on('data', (c) => { buf += c; if (buf.length > 1e6) req.destroy(); });
      req.on('end', () => resolve(buf));
      req.on('error', () => resolve(''));
    });
    try { body = raw ? JSON.parse(raw) : {}; } catch (e) { return send(res, 400, { ok: false, message: '请求体不是合法 JSON' }); }
  }

  const ctx = {
    method: req.method,
    path: url.pathname,
    headers: req.headers,
    body,
    query: Object.fromEntries(url.searchParams.entries()),
    doc,
    dirty: false,
  };

  const hit = ROUTES.find((r) => r.method === req.method && r.pattern === ctx.path);
  if (!hit) return send(res, 404, { ok: false, message: '接口不存在' });

  const out = await hit.handler(ctx);
  if (ctx.dirty) saveSoon();
  send(res, (out && out.status) || 200, (out && out.payload) || { ok: false, message: '空响应' });
});

server.listen(PORT, () => {
  console.log(`真人房间制棋牌已启动：http://127.0.0.1:${PORT}`);
  console.log(`数据文件：${DATA_FILE}（删掉即可重置）`);
});
