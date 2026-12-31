'use strict';
/* ============================================================
 * 真人房间制棋牌 · 开源同款前端（base.js + app.js）
 * 后端接口见 docs/API.md，规则引擎见 src/engine.js
 * 仅使用体验筹码，纯娱乐，不可购买/兑换/提现。
 * ============================================================ */
const API = '';                       // 部署在同一个域名下留空；前后端分开部署时填后端地址，如 https://xxx.example.com
const POLL = 1500;                    // 轮询间隔（毫秒）
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const TYPE_META = {
  niu: { ico: '🐮', name: '牛牛', tip: '2-8 人 · 抢庄下注' },
  jh: { ico: '🌸', name: '炸金花', tip: '2-8 人 · 抢庄下注' },
  g21: { ico: '🂡', name: '二十一点', tip: '2-8 人 · 要牌停牌' },
  g510: { ico: '🀄', name: '五百一千', tip: '2-8 人 · 彩池通吃' },
  ddz: { ico: '🃏', name: '斗地主', tip: '3 人 · 出完收池' },
};
const PHASE_TEXT = { waiting: '等待开局', dealing: '发牌中', bid: '抢庄', bet: '下注', reveal: '咪牌开牌', hit: '要牌停牌', play: '出牌', result: '本局结束', closed: '已结束' };

const S = {
  token: localStorage.getItem('cardroom_token') || '',
  me: JSON.parse(localStorage.getItem('cardroom_me') || 'null'),
  view: 'lobby',
  lobby: null,
  room: null,
  code: '',
  selType: 'niu',
  baseBet: 1,
  minChips: 10,
  betInput: '',
  chat: '',
  dealAt: 0,
  timer: null,
};

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

async function api(path, body) {
  const opt = { method: body ? 'POST' : 'GET', headers: {} };
  if (body) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  if (S.token) opt.headers.Authorization = 'Bearer ' + S.token;
  const res = await fetch(API + path, opt);
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!data) throw new Error('后端无响应，检查 server.js 是否已启动');
  if (!data.ok) throw new Error(data.message || '操作失败');
  return data;
}

/* ---------------- 牌面 ---------------- */
function rankName(r) { return r === 1 ? 'A' : r === 11 ? 'J' : r === 12 ? 'Q' : r === 13 ? 'K' : String(r); }
function cardHTML(code, back) {
  if (back) return '<div class="pcard back">✳</div>';
  const c = String(code);
  if (c[0] === 'j') {
    const big = c === 'j17';
    return '<div class="pcard red"><span class="ck">' + (big ? '大' : '小') + '</span><span class="cs">王</span></div>';
  }
  const suit = SUIT[c[0]] || '';
  const rank = rankName(Number(c.slice(1)));
  const red = c[0] === 'h' || c[0] === 'd';
  return '<div class="pcard' + (red ? ' red' : '') + '"><span class="ck">' + rank + '</span><span class="cs">' + suit + '</span></div>';
}
function xsCard(code) {
  if (!code) return '';
  const c = String(code);
  const suit = c[0] === 'j' ? '' : SUIT[c[0]] || '';
  const rank = c[0] === 'j' ? (c === 'j17' ? '大王' : '小王') : rankName(Number(c.slice(1)));
  const red = c[0] === 'h' || c[0] === 'd' || c[0] === 'j';
  return '<div class="pcard xs' + (red ? ' red' : '') + '"><span class="ck">' + rank + '</span><span class="cs">' + suit + '</span></div>';
}
function bjVal(cards) {
  let sum = 0, aces = 0;
  for (const c of cards) {
    if (String(c)[0] === 'j') { sum += 10; continue; }
    const r = Number(String(c).slice(1));
    if (r === 1) { aces += 1; sum += 11; continue; }
    sum += r >= 10 ? 10 : r;
  }
  while (sum > 21 && aces > 0) { sum -= 10; aces -= 1; }
  return sum;
}
function phaseBadge(phase) {
  if (phase === 'waiting') return '<span class="badge wait">等待</span>';
  if (phase === 'result') return '<span class="badge result">结算</span>';
  return '<span class="badge">' + (PHASE_TEXT[phase] || phase) + '</span>';
}
