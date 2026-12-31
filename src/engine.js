'use strict';
/**
 * 休闲桌游 v3 —— 真人房间制对决（无机器人 · 真随机 · 筹码下注抢庄）
 *
 * 规则
 * - 开房得 6 位房号，好友输房号进同一间；牛牛 / 炸金花 / 二十一点 / 五百一千 支持 2–8 人，
 *   斗地主 3 人。
 * - 达到房间最低人数（2 人，斗地主 3 人）且全员点「开始」，即刻发牌；开局后进来的人
 *   自动补位、本局旁观，下一局跟着参与，位置坐满为止。
 * - 每间房有最低入场筹码（默认 10，可选 10 / 20 / 50）与底注（1 / 2 / 5，开房时可选）。
 * - 庄家玩法：发牌 → 用筹码抢庄（1~4 倍，也可不抢）→ 闲家下注（1~50 筹码）→ 咪牌/要牌
 *   → 开牌比点，庄家与每个闲家单独结算：下注 × 牌型倍数 × 抢庄倍数。
 * - 比点玩法（五百一千）：各自下注进彩池，最高点通吃。
 * - 斗地主：3 人，底注×2 入场，先出完者收彩池。
 * - 牌全部由服务端真随机洗牌发牌，无任何胜率干预；客户端只拿自己的牌。
 * - 体验筹码仅系统赠送与补给，不可购买、兑换、提现、转让，纯娱乐。
 */

const TYPES = {
  niu: { name: '牛牛', mode: 'banker', min: 2, max: 8 },
  jh: { name: '炸金花', mode: 'banker', min: 2, max: 8 },
  g21: { name: '二十一点', mode: 'banker', min: 2, max: 8 },
  g510: { name: '五百一千', mode: 'plain', min: 2, max: 8 },
  ddz: { name: '斗地主', mode: 'ddz', min: 3, max: 3 },
};

const DEFAULT_CHIPS = 500;
const BASE_BETS = [1, 2, 5];
const ENTRY_CHIPS = [10, 20, 50];
const BET_MIN = 1;
const BET_MAX = 50;
const BID_MAX = 4;
const BID_WINDOW = 15000;
const BET_WINDOW = 15000;
const OPEN_WINDOW = 30000;
const TURN_WINDOW = 75000;
const IDLE_RESET = 600000;
const LOG_MAX = 40;
const TOPUP = 100;

const now = () => Date.now();
const round2 = (v) => Math.round(Number(v) * 100) / 100;
const toInt = (v, d = 0) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? n : d; };

/* ---------------- 牌 ---------------- */
const SUITS = ['s', 'h', 'd', 'c'];
const isJoker = (c) => c[0] === 'j';
const suitOf = (c) => (isJoker(c) ? '' : c[0]);
const rankOf = (c) => Number(c.slice(1));

function newDeck() {
  const d = [];
  for (const s of SUITS) for (let r = 1; r <= 13; r++) d.push(s + r);
  d.push('j16', 'j17');
  return d;
}
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function ddV(r) { if (r >= 16) return r; if (r === 2) return 15; if (r === 1) return 14; return r; }
function sortKey(a, b) { return ddV(rankOf(b)) - ddV(rankOf(a)) || suitOf(a).localeCompare(suitOf(b)); }

function ddCombo(cards) {
  if (!cards || !cards.length) return null;
  const vs = cards.map((c) => ddV(rankOf(c))).sort((a, b) => a - b);
  const n = vs.length;
  const uniq = [...new Set(vs)];
  if (n === 1) return { k: 'single', v: vs[0], n: 1 };
  if (n === 2 && uniq.length === 1) return { k: 'pair', v: vs[0], n: 2 };
  if (n === 3 && uniq.length === 1) return { k: 'triple', v: vs[0], n: 3 };
  if (n === 4 && uniq.length === 1) return { k: 'bomb', v: vs[0], n: 4 };
  if (n === 4 && uniq.length === 2) {
    const a = vs.filter((x) => x === uniq[0]).length;
    if (a === 3 || a === 1) return { k: 'triple1', v: a === 3 ? uniq[0] : uniq[1], n: 4 };
  }
  if (n >= 5 && uniq.length === n && vs[n - 1] <= 14 && vs[n - 1] - vs[0] === n - 1) return { k: 'straight', v: vs[n - 1], n };
  return null;
}
function ddBeat(a, b) {
  if (!b) return true;
  if (a.k === 'bomb' && b.k !== 'bomb') return true;
  if (a.k !== 'bomb' && b.k === 'bomb') return false;
  return a.k === b.k && a.n === b.n && a.v > b.v;
}
function comboLabel(c) {
  const m = { single: '单张', pair: '对子', triple: '三张', triple1: '三带一', straight: '顺子', bomb: '炸弹' };
  return m[c.k] || '牌型';
}

function niuScore(cards) {
  const vals = cards.map((c) => { const r = rankOf(c); return r >= 10 ? 10 : r; });
  const sum = vals.reduce((a, b) => a + b, 0);
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++) {
    if ((vals[i] + vals[j] + vals[k]) % 10 === 0) {
      const p = (sum - vals[i] - vals[j] - vals[k]) % 10;
      return p === 0 ? 10 : p;
    }
  }
  return -1;
}
/* 牛牛倍数：牛牛 4 倍、牛 8/9 3 倍、牛 7 2 倍、其余 1 倍 */
function niuMul(v) { if (v === 10) return 4; if (v >= 8) return 3; if (v === 7) return 2; return 1; }

function jhRank(cards) {
  const rs = cards.map((c) => { const r = rankOf(c); return r === 1 ? 14 : r; }).sort((a, b) => b - a);
  const sameSuit = !cards.some(isJoker) && new Set(cards.map(suitOf)).size === 1;
  const uniq = [...new Set(rs)];
  const straight = uniq.length === 3 && rs[0] - rs[2] === 2;
  if (uniq.length === 1) return { t: 9, v: rs[0], label: '豹子', mul: 5 };
  if (straight && sameSuit) return { t: 8, v: rs[0], label: '同花顺', mul: 4 };
  if (sameSuit) return { t: 7, v: rs[0], label: '金花', mul: 3 };
  if (straight) return { t: 6, v: rs[0], label: '顺子', mul: 2 };
  if (uniq.length === 2) {
    const p = rs.filter((r) => rs.filter((x) => x === r).length === 2)[0];
    return { t: 5, v: p, label: '对子', mul: 1 };
  }
  return { t: 1, v: rs[0], label: '单张', mul: 1 };
}
function p510(cards) {
  let sc = 0;
  for (const c of cards) { const r = rankOf(c); if (r === 5) sc += 5; else if (r === 10 || r === 13) sc += 10; }
  const hi = Math.max(...cards.map((c) => { const r = rankOf(c); return r === 1 ? 14 : r; }));
  return { sc, hi };
}
function bjVal(cards) {
  let sum = 0, aces = 0;
  for (const c of cards) {
    if (isJoker(c)) { sum += 10; continue; }
    const r = rankOf(c);
    if (r === 1) { aces++; sum += 11; continue; }
    sum += r >= 10 ? 10 : r;
  }
  while (sum > 21 && aces > 0) { sum -= 10; aces--; }
  return sum;
}

/* ---------------- 文档 / 筹码 ---------------- */
function chipsOf(u) { if (!Number.isFinite(u.chips)) u.chips = DEFAULT_CHIPS; return u.chips; }
function addChips(u, delta) {
  u.chips = Math.max(0, round2(chipsOf(u) + delta));
  if (u.chips < BET_MIN) u.chips = TOPUP;
}
function roomsOf(doc) { if (!Array.isArray(doc.gameRooms)) doc.gameRooms = []; return doc.gameRooms; }
function roomById(doc, id) { return roomsOf(doc).find((r) => String(r.id) === String(id)); }
function nextRoomId(doc) {
  if (!doc.seq || typeof doc.seq !== 'object') doc.seq = {};
  doc.seq.room = toInt(doc.seq.room, 0) + 1;
  if (doc.seq.room < 1) doc.seq.room = 1;
  return doc.seq.room;
}
function nextCode(doc) {
  const used = new Set(roomsOf(doc).filter((r) => r.phase !== 'closed').map((r) => r.code));
  for (let i = 0; i < 80; i++) {
    const c = String(100000 + Math.floor(Math.random() * 900000));
    if (!used.has(c)) return c;
  }
  return String(100000 + roomsOf(doc).length);
}

function blankRoom(type, hostId, baseBet, minChips) {
  const t = TYPES[type];
  return {
    id: 0, code: '', type, hostId: hostId || 0, createdAt: now(),
    baseBet: BASE_BETS.includes(Number(baseBet)) ? Number(baseBet) : 1,
    minChips: ENTRY_CHIPS.includes(Number(minChips)) ? Number(minChips) : 10,
    phase: 'waiting', v: 1, round: 0, pot: 0,
    seats: [], turn: -1, last: null, lastCards: [], lastOwner: -1, landlord: -1, bottom: [], deckRest: [],
    banker: -1, bankerBid: 1, dealAt: 0, actAt: now(), result: null, log: [],
    min: t.min, max: t.max,
  };
}
function bump(r) { r.v = toInt(r.v, 0) + 1; }
function logLine(r, nick, content, kind) {
  r.log.push({ nick, content: String(content).slice(0, 200), kind: kind || 'chat', at: now() });
  if (r.log.length > LOG_MAX) r.log = r.log.slice(-LOG_MAX);
}
function seatOf(r, uid) { return r.seats.find((s) => s.uid === uid); }
const inHand = (r) => ['bid', 'bet', 'reveal', 'hit', 'play'].includes(r.phase);

function roomPublic(r, u) {
  const me = r.seats.findIndex((s) => s.uid === u.id);
  const mode = TYPES[r.type].mode;
  return {
    id: r.id, code: r.code, type: r.type, name: TYPES[r.type].name, mode,
    phase: r.phase, round: r.round, pot: round2(r.pot), v: r.v,
    baseBet: r.baseBet, minChips: r.minChips, betMin: BET_MIN, betMax: BET_MAX, bidMax: BID_MAX,
    min: r.min, max: r.max, hostId: r.hostId, dealAt: r.dealAt, actAt: r.actAt, turn: r.turn,
    landlord: r.landlord, last: r.last, lastCards: r.lastCards || [], lastOwner: r.lastOwner,
    banker: r.banker, bankerBid: r.bankerBid || 1,
    bottom: r.phase === 'waiting' ? [] : (r.bottom || []),
    result: r.result, serverAt: now(),
    seats: r.seats.map((s, i) => ({
      seat: i, nick: s.nick, avatar: s.avatar, chips: round2(s.chips || 0),
      ready: !!s.ready, count: (s.cards || []).length, open: !!s.open, bust: !!s.bust,
      inRound: !!s.inRound, peek: toInt(s.peek, 0), bid: toInt(s.bid, -1), bet: round2(s.bet || 0),
      delta: round2(s.delta || 0), isBanker: i === r.banker, me: s.uid === u.id,
      cards: (r.type !== 'ddz' && (s.open || r.phase === 'result')) ? (s.cards || []) : [],
    })),
    my: me >= 0 ? {
      seat: me, cards: r.seats[me].cards || [], open: !!r.seats[me].open, bust: !!r.seats[me].bust,
      ready: !!r.seats[me].ready, peek: toInt(r.seats[me].peek, 0), inRound: !!r.seats[me].inRound,
      bid: toInt(r.seats[me].bid, -1), bet: round2(r.seats[me].bet || 0), delta: round2(r.seats[me].delta || 0),
    } : null,
    log: r.log.slice(-LOG_MAX),
  };
}

function dealTo(seats, deck, n) {
  seats.forEach((s) => { s.cards = []; });
  for (let i = 0; i < n; i++) for (const s of seats) if (deck.length) s.cards.push(deck.pop());
  seats.forEach((s) => s.cards.sort(sortKey));
}

/* ---------------- 开局 ---------------- */
function startRound(doc, room) {
  const t = TYPES[room.type];
  const able = room.seats.filter((s) => {
    const u = doc.users.find((x) => x.id === s.uid);
    return s.ready && u && chipsOf(u) >= room.minChips;
  });
  if (able.length < t.min) return `至少要 ${t.min} 人（且每人筹码不低于 ${room.minChips}）才能开局`;
  room.round += 1;
  room.phase = 'dealing';
  room.dealAt = now();
  room.actAt = now();
  room.result = null;
  room.turn = -1;
  room.last = null;
  room.lastCards = [];
  room.lastOwner = -1;
  room.landlord = -1;
  room.bottom = [];
  room.banker = -1;
  room.bankerBid = 1;
  room.pot = 0;
  room.seats.forEach((s) => {
    s.open = false; s.bust = false; s.peek = 0; s.bid = -1; s.bet = 0; s.delta = 0; s.paid = 0;
    s.inRound = s.ready === true;
  });

  if (room.type === 'ddz') {
    const deck = shuffle(newDeck());
    const bottom = deck.splice(0, 3);
    room.bottom = bottom;
    const idxs = room.seats.map((s, i) => (s.inRound ? i : -1)).filter((i) => i >= 0);
    const order = shuffle(idxs);
    const landlord = order[0] != null ? order[0] : 0;
    room.landlord = landlord;
    dealTo(room.seats.filter((s) => s.inRound), deck, 17);
    room.seats[landlord].cards = room.seats[landlord].cards.concat(bottom).sort(sortKey);
    // 入场底注
    const ante = room.baseBet * 2;
    let pot = 0;
    room.seats.forEach((s) => {
      if (!s.inRound) return;
      const u = doc.users.find((x) => x.id === s.uid);
      if (!u) return;
      const pay = Math.min(ante, chipsOf(u));
      u.chips = round2(chipsOf(u) - pay);
      if (chipsOf(u) < BET_MIN) addChips(u, 0);
      s.chips = round2(chipsOf(u));
      s.paid = pay;
      pot += pay;
    });
    room.pot = round2(pot);
    room.turn = landlord;
    room.phase = 'play';
    logLine(room, '系统', `第 ${room.round} 局开始，${room.seats[landlord].nick} 为地主（多 3 张底牌），底注 ${ante} 筹码/人`, 'sys');
    bump(room);
    return '';
  }

  const deck = shuffle(newDeck());
  room.deckRest = deck;
  if (room.type === 'g21') {
    room.seats.forEach((s) => { if (!s.inRound) return; s.cards = [deck.pop(), deck.pop()]; s.cards.sort(sortKey); });
  } else if (room.type === 'niu') dealTo(room.seats.filter((s) => s.inRound), deck, 5);
  else if (room.type === 'jh') dealTo(room.seats.filter((s) => s.inRound), deck, 3);
  else if (room.type === 'g510') dealTo(room.seats.filter((s) => s.inRound), deck, 5);

  if (t.mode === 'banker') {
    room.phase = 'bid';
    logLine(room, '系统', `第 ${room.round} 局已发牌，开始抢庄（1~${BID_MAX} 倍，也可不抢）`, 'sys');
  } else {
    room.phase = 'bet';
    logLine(room, '系统', `第 ${room.round} 局已发牌，请下注（${BET_MIN}~${BET_MAX} 筹码）后开牌比点`, 'sys');
  }
  bump(room);
  return '';
}

function finishBid(doc, room) {
  room.seats.forEach((s) => { if (s.inRound && toInt(s.bid, -1) < 0) s.bid = 0; });
  let best = 0;
  room.seats.forEach((s) => { if (s.inRound && s.bid > best) best = s.bid; });
  const cands = room.seats.map((s, i) => ({ s, i })).filter((x) => x.s.inRound && x.s.bid === best && best > 0);
  if (cands.length) {
    const pick = cands[Math.floor(Math.random() * cands.length)];
    room.banker = pick.i;
    room.bankerBid = best;
    logLine(room, '系统', `${pick.s.nick} 以 ${best} 倍抢到庄（同倍随机），闲家请下注 ${BET_MIN}~${BET_MAX}`, 'sys');
  } else {
    const pool = room.seats.map((s, i) => ({ s, i })).filter((x) => x.s.inRound);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    room.banker = pick ? pick.i : 0;
    room.bankerBid = 1;
    logLine(room, '系统', `无人抢庄，随机由 ${pick ? pick.s.nick : '首位玩家'} 坐庄（1 倍），闲家请下注`, 'sys');
  }
  room.phase = 'bet';
  room.actAt = now();
  bump(room);
}

function finishBet(doc, room) {
  room.seats.forEach((s, i) => {
    if (!s.inRound || i === room.banker) return;
    if (!(s.bet > 0)) s.bet = Math.min(BET_MAX, Math.max(BET_MIN, room.baseBet));
  });
  let pot = 0;
  room.seats.forEach((s, i) => {
    if (!s.inRound || i === room.banker) return;
    const u = doc.users.find((x) => x.id === s.uid);
    if (!u) return;
    const pay = Math.min(s.bet, chipsOf(u));
    u.chips = round2(chipsOf(u) - pay);
    if (chipsOf(u) < BET_MIN) addChips(u, 0);
    s.chips = round2(chipsOf(u));
    s.paid = pay;
    pot = round2(pot + pay);
  });
  room.pot = pot;
  room.phase = room.type === 'g21' ? 'hit' : 'reveal';
  room.actAt = now();
  logLine(room, '系统', `下注完成，桌上下注合计 ${pot} 筹码，开始看牌`, 'sys');
  bump(room);
}

/* ---------------- 结算 ---------------- */
function settleBanker(doc, room) {
  const seats = room.seats;
  const bank = seats[room.banker];
  const bankU = bank ? doc.users.find((x) => x.id === bank.uid) : null;
  const bankMult = Math.max(1, toInt(room.bankerBid, 1));
  const lines = [];
  let bankDelta = 0;
  const bankVal = room.type === 'g21' ? bjVal(bank.cards || []) : 0;

  seats.forEach((s, i) => {
    if (!s.inRound || i === room.banker) return;
    const u = doc.users.find((x) => x.id === s.uid);
    if (!u) return;
    const unit = Math.max(BET_MIN, round2(s.paid || s.bet || 0));
    let mul = 1;
    let win = false, tie = false;

    if (room.type === 'niu') {
      const pv = niuScore(s.cards || []);
      const bv = niuScore(bank.cards || []);
      mul = Math.max(niuMul(bv), niuMul(pv));
      if (pv > bv) win = true; else if (pv === bv) tie = true;
    } else if (room.type === 'jh') {
      const pr = jhRank(s.cards || []);
      const br = jhRank(bank.cards || []);
      mul = Math.max(pr.mul, br.mul);
      if (pr.t > br.t || (pr.t === br.t && pr.v > br.v)) win = true;
      else if (pr.t === br.t && pr.v === br.v) tie = true;
    } else {
      const pv = bjVal(s.cards || []);
      if (pv > 21) win = false;
      else if (bankVal > 21) win = true;
      else if (pv > bankVal) win = true;
      else if (pv === bankVal) tie = true;
    }

    if (tie) {
      u.chips = round2(chipsOf(u) + unit);
      s.delta = 0;
      lines.push(`${s.nick} 与庄家打平，退回 ${unit}`);
      s.chips = round2(chipsOf(u));
      return;
    }
    const amount = round2(unit * mul * bankMult);
    if (win) {
      const pay = Math.min(amount, bankU ? chipsOf(bankU) : amount);
      // 下注时本金 unit 已进彩池，这里连本金一起退回：净赢 pay，庄家付 pay，全桌筹码守恒
      u.chips = round2(chipsOf(u) + pay + unit);
      bankDelta = round2(bankDelta - pay);
      s.delta = pay;
      lines.push(`${s.nick} 赢 ${pay}（${mul}×${bankMult}）`);
    } else {
      // 下注时已扣走 unit，这里只补扣倍数差额，保持输赢对称
      const extra = Math.max(0, round2(amount - unit));
      const pay = Math.min(extra, chipsOf(u));
      u.chips = round2(chipsOf(u) - pay);
      bankDelta = round2(bankDelta + amount);
      s.delta = round2(-amount);
      lines.push(`${s.nick} 输 ${amount}（${mul}×${bankMult}）`);
    }
    if (chipsOf(u) < BET_MIN) addChips(u, 0);
    s.chips = round2(chipsOf(u));
  });

  if (bankU && bank) {
    bankU.chips = Math.max(0, round2(chipsOf(bankU) + bankDelta));
    if (chipsOf(bankU) < BET_MIN) addChips(bankU, 0);
    bank.chips = round2(chipsOf(bankU));
    bank.delta = bankDelta;
    lines.push(`庄家 ${bank.nick} ${bankDelta >= 0 ? '收' : '付'} ${Math.abs(bankDelta)}`);
  }

  room.phase = 'result';
  room.pot = 0;
  room.result = { lines, text: lines.join(' · '), banker: room.banker };
  logLine(room, '系统', room.result.text, 'sys');
  room.seats.forEach((s) => { s.ready = false; s.inRound = false; s.bid = -1; s.bet = 0; });
  room.actAt = now();
  bump(room);
}

function settlePlain(doc, room) {
  const seats = room.seats;
  const alive = seats.map((s, i) => ({ s, i })).filter((x) => x.s.inRound);
  let best = -1;
  let winners = [];
  for (const { s } of alive) {
    const v = p510(s.cards || []);
    const sc = v.sc * 100 + v.hi;
    if (sc > best) { best = sc; winners = [s]; }
    else if (sc === best) winners.push(s);
  }
  const pot = round2(room.pot || 0);
  const share = winners.length ? round2(pot / winners.length) : 0;
  winners.forEach((s) => {
    const u = doc.users.find((x) => x.id === s.uid);
    if (u) { u.chips = round2(chipsOf(u) + share); s.chips = round2(chipsOf(u)); s.delta = share; }
  });
  seats.filter((s) => !winners.includes(s)).forEach((s) => { s.delta = round2(-(s.paid || 0)); });
  room.phase = 'result';
  room.result = {
    lines: winners.map((s) => `${s.nick} 赢 ${share}`),
    text: winners.length ? `${winners.map((s) => s.nick).join('、')} 赢得彩池 ${round2(share * winners.length)} 筹码` : '本局无人胜出，筹码退回',
  };
  logLine(room, '系统', room.result.text, 'sys');
  room.pot = 0;
  room.seats.forEach((s) => { s.ready = false; s.inRound = false; s.bid = -1; s.bet = 0; });
  room.actAt = now();
  bump(room);
}

function settleDdz(doc, room, winner) {
  const s = room.seats[winner];
  const u = s ? doc.users.find((x) => x.id === s.uid) : null;
  const pot = round2(room.pot || 0);
  if (u) { u.chips = round2(chipsOf(u) + pot); s.chips = round2(chipsOf(u)); s.delta = pot; }
  room.seats.forEach((x, i) => { if (i !== winner) x.delta = round2(-(x.paid || 0)); });
  room.phase = 'result';
  room.result = { lines: s ? [`${s.nick} 赢 ${pot}`] : [], text: s ? `${s.nick} 先出完牌，赢得彩池 ${pot} 筹码` : '本局结束' };
  logLine(room, '系统', room.result.text, 'sys');
  room.pot = 0;
  room.seats.forEach((x) => { x.ready = false; x.inRound = false; });
  room.actAt = now();
  bump(room);
}

function bankerDraw(room) {
  const bank = room.seats[room.banker];
  if (!bank) return;
  if (!Array.isArray(room.deckRest) || !room.deckRest.length) room.deckRest = shuffle(newDeck());
  let guard = 0;
  while (bjVal(bank.cards || []) < 17 && guard++ < 12) bank.cards.push(room.deckRest.pop());
  bank.cards.sort(sortKey);
  bank.open = true;
  bank.peek = bank.cards.length;
}

/* ---------------- 状态推进（超时兜底 / 起局） ---------------- */
function tick(doc, room) {
  let changed = false;
  // 起局：够最低人数且全员准备
  if (room.phase === 'waiting') {
    const t = TYPES[room.type];
    if (room.seats.length >= t.min && room.seats.every((s) => s.ready)) {
      const err = startRound(doc, room);
      if (!err) changed = true; else room.phase = 'waiting';
    }
    return changed;
  }
  if (room.phase === 'bid' && now() - room.dealAt > BID_WINDOW) {
    room.seats.forEach((s) => { if (s.inRound && toInt(s.bid, -1) < 0) s.bid = 0; });
    finishBid(doc, room); changed = true;
  }
  if (room.phase === 'bet' && now() - (room.actAt || room.dealAt) > BET_WINDOW) {
    if (room.type === 'g510') {
      room.seats.forEach((s) => {
        if (!s.inRound) return;
        if (!(s.bet > 0)) s.bet = Math.min(BET_MAX, Math.max(BET_MIN, room.baseBet));
        const u = doc.users.find((x) => x.id === s.uid);
        if (!u) return;
        const pay = Math.min(s.bet, chipsOf(u));
        u.chips = round2(chipsOf(u) - pay);
        s.paid = pay;
        s.chips = round2(chipsOf(u));
        room.pot = round2((room.pot || 0) + pay);
      });
      room.actAt = now(); changed = true;
    } else { finishBet(doc, room); changed = true; }
  }
  if ((room.phase === 'reveal' || room.phase === 'hit') && now() - (room.actAt || room.dealAt) > OPEN_WINDOW) {
    room.seats.forEach((s) => { if (s.inRound) { s.open = true; s.peek = (s.cards || []).length; } });
    if (room.type === 'g21') bankerDraw(room);
    settleBanker(doc, room); changed = true;
  }
  if (room.phase === 'play' && room.turn >= 0 && now() - (room.actAt || room.dealAt) > TURN_WINDOW) {
    const seat = room.seats[room.turn];
    if (seat) {
      const lead = !room.last || room.lastOwner === room.turn;
      const cards = (seat.cards || []).slice().sort(sortKey);
      const pick = lead ? (cards.length ? [cards[cards.length - 1]] : []) : null;
      if (pick && pick.length) {
        const combo = ddCombo(pick);
        seat.cards = seat.cards.filter((c) => c !== pick[0]);
        room.last = combo; room.lastCards = pick.slice(); room.lastOwner = room.turn;
        logLine(room, seat.nick, '超时自动出最小单张', 'sys');
        if (!seat.cards.length) { settleDdz(doc, room, room.turn); return true; }
        room.turn = (room.turn + 1) % room.seats.length;
      } else {
        logLine(room, seat.nick, '超时自动不出', 'sys');
        room.turn = (room.turn + 1) % room.seats.length;
        if (room.turn === room.lastOwner) { room.last = null; room.lastCards = []; room.lastOwner = -1; }
      }
      room.actAt = now();
      changed = true;
    }
  }
  // 整桌长时间无动作且无人心跳 → 重置回等待
  const anyAlive = room.seats.some((s) => now() - toInt(s.seenAt, 0) < 120000);
  if (inHand(room) && !anyAlive && now() - (room.actAt || room.dealAt) > IDLE_RESET) {
    const log = room.log;
    const fresh = blankRoom(room.type, room.hostId, room.baseBet, room.minChips);
    fresh.id = room.id; fresh.code = room.code; fresh.log = log;
    Object.assign(room, fresh);
    logLine(room, '系统', '长时间无人操作，房间已重置', 'sys');
    bump(room);
    changed = true;
  }
  return changed;
}

function pruneRooms(doc) {
  const list = roomsOf(doc);
  // 旧版本（无底注/入场门槛字段）的房间直接关闭，不参与新规则
  list.forEach((r) => { if (r.phase !== 'closed' && !Number.isFinite(Number(r.baseBet))) r.phase = 'closed'; });
  const keep = list.filter((r) => !(r.phase === 'closed' && now() - (r.actAt || r.createdAt) > 600000));
  if (keep.length !== list.length) doc.gameRooms = keep;
  return keep;
}

const ROUTES = {
  register(route, ok, fail, requireUser, guardBanned) {
    return require('./routes').register(route, ok, fail, requireUser, guardBanned);
  },
};

module.exports = {
  register: ROUTES.register,
  TYPES,
  DEFAULT_CHIPS,
  BET_MIN,
  BET_MAX,
  BID_MAX,
  BASE_BETS,
  ENTRY_CHIPS,
  bankerDraw,
  bjVal,
  blankRoom,
  bump,
  chipsOf,
  comboLabel,
  ddBeat,
  ddCombo,
  finishBet,
  finishBid,
  inHand,
  logLine,
  newDeck,
  nextCode,
  nextRoomId,
  now,
  pruneRooms,
  roomById,
  roomPublic,
  roomsOf,
  round2,
  seatOf,
  settleBanker,
  settleDdz,
  settlePlain,
  shuffle,
  startRound,
  tick,
  toInt,
};
