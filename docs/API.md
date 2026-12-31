# 接口文档

所有接口返回 JSON，成功固定带 `"ok": true`，失败为 `{"ok": false, "message": "原因"}`。
除 `POST /api/auth/guest` 外，都要在请求头带 `Authorization: Bearer <token>`。

## 登录

### POST /api/auth/guest

```json
{ "nickname": "阿甲" }
```

返回：

```json
{ "ok": true, "token": "21f4…", "user": { "id": 1, "nickname": "阿甲", "chips": 500 } }
```

> 同名再进会复用同一账号（筹码保留）。昵称 2–12 字。

### GET /api/me

返回当前用户与筹码：`{ "ok": true, "user": { "id": 1, "nickname": "阿甲", "chips": 500 } }`

## 大厅

### GET /api/game/lobby

```json
{
  "ok": true,
  "enabled": true,
  "chips": 500,
  "betMin": 1, "betMax": 50, "bidMax": 4,
  "baseBets": [1, 2, 5],
  "entryChips": [10, 20, 50],
  "types": [
    { "type": "niu", "name": "牛牛", "mode": "banker", "min": 2, "max": 8,
      "rooms": [ { "id": 1, "code": "302548", "phase": "waiting", "players": 2, "max": 8,
                   "baseBet": 1, "minChips": 10, "round": 0 } ] }
  ]
}
```

`mode`：`banker`（抢庄下注）/ `plain`（彩池通吃）/ `ddz`（斗地主）。

## 房间

### POST /api/game/room

开房：

```json
{ "type": "niu", "baseBet": 1, "minChips": 10 }
```

输房号进房：

```json
{ "code": "302548" }
```

返回 `{ "ok": true, "room": {…} }`，房间结构见下。局中进房即补位：本局旁观、下一局参与。

### POST /api/game/room/ready

```json
{ "id": 1, "ready": true }                       // 准备 / 取消准备
{ "id": 1, "ready": true, "start": true }        // 立即发牌（用已准备且筹码达标的人开局）
```

### POST /api/game/room/leave

```json
{ "id": 1 }
```

本局进行中且你在局内时不能离座（打完再走）。

### GET /api/game/room?id=1

返回 `{ "ok": true, "room": {…}, "chips": 500 }`，前端按 1.5 秒轮询这个接口。

### POST /api/game/room/chat

```json
{ "id": 1, "content": "这把稳了" }
```

### POST /api/game/room/action

按阶段传不同动作：

| 阶段 | action | 附加字段 | 说明 |
| --- | --- | --- | --- |
| `bid` | `bid` | `bid: 0`（不抢）/ `1`–`4` | 抢庄倍数，全员报完自动定庄 |
| `bet` | `bet` | `amount: 1–50` | 闲家下注；庄家不能下注 |
| `reveal` | `peek` | — | 咪一张（仅牛牛/炸金花） |
| `reveal` | `open` | — | 开牌，全员开完自动结算 |
| `hit` | `hit` / `stand` | — | 二十一点要牌 / 停牌 |
| `play` | `ddPlay` | `cards: ["s1","h13"]` | 斗地主出牌，需压过上家 |
| `play` | `ddPass` | — | 不出 |

牌面编码：`s/h/d/c` + 点数 `1`–`13`（1=A、11=J、12=Q、13=K），大小王为 `j16` / `j17`。

## 房间结构（room 字段）

```json
{
  "id": 1, "code": "302548", "type": "niu", "name": "牛牛", "mode": "banker",
  "phase": "bet", "round": 1, "pot": 10, "v": 7,
  "baseBet": 1, "minChips": 10, "betMin": 1, "betMax": 50, "bidMax": 4,
  "min": 2, "max": 8, "dealAt": 1700000000000, "actAt": 1700000000000, "turn": -1,
  "landlord": -1, "banker": 0, "bankerBid": 2, "bottom": [],
  "result": { "text": "阿乙 赢 40（2×2） · 庄家 阿甲 付 40", "lines": ["…"], "banker": 0 },
  "seats": [
    { "seat": 0, "nick": "阿甲", "avatar": "🧑", "chips": 460, "ready": true,
      "count": 5, "open": true, "inRound": true, "peek": 5, "bid": 2, "bet": 0,
      "delta": -40, "isBanker": true, "me": true, "cards": ["s1", "h13"] }
  ],
  "my": { "seat": 0, "cards": ["…"], "open": false, "ready": true, "peek": 0,
          "inRound": true, "bid": -1, "bet": 0, "delta": 0 },
  "log": [ { "nick": "系统", "content": "阿甲 开了 牛牛 房…", "kind": "sys", "at": 1700000000000 } ]
}
```

`phase` 取值：`waiting` → `dealing` → `bid` → `bet` → `reveal` / `hit` → `result`（斗地主是 `dealing` → `play` → `result`）。
`seats[].cards` 只在自己开牌或整局结算后才下发，斗地主手牌永不下发给别人。

## 错误码

| HTTP | 场景 |
| --- | --- |
| 400 | 参数不对 / 人数不够 / 筹码不足 / 不在该阶段 / 牌型不成立 |
| 401 | 没带 token 或 token 失效 |
| 403 | 桌游被后台关闭 / 账号受限 |
| 404 | 房间不存在或已结束 |
