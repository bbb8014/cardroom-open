'use strict';
/* ---------------- 视图：登录 ---------------- */
function viewLogin() {
  return `
  <div class="top"><div class="brand">真人房间制棋牌<small>开源同款 · 体验筹码·纯娱乐</small></div></div>
  <div class="box login-card">
    <div class="logo">🃏</div>
    <h2>起个昵称就能上桌</h2>
    <p class="muted" style="margin:0 0 14px">同一昵称再次进入会保留你的筹码</p>
    <input id="nick" class="field" maxlength="12" placeholder="2-12 个字，例如 阿甲" autocomplete="off">
    <button class="btn btn-primary" id="btnLogin" data-act="login" style="width:100%;margin-top:12px">进入大厅</button>
  </div>
  <div class="hint">本页面演示的牌局由服务端真随机洗牌，无机器人、无胜率干预；筹码仅系统赠送，不可购买、兑换或提现。</div>`;
}

/* ---------------- 视图：大厅 ---------------- */
function viewLobby() {
  const lob = S.lobby || { types: [], chips: 0, baseBets: [1, 2, 5], entryChips: [10, 20, 50] };
  const types = lob.types || [];
  const cards = types.map((t) => {
    const meta = TYPE_META[t.type] || { ico: '🎴', name: t.name, tip: '' };
    const online = (t.rooms || []).filter((r) => r.phase !== 'closed').length;
    return `<button class="game ${S.selType === t.type ? 'on' : ''}" data-act="pick" data-type="${t.type}">
        <span class="cnt">${online} 桌</span>
        <div class="ico">${meta.ico}</div>
        <div class="nm">${esc(meta.name)}</div>
        <div class="sub">${meta.tip}</div>
      </button>`;
  }).join('');

  const roomRows = [];
  (types || []).forEach((t) => {
    (t.rooms || []).filter((r) => r.phase !== 'closed').forEach((r) => {
      roomRows.push(`<div class="roomline">
        <div class="grow"><div class="code">${r.code}</div>
        <div class="muted">${esc((TYPE_META[r.type] || {}).name || '')} · 底注 ${r.baseBet} · 入场≥${r.minChips} · ${r.players}/${r.max} 人</div></div>
        ${phaseBadge(r.phase)}
        <button class="btn btn-outline btn-sm" data-act="join" data-code="${r.code}">进房</button>
      </div>`);
    });
  });

  return `
  <div class="top">
    <div class="brand">真人房间制棋牌<small>${esc(S.me ? S.me.nickname : '')} · 大厅</small></div>
    <div class="chips">🪙 ${lob.chips} 筹码</div>
  </div>
  <div class="box">
    <h2>① 选玩法</h2>
    <div class="games">${cards || '<div class="muted">玩法加载中…</div>'}</div>
  </div>
  <div class="box">
    <h2>② 开房设置</h2>
    <div class="row" style="margin-bottom:8px"><span class="muted" style="width:64px">底注</span>
      <div class="seg">${(lob.baseBets || [1, 2, 5]).map((n) => `<button class="chip ${S.baseBet === n ? 'on' : ''}" data-act="baseBet" data-v="${n}">${n}</button>`).join('')}</div>
    </div>
    <div class="row" style="margin-bottom:10px"><span class="muted" style="width:64px">最低入场</span>
      <div class="seg">${(lob.entryChips || [10, 20, 50]).map((n) => `<button class="chip ${S.minChips === n ? 'on' : ''}" data-act="minChips" data-v="${n}">≥${n}</button>`).join('')}</div>
    </div>
    <button class="btn btn-primary" style="width:100%" data-act="create">开 ${esc((TYPE_META[S.selType] || {}).name || '')} 房</button>
  </div>
  <div class="box">
    <h2>③ 输房号进桌</h2>
    <div class="chat-input" style="margin-top:0">
      <input id="codeInput" inputmode="numeric" maxlength="6" placeholder="6 位房号" value="${esc(S.code)}">
      <button class="btn btn-outline" data-act="joinInput">进房</button>
    </div>
    <div class="roomlist">${roomRows.join('') || '<div class="muted" style="margin-top:10px">暂时还没有开着的房间，先开一桌等好友</div>'}</div>
  </div>
  <div class="hint">人到齐点「立即发牌」开局；中途进来的人本局旁观、下一局自动补位。</div>
  <div style="text-align:right"><button class="btn btn-outline btn-sm" data-act="logout">换个昵称</button></div>`;
}

/* ---------------- 视图：房间 ---------------- */
function seatCells(r) {
  const cells = [];
  for (let i = 0; i < r.max; i += 1) {
    const s = r.seats[i];
    if (!s) { cells.push('<div class="seat" style="opacity:.45"><div class="av">＋</div><div class="nm">空位</div></div>'); continue; }
    const st = [];
    if (r.phase === 'result') st.push(s.delta > 0 ? '赢 +' + s.delta : s.delta < 0 ? '输 ' + s.delta : '打平');
    else if (r.phase === 'waiting') st.push(s.ready ? '已准备' : '未准备');
    else if (r.type === 'ddz') st.push(s.count + ' 张' + (r.turn === s.seat ? ' · 出牌' : ''));
    else st.push(s.inRound ? (s.bet > 0 ? '注' + s.bet : s.bid >= 0 ? (s.bid ? '抢' + s.bid + '倍' : '不抢') : '') : '旁观');
    cells.push(`<div class="seat ${s.me ? 'me' : ''}">
      <div class="av">${esc(s.avatar || '🧑')}</div>
      <div class="nm">${esc(s.nick)}${s.isBanker ? '<span class="bank">庄</span>' : ''}${r.type === 'ddz' && i === r.landlord ? '<span class="bank">地主</span>' : ''}</div>
      <div class="st">${st.filter(Boolean).join(' ') || '&nbsp;'}</div>
      ${s.cards && s.cards.length ? '<div class="cards" style="margin-top:4px;gap:3px">' + s.cards.map((c) => xsCard(c)).join('') + '</div>' : ''}
    </div>`);
  }
  return cells.join('');
}

function waitingBody(r) {
  const rows = r.seats.map((s) => `<div class="srow">
      <span class="sav">${esc(s.avatar || '🧑')}</span>
      <span class="snm">${esc(s.nick)}${s.me ? '（我）' : ''}</span>
      <span class="sst">${s.ready ? '已准备' : '未准备'} · ${s.chips} 筹码</span>
    </div>`).join('');
  const empties = Math.min(2, Math.max(0, r.max - r.seats.length));
  let emptyRows = '';
  for (let i = 0; i < empties; i += 1) emptyRows += '<div class="srow empty"><span class="sav">＋</span><span class="snm">空位</span><span class="sst">等好友进来</span></div>';

  const mine = r.my || {};
  return `<div class="seatlist">${rows}${emptyRows}</div>
    <div class="actions">
      <button class="btn ${mine.ready ? 'btn-outline' : 'btn-primary'}" data-act="ready">${mine.ready ? '取消准备' : '准备'}</button>
      <button class="btn btn-warn" data-act="start">立即发牌</button>
      <button class="btn btn-outline" data-act="leave">离开</button>
    </div>
    <div class="note" style="margin-top:8px">当前 ${r.seats.length} 人 · 本玩法 ${r.min}-${r.max} 人 · 至少 ${r.min} 人且筹码≥${r.minChips} 才能开局</div>`;
}

function tableCenter(r) {
  if (r.phase === 'dealing') return '<div class="deck">' + Array.from({ length: 5 }).map(() => '<div class="pcard back"></div>').join('') + '</div><div class="dealing">快速发牌中…</div>';
  if (r.phase === 'bid') {
    const done = r.seats.filter((s) => s.inRound && s.bid >= 0).length;
    const total = r.seats.filter((s) => s.inRound).length;
    return `<div class="pot">抢庄中 ${done}/${total}</div><div class="note">用筹码报抢庄倍数，最高者坐庄（同倍随机）</div>`;
  }
  if (r.phase === 'bet') {
    return `<div class="pot">彩池 ${r.pot || 0}</div><div class="note">${r.mode === 'plain' ? '各自下注进彩池，点数最高通吃' : '庄家不动，闲家下注 ' + r.betMin + '-' + r.betMax + ' 筹码'}</div>`;
  }
  if (r.phase === 'reveal') return `<div class="pot">彩池 ${r.pot || 0}</div><div class="note">咪牌后开牌，全员开牌即结算</div>`;
  if (r.phase === 'hit') return `<div class="pot">彩池 ${r.pot || 0}</div><div class="note">各自要牌/停牌，停完与庄家比点</div>`;
  if (r.phase === 'play') {
    const last = (r.lastCards || []).length ? '<div class="cards">' + r.lastCards.map((c) => xsCard(c)).join('') + '</div>' : '<div class="note">本轮由你领出</div>';
    const who = r.lastOwner >= 0 && r.seats[r.lastOwner] ? esc(r.seats[r.lastOwner].nick) + ' 出：' : '';
    return `<div class="note">${who}</div>${last}<div class="pot" style="font-size:13px">彩池 ${r.pot || 0}</div>`;
  }
  if (r.phase === 'result') {
    const txt = (r.result && (r.result.text || (r.result.lines || []).join(' · '))) || '本局结束';
    return `<div class="note">${esc(txt)}</div>`;
  }
  return '';
}

function tableActions(r) {
  const mine = r.my || {};
  const btn = (label, act, cls, extra) => `<button class="btn ${cls || 'btn-outline'}" data-act="${act}" ${extra || ''}>${label}</button>`;
  if (r.phase === 'waiting') return `<button class="btn btn-primary" data-act="ready">${mine.ready ? '取消准备' : '准备'}</button><button class="btn btn-warn" data-act="start">立即发牌</button><button class="btn btn-outline" data-act="leave">离开</button>`;
  if (r.phase === 'dealing') return '<button class="btn btn-outline" data-act="leave">离开</button>';
  if (r.phase === 'bid') {
    if (!mine.inRound) return '<button class="btn btn-outline full" data-act="leave">本局旁观 · 下一局自动上桌</button>';
    if (mine.bid >= 0) return '<button class="btn btn-outline full" disabled>已报 ' + (mine.bid ? mine.bid + ' 倍' : '不抢') + '</button>';
    const b = [1, 2, 3, 4].map((n) => btn(n + ' 倍', 'bid', 'btn-outline', `data-v="${n}"`)).join('');
    return b + '<button class="btn btn-primary" data-act="bid" data-v="0">不抢</button>';
  }
  if (r.phase === 'bet') {
    if (!mine.inRound) return '<button class="btn btn-outline full" data-act="leave">本局旁观</button>';
    if (r.seats[r.banker] && r.seats[r.banker].me) return '<button class="btn btn-outline full" disabled>你是庄家，等闲家下注</button>';
    if (mine.bet > 0) return '<button class="btn btn-outline full" disabled>已下注 ' + mine.bet + '</button>';
    const quick = [1, 5, 10, 20, 50].map((n) => btn(String(n), 'bet', 'btn-outline btn-sm', `data-v="${n}"`)).join('');
    return '<div class="row" style="flex-wrap:wrap;width:100%">' + quick + '</div>'
      + '<div class="row" style="width:100%"><input id="betAmt" class="field grow" inputmode="numeric" style="padding:9px 12px" placeholder="' + r.betMin + '-' + r.betMax + ' 筹码" value="' + esc(S.betInput) + '"><button class="btn btn-primary" data-act="betInput">确认下注</button></div>';
  }
  if (r.phase === 'reveal') {
    if (!mine.inRound) return '<button class="btn btn-outline full" data-act="leave">本局旁观</button>';
    if (mine.open) return '<button class="btn btn-outline full" disabled>已开牌，等其他人</button>';
    const out = [];
    if (['niu', 'jh'].includes(r.type)) out.push(btn('咪一张', 'peek', 'btn-outline'));
    out.push(btn('开牌', 'open', 'btn-primary'));
    return out.join('');
  }
  if (r.phase === 'hit') {
    if (r.seats[r.banker] && r.seats[r.banker].me) return '<button class="btn btn-outline full" disabled>庄家等闲家停牌后自动补牌</button>';
    if (mine.open) return '<button class="btn btn-outline full" disabled>你已停牌</button>';
    return btn('要牌', 'hit', 'btn-primary') + btn('停牌', 'stand', 'btn-warn');
  }
  if (r.phase === 'play') {
    if (r.turn !== mine.seat) return '<button class="btn btn-outline full" disabled>等 ' + esc((r.seats[r.turn] || {}).nick || '对家') + ' 出牌</button>';
    return '<button class="btn btn-primary" data-act="ddPlay">出选中的牌</button><button class="btn btn-outline" data-act="ddPass">不出</button>';
  }
  if (r.phase === 'result') return '<button class="btn btn-primary" data-act="again">再来一局</button><button class="btn btn-outline" data-act="leave">离开</button>';
  return '<button class="btn btn-outline" data-act="leave">离开</button>';
}

function myCardsArea(r) {
  const mine = r.my;
  if (!mine) return '';
  const cards = mine.cards || [];
  if (!cards.length) return '';
  const hideOwn = ['niu', 'jh'].includes(r.type) && r.phase !== 'result' && !mine.open;
  const shown = hideOwn ? Math.min(mine.peek || 0, cards.length) : cards.length;
  const html = cards.map((c, i) => (i >= shown ? cardHTML(c, true) : cardHTML(c, false).replace('<div class="pcard', '<div data-code="' + esc(c) + '" class="pcard'))).join('');
  let tag = '';
  if (r.phase === 'result') tag = mine.delta > 0 ? '赢 +' + mine.delta : mine.delta < 0 ? '输 ' + mine.delta : '打平';
  else if (r.type === 'g21') tag = '点数 ' + bjVal(cards);
  else if (r.type === 'ddz') tag = '手牌 ' + cards.length + ' 张';
  else if (mine.open) tag = '已开牌';
  else if (hideOwn) tag = '已咪 ' + shown + '/' + cards.length + ' 张';
  return `<div class="myarea"><div class="mytag">我${tag ? ' · ' + tag : ''}</div><div class="cards">${html}</div></div>`;
}

function viewRoom(r) {
  const isDdz = r.type === 'ddz';
  const log = (r.log || []).map((l) => `<div class="${l.kind === 'sys' ? 'sys' : ''}">${l.kind === 'chat' ? esc(l.nick) + '：' : ''}${esc(l.content)}</div>`).join('');
  return `
  <div class="top">
    <div class="brand">${esc(r.name)}<small>房号 ${r.code} · ${PHASE_TEXT[r.phase] || r.phase}</small></div>
    <div class="chips">🪙 ${S.lobby ? S.lobby.chips : ''}</div>
  </div>
  <div class="table">
    <div class="tbl-meta"><span>房号 <b>${r.code}</b></span><span>第 ${r.round || 0} 局 · 底注 ${r.baseBet}</span><span>入场≥${r.minChips}</span><span>${r.banker >= 0 && r.seats[r.banker] ? '庄 <b>' + esc(r.seats[r.banker].nick) + '</b> ×' + (r.bankerBid || 1) : '彩池 <b>' + (r.pot || 0) + '</b>'}</span></div>
    ${r.phase === 'waiting' ? '' : '<div class="seat-grid">' + seatCells(r) + '</div>'}
    ${r.phase === 'waiting' ? '' : '<div class="center">' + tableCenter(r) + '</div>'}
    ${r.phase === 'waiting' ? waitingBody(r) : ''}
    ${isDdz && r.phase !== 'waiting' && (r.bottom || []).length && r.my && r.my.seat === r.landlord ? '<div class="note" style="text-align:center">我的底牌：<span class="cards" style="display:inline-flex;vertical-align:middle">' + r.bottom.map((c) => xsCard(c)).join('') + '</span></div>' : ''}
    ${myCardsArea(r)}
    ${r.phase === 'waiting' ? '' : '<div class="actions">' + tableActions(r) + '</div>'}
  </div>
  <div class="chat">
    <h3>桌内聊天</h3>
    <div class="chat-log" id="chatLog">${log || '<div class="sys">还没有消息</div>'}</div>
    <div class="chat-input"><input id="chatInput" maxlength="120" placeholder="说点什么…" value="${esc(S.chat)}"><button class="btn btn-outline btn-sm" data-act="chat">发送</button></div>
  </div>
  <div class="hint" style="margin-top:12px">体验筹码仅娱乐，不可购买、兑换或提现；牌由服务端真随机洗牌。</div>`;
}

/* ---------------- 渲染 ---------------- */
function render() {
  const app = $('#app');
  if (!S.token || !S.me) { app.innerHTML = viewLogin(); return; }
  if (S.view === 'room' && S.room) { app.innerHTML = viewRoom(S.room); scrollChat(); return; }
  app.innerHTML = viewLobby();
}
function scrollChat() {
  const el = $('#chatLog');
  if (el) el.scrollTop = el.scrollHeight;
}

/* ---------------- 数据 ---------------- */
async function login() {
  const nick = ($('#nick') && $('#nick').value || '').trim();
  if (nick.length < 2) return toast('昵称至少 2 个字');
  const d = await api('/api/auth/guest', { nickname: nick });
  S.token = d.token; S.me = d.user;
  localStorage.setItem('cardroom_token', d.token);
  localStorage.setItem('cardroom_me', JSON.stringify(d.user));
  await loadLobby();
  startPoll();
}
async function loadLobby() {
  const d = await api('/api/game/lobby');
  S.lobby = d;
  S.me = Object.assign({}, S.me, { chips: d.chips });
  localStorage.setItem('cardroom_me', JSON.stringify(S.me));
}
async function loadRoom() {
  if (!S.room) return;
  const d = await api('/api/game/room?id=' + encodeURIComponent(S.room.id));
  S.room = d.room;
  if (typeof d.chips === 'number') S.lobby = Object.assign({}, S.lobby, { chips: d.chips });
}
function startPoll() {
  if (S.timer) return;
  S.timer = setInterval(async () => {
    try {
      if (S.view === 'room' && S.room) {
        await loadRoom();
        if (S.room && S.room.phase === 'closed') { toast('房局已结束'); leaveRoom(); return; }
        const focusId = document.activeElement && document.activeElement.id;
        render();
        if (focusId === 'betAmt') { const el = $('#betAmt'); if (el) el.focus(); }
      } else if (S.token) {
        await loadLobby();
        const focusId = document.activeElement && document.activeElement.id;
        render();
        if (focusId === 'codeInput') { const el = $('#codeInput'); if (el) el.focus(); }
      }
    } catch (e) { /* 轮询失败静默，下一轮重试 */ }
  }, POLL);
}
function stopPoll() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }

/* ---------------- 操作 ---------------- */
async function createRoom() {
  const d = await api('/api/game/room', { type: S.selType, baseBet: S.baseBet, minChips: S.minChips });
  S.room = d.room; S.view = 'room';
  await loadLobby();
  render();
  toast('房号 ' + d.room.code + '，发给好友进桌');
}
async function joinRoom(code) {
  const d = await api('/api/game/room', { code: String(code) });
  S.room = d.room; S.view = 'room';
  render();
}
function leaveRoom() {
  const id = S.room && S.room.id;
  S.room = null; S.view = 'lobby';
  if (id) api('/api/game/room/leave', { id }).catch(() => {});
  loadLobby().then(render).catch(() => render());
}
async function roomPost(path, body) {
  const d = await api('/api/game/room/' + path, Object.assign({ id: S.room.id }, body));
  if (d.room) S.room = d.room;
  await loadLobby();
  render();
  return d;
}

/* ---------------- 事件 ---------------- */
$('#app').addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  try {
    if (act === 'login') return await login();
    if (act === 'logout') { stopPoll(); S.token = ''; S.me = null; S.room = null; S.view = 'lobby'; localStorage.removeItem('cardroom_token'); localStorage.removeItem('cardroom_me'); render(); return; }
    if (act === 'pick') { S.selType = el.dataset.type; render(); return; }
    if (act === 'baseBet') { S.baseBet = Number(el.dataset.v); render(); return; }
    if (act === 'minChips') { S.minChips = Number(el.dataset.v); render(); return; }
    if (act === 'create') return await createRoom();
    if (act === 'join') return await joinRoom(el.dataset.code);
    if (act === 'joinInput') { const v = ($('#codeInput') || {}).value || ''; if (!v.trim()) return toast('先填 6 位房号'); return await joinRoom(v.trim()); }
    if (act === 'ready') return await roomPost('ready', { ready: !(S.room.my && S.room.my.ready) });
    if (act === 'start') return await roomPost('ready', { ready: true, start: true });
    if (act === 'leave') return leaveRoom();
    if (act === 'bid') return await roomPost('action', { action: 'bid', bid: Number(el.dataset.v) });
    if (act === 'bet') return await roomPost('action', { action: 'bet', amount: Number(el.dataset.v) });
    if (act === 'betInput') {
      const v = ($('#betAmt') || {}).value || '';
      S.betInput = v;
      if (!v.trim()) return toast('填个下注数额');
      const d = await roomPost('action', { action: 'bet', amount: Number(v) });
      S.betInput = '';
      if (d) toast('已下注 ' + v);
      return;
    }
    if (act === 'peek') return await roomPost('action', { action: 'peek' });
    if (act === 'open') return await roomPost('action', { action: 'open' });
    if (act === 'hit') return await roomPost('action', { action: 'hit' });
    if (act === 'stand') return await roomPost('action', { action: 'stand' });
    if (act === 'again') { S.room = null; S.view = 'lobby'; await loadLobby(); render(); return; }
    if (act === 'ddPlay') {
      const picked = Array.from(document.querySelectorAll('.pcard.sel')).map((n) => n.dataset.code);
      if (!picked.length) return toast('先点手里的牌再出');
      return await roomPost('action', { action: 'ddPlay', cards: picked });
    }
    if (act === 'ddPass') return await roomPost('action', { action: 'ddPass' });
    if (act === 'chat') {
      const v = ($('#chatInput') || {}).value || '';
      if (!v.trim()) return;
      S.chat = '';
      return await roomPost('chat', { content: v.trim() });
    }
  } catch (e) { toast(e.message || '操作失败'); }
});

$('#app').addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id === 'betAmt') S.betInput = ev.target.value;
  if (id === 'chatInput') S.chat = ev.target.value;
  if (id === 'codeInput') S.code = ev.target.value;
});

/* 斗地主：点牌选中（仅出牌阶段） */
$('#app').addEventListener('click', (ev) => {
  const card = ev.target.closest('.pcard');
  if (!card) return;
  const box = card.closest('.myarea');
  if (!box || !S.room || S.room.phase !== 'play') return;
  card.classList.toggle('sel');
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    if (document.activeElement && document.activeElement.id === 'nick') login().catch((e) => toast(e.message));
    if (document.activeElement && document.activeElement.id === 'codeInput') { const v = document.activeElement.value.trim(); if (v) joinRoom(v).catch((e) => toast(e.message)); }
  }
});

/* ---------------- 启动 ---------------- */
(async () => {
  render();
  /* 方便截图/调试：?nick=昵称 自动以该昵称游客登录，?join=房号 直接进房 */
  const qs = new URLSearchParams(location.search);
  if (qs.get('nick')) {
    try {
      const d = await api('/api/auth/guest', { nickname: qs.get('nick') });
      S.token = d.token; S.me = d.user;
      localStorage.setItem('cardroom_token', d.token);
      localStorage.setItem('cardroom_me', JSON.stringify(d.user));
      await loadLobby();
      if (qs.get('join')) { await joinRoom(qs.get('join')); }
      render();
      startPoll();
      return;
    } catch (e) { toast(e.message || '自动登录失败'); }
  }
  if (!S.token) return;
  try {
    const me = await api('/api/me');
    S.me = me.user;
    await loadLobby();
    if (S.room) { try { await loadRoom(); S.view = 'room'; } catch (e) { S.room = null; S.view = 'lobby'; } }
    render();
    startPoll();
  } catch (e) {
    S.token = ''; S.me = null; localStorage.removeItem('cardroom_token');
    render();
  }
})();
