'use strict';
/**
 * 路由层：把 engine 的纯函数接到 HTTP 上。
 * 只有 register 一个入口，ctx 约定见 engine.js 顶部说明。
 */
const {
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
  BASE_BETS,
  BET_MAX,
  BET_MIN,
  BID_MAX,
  DEFAULT_CHIPS,
  ENTRY_CHIPS,
  TYPES,
  sortKey,
} = require('./engine');


function register(route, ok, fail, requireUser, guardBanned) {
  const enabled = (doc) => !(doc.gameSetting && doc.gameSetting.enable === false);
  const guard = (u) => guardBanned(u);

  route('GET', '/api/game/lobby', async (ctx) => {
    const u = requireUser(ctx);
    guard(u);
    if (!enabled(ctx.doc)) return ok({ enabled: false, chips: round2(chipsOf(u)), types: [] });
    const rooms = pruneRooms(ctx.doc);
    const types = Object.keys(TYPES).map((k) => ({
      type: k, name: TYPES[k].name, mode: TYPES[k].mode, min: TYPES[k].min, max: TYPES[k].max,
      rooms: rooms.filter((r) => r.type === k && r.phase !== 'closed').map((r) => ({
        id: r.id, code: r.code, phase: r.phase, players: r.seats.length, max: r.max,
        baseBet: r.baseBet, minChips: r.minChips, round: r.round,
        banker: r.phase === 'result' && r.result ? null : undefined,
      })),
    }));
    return ok({ enabled: true, chips: round2(chipsOf(u)), betMin: BET_MIN, betMax: BET_MAX, bidMax: BID_MAX, types, baseBets: BASE_BETS, entryChips: ENTRY_CHIPS });
  });

  /* 开房 / 输房号加入（局中进来=补位旁观，下一局参与） */
  route('POST', '/api/game/room', async (ctx) => {
    const u = requireUser(ctx);
    guard(u);
    if (!enabled(ctx.doc)) return fail(403, '桌游暂未开放');
    const type = String(ctx.body.type || '');
    const code = String(ctx.body.code || '').trim();
    pruneRooms(ctx.doc);

    if (code) {
      const room = roomsOf(ctx.doc).find((r) => r.code === code && r.phase !== 'closed');
      if (!room) return fail(404, '房间不存在或已结束');
      const mine = seatOf(room, u.id);
      if (mine) { ctx.dirty = true; return ok({ room: roomPublic(room, u) }); }
      if (room.seats.length >= room.max) return fail(400, '房间已满，换一间或自己开房');
      if (!Number.isFinite(u.chips)) u.chips = DEFAULT_CHIPS;
      if (chipsOf(u) < room.minChips) return fail(400, `本房最低入场筹码 ${room.minChips}，你当前 ${round2(chipsOf(u))}`);
      const mid = inHand(room);
      room.seats.push({
        uid: u.id, nick: u.nickName, avatar: u.avatar || '🧑', chips: round2(chipsOf(u)),
        ready: false, cards: [], peek: 0, open: false, bust: false, inRound: false, bid: -1, bet: 0, delta: 0, paid: 0, seenAt: now(),
      });
      logLine(room, '系统', `${u.nickName} 进房${mid ? '（本局旁观，下一局一起玩）' : '入座'}`, 'sys');
      bump(room);
      ctx.dirty = true;
      return ok({ room: roomPublic(room, u) });
    }

    if (!TYPES[type]) return fail(400, '请选择玩法');
    // 一个用户在等待中的房间只保留一间
    roomsOf(ctx.doc).forEach((r) => {
      if (r.phase === 'waiting' && r.seats.some((s) => s.uid === u.id)) {
        r.seats = r.seats.filter((s) => s.uid !== u.id);
        if (!r.seats.length) r.phase = 'closed';
      }
    });
    if (!Number.isFinite(u.chips)) u.chips = DEFAULT_CHIPS;
    const baseBet = BASE_BETS.includes(Number(ctx.body.baseBet)) ? Number(ctx.body.baseBet) : 1;
    const minChips = ENTRY_CHIPS.includes(Number(ctx.body.minChips)) ? Number(ctx.body.minChips) : 10;
    if (chipsOf(u) < minChips) return fail(400, `最低入场筹码 ${minChips}，你当前 ${round2(chipsOf(u))}`);
    const room = blankRoom(type, u.id, baseBet, minChips);
    room.id = nextRoomId(ctx.doc);
    room.code = nextCode(ctx.doc);
    room.seats.push({
      uid: u.id, nick: u.nickName, avatar: u.avatar || '🧑', chips: round2(chipsOf(u)),
      ready: false, cards: [], peek: 0, open: false, bust: false, inRound: false, bid: -1, bet: 0, delta: 0, paid: 0, seenAt: now(),
    });
    logLine(room, '系统', `${u.nickName} 开了 ${TYPES[type].name} 房（底注 ${baseBet}，最低入场 ${minChips}），房号发给好友即可同桌`, 'sys');
    roomsOf(ctx.doc).push(room);
    ctx.dirty = true;
    return ok({ room: roomPublic(room, u) });
  });

  route('POST', '/api/game/room/leave', async (ctx) => {
    const u = requireUser(ctx);
    const room = roomById(ctx.doc, ctx.body.id);
    if (!room) return ok({ closed: true });
    const i = room.seats.findIndex((s) => s.uid === u.id);
    if (i < 0) return ok({ closed: room.phase === 'closed' });
    if (room.seats[i].inRound && inHand(room)) return fail(400, '本局进行中，打完再离座');
    room.seats.splice(i, 1);
    if (room.banker > i) room.banker -= 1;
    logLine(room, '系统', `${u.nickName} 离开房间`, 'sys');
    if (!room.seats.length) { room.phase = 'closed'; room.actAt = now(); }
    else if (room.phase === 'result') room.phase = 'waiting';
    bump(room);
    ctx.dirty = true;
    return ok({ closed: room.phase === 'closed' });
  });

  route('POST', '/api/game/room/ready', async (ctx) => {
    const u = requireUser(ctx);
    guard(u);
    const room = roomById(ctx.doc, ctx.body.id);
    if (!room || room.phase === 'closed') return fail(404, '房间已结束');
    if (inHand(room)) { ctx.dirty = true; return ok({ room: roomPublic(room, u) }); }
    tick(ctx.doc, room);
    if (inHand(room)) { ctx.dirty = true; return ok({ room: roomPublic(room, u) }); }
    const seat = seatOf(room, u.id);
    if (!seat) return fail(400, '你不在这个房间');
    if (room.phase === 'result') {
      room.phase = 'waiting';
      room.result = null;
      room.pot = 0;
      room.banker = -1;
      room.seats.forEach((s) => { s.cards = []; s.open = false; s.peek = 0; s.inRound = false; s.bid = -1; s.bet = 0; s.delta = 0; });
    }
    const want = ctx.body.ready !== false;
    if (!Number.isFinite(u.chips)) u.chips = DEFAULT_CHIPS;
    if (want && chipsOf(u) < room.minChips) return fail(400, `本房最低入场筹码 ${room.minChips}，你当前 ${round2(chipsOf(u))}`);
    seat.ready = want;
    seat.chips = round2(chipsOf(u));
    seat.seenAt = now();
    bump(room);
    ctx.dirty = true;
    if (want && ctx.body.start === true) {
      const err = startRound(ctx.doc, room);
      if (err) return fail(400, err);
    } else if (want && room.phase === 'waiting' && room.seats.length >= room.max && room.seats.every((s) => s.ready)) {
      startRound(ctx.doc, room);
    }
    return ok({ room: roomPublic(room, u) });
  });

  route('GET', '/api/game/room', async (ctx) => {
    const u = requireUser(ctx);
    const room = roomById(ctx.doc, ctx.query.id);
    if (!room || room.phase === 'closed') return fail(404, '房间已结束');
    const seat = seatOf(room, u.id);
    if (seat && now() - toInt(seat.seenAt, 0) > 45000) { seat.seenAt = now(); ctx.dirty = true; }
    if (tick(ctx.doc, room)) ctx.dirty = true;
    return ok({ room: roomPublic(room, u), chips: round2(chipsOf(u)) });
  });

  route('POST', '/api/game/room/chat', async (ctx) => {
    const u = requireUser(ctx);
    guard(u);
    const room = roomById(ctx.doc, ctx.body.id);
    if (!room || room.phase === 'closed') return fail(404, '房间已结束');
    const content = String(ctx.body.content || '').trim().slice(0, 160);
    if (!content) return fail(400, '消息不能为空');
    if (!seatOf(room, u.id)) return fail(400, '入座后才能发言');
    logLine(room, u.nickName, content, 'chat');
    bump(room);
    ctx.dirty = true;
    return ok({ room: roomPublic(room, u) });
  });

  route('POST', '/api/game/room/action', async (ctx) => {
    const u = requireUser(ctx);
    guard(u);
    const room = roomById(ctx.doc, ctx.body.id);
    if (!room || room.phase === 'closed') return fail(404, '房间已结束');
    const me = room.seats.findIndex((s) => s.uid === u.id);
    if (me < 0) return fail(400, '你不在这个房间');
    const seat = room.seats[me];
    seat.seenAt = now();
    if (tick(ctx.doc, room)) ctx.dirty = true;
    const act = String(ctx.body.action || '');
    if (!seat.inRound && inHand(room)) return fail(400, '本局你在旁观，下一局自动参与');

    /* 抢庄 */
    if (act === 'bid') {
      if (room.phase !== 'bid') return fail(400, '当前不是抢庄阶段');
      if (toInt(seat.bid, -1) >= 0) return fail(400, '你已经抢过了');
      const n = Math.max(0, Math.min(BID_MAX, toInt(ctx.body.bid, 0)));
      seat.bid = n;
      logLine(room, u.nickName, n ? `抢庄 ${n} 倍` : '不抢庄', 'act');
      if (room.seats.filter((s) => s.inRound).every((s) => toInt(s.bid, -1) >= 0)) finishBid(ctx.doc, room);
      else bump(room);
      ctx.dirty = true;
      return ok({ room: roomPublic(room, u) });
    }

    /* 下注 */
    if (act === 'bet') {
      if (room.phase !== 'bet') return fail(400, '当前不是下注阶段');
      const amount = Math.max(BET_MIN, Math.min(BET_MAX, toInt(ctx.body.amount, BET_MIN)));
      if (amount > chipsOf(u)) return fail(400, '筹码不足');
      if (room.type === 'g510') {
        if (seat.bet > 0) return fail(400, '你已经下过注了');
        const pay = Math.min(amount, chipsOf(u));
        u.chips = round2(chipsOf(u) - pay);
        seat.chips = round2(chipsOf(u));
        seat.bet = amount;
        seat.paid = pay;
        room.pot = round2((room.pot || 0) + pay);
        logLine(room, u.nickName, `下注 ${amount}`, 'act');
        if (room.seats.filter((s) => s.inRound).every((s) => s.bet > 0)) {
          room.phase = 'reveal';
          room.actAt = now();
          logLine(room, '系统', `下注完成，桌面彩池 ${room.pot} 筹码，请依次开牌`, 'sys');
        }
        bump(room);
        ctx.dirty = true;
        return ok({ room: roomPublic(room, u) });
      }
      if (me === room.banker) return fail(400, '你是庄家，不用下注');
      seat.bet = amount;
      logLine(room, u.nickName, `下注 ${amount}`, 'act');
      const others = room.seats.filter((s, i) => s.inRound && i !== room.banker);
      if (others.every((s) => s.bet > 0)) finishBet(ctx.doc, room);
      else bump(room);
      ctx.dirty = true;
      return ok({ room: roomPublic(room, u) });
    }

    /* 咪一张 */
    if (act === 'peek') {
      if (!['niu', 'jh'].includes(room.type)) return fail(400, '该玩法不支持咪牌');
      if (room.phase !== 'reveal') return fail(400, '当前不能咪牌');
      if (seat.open) return fail(400, '你已开牌');
      seat.peek = Math.min(toInt(seat.peek, 0) + 1, (seat.cards || []).length);
      logLine(room, seat.nick, `咪了第 ${seat.peek} 张`, 'act');
      bump(room);
      ctx.dirty = true;
      return ok({ room: roomPublic(room, u) });
    }

    if (act === 'open') {
      if (room.type === 'ddz' || room.type === 'g21') return fail(400, '该玩法不支持开牌');
      if (room.phase !== 'reveal') return fail(400, '当前不能开牌');
      seat.open = true;
      seat.peek = (seat.cards || []).length;
      logLine(room, u.nickName, '开牌', 'act');
      const pending = room.seats.filter((s) => s.inRound && !s.open);
      if (!pending.length) {
        if (room.type === 'g510') settlePlain(ctx.doc, room);
        else settleBanker(ctx.doc, room);
      } else bump(room);
      ctx.dirty = true;
      return ok({ room: roomPublic(room, u) });
    }

    if (act === 'hit' || act === 'stand') {
      if (room.type !== 'g21' || room.phase !== 'hit') return fail(400, '当前不能要牌');
      if (seat.open) return fail(400, '你已停牌');
      if (act === 'hit') {
        if (!Array.isArray(room.deckRest) || !room.deckRest.length) room.deckRest = shuffle(newDeck());
        seat.cards.push(room.deckRest.pop());
        seat.cards.sort(sortKey);
        const v = bjVal(seat.cards);
        if (v > 21) { seat.bust = true; seat.open = true; logLine(room, u.nickName, `要牌后爆点（${v}）`, 'act'); }
        else if (v === 21) { seat.open = true; logLine(room, u.nickName, '21 点，自动停牌', 'act'); }
        else logLine(room, u.nickName, '要一张牌', 'act');
      } else {
        seat.open = true;
        logLine(room, u.nickName, '停牌', 'act');
      }
      const pending = room.seats.filter((s, i) => s.inRound && !s.open && i !== room.banker);
      if (!pending.length) { bankerDraw(room); settleBanker(ctx.doc, room); }
      else bump(room);
      ctx.dirty = true;
      return ok({ room: roomPublic(room, u) });
    }

    if (act === 'ddPlay' || act === 'ddPass') {
      if (room.type !== 'ddz' || room.phase !== 'play') return fail(400, '当前不能出牌');
      if (room.turn !== me) return fail(400, '还没轮到你');
      if (act === 'ddPass') {
        if (!room.last || room.lastOwner === me) return fail(400, '你领出本轮，不能不出');
        logLine(room, u.nickName, '不出', 'act');
        room.turn = (me + 1) % room.seats.length;
        if (room.turn === room.lastOwner) { room.last = null; room.lastCards = []; room.lastOwner = -1; }
        room.actAt = now();
        bump(room);
        ctx.dirty = true;
        return ok({ room: roomPublic(room, u) });
      }
      const codes = Array.isArray(ctx.body.cards) ? ctx.body.cards.map((c) => String(c)) : [];
      if (!codes.length) return fail(400, '请选择要出的牌');
      if (new Set(codes).size !== codes.length) return fail(400, '同一张牌不能重复选择');
      for (const c of codes) if (!seat.cards.includes(c)) return fail(400, '手里没有这张牌');
      const combo = ddCombo(codes);
      if (!combo) return fail(400, '牌型不成立：支持单张、对子、三张、三带一、顺子、炸弹');
      if (!ddBeat(combo, room.last)) return fail(400, '压不过上家，换一手');
      seat.cards = seat.cards.filter((c) => !codes.includes(c));
      room.last = combo;
      room.lastCards = codes.slice();
      room.lastOwner = me;
      room.actAt = now();
      logLine(room, u.nickName, `出 ${codes.length} 张（${comboLabel(combo)}）`, 'act');
      if (!seat.cards.length) {
        settleDdz(ctx.doc, room, me);
        ctx.dirty = true;
        return ok({ room: roomPublic(room, u), win: true });
      }
      room.turn = (me + 1) % room.seats.length;
      bump(room);
      ctx.dirty = true;
      return ok({ room: roomPublic(room, u) });
    }

    return fail(400, '不支持的操作');
  });
}

module.exports = { register };
