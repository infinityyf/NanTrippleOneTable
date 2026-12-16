import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { platform } from "../server/app.js";
import { seed, createRoom, game, until } from "./voice-lab.js";

let port = 15973;
async function setup(t, extra = 0) {
  const app = platform({
    path: ":memory:",
    port: port++,
    gamePort: port++,
    voice: { kbps: 2000, talkers: 1 },
  });
  t.after(() => app.close());
  seed(app.db);
  await app.start();
  const left = await createRoom(app, 2, "left", extra);
  const right = await createRoom(app, 2, "right");
  const [a, b] = left.users;
  const [h, f] = right.users;
  const from = { fromRoomId: left.roomId };
  const to = { fromRoomId: right.roomId };
  const id = (await a.call("state")).me.id;
  const review = (allow, status) =>
    h.call("rooms/review", { roomId: right.roomId, userId: id, allow }, status);
  const { code } = (await h.call("state")).room;
  return { app, left, right, a, b, h, f, from, to, id, code, review };
}

test("跨房申请、撤回与审批只移动申请人，旧页面和语音失去权限，返回可继续操作", async (t) => {
  const { app, left, right, a, b, h, from, to, id, code, review } =
    await setup(t);
  const { match } = left;
  const old = { ...match, controller: a.controller };
  await a.call("matches/time", { ...old, event: "start" });
  const voice = await a.ws("voice");
  const live = await a.ws("live");
  t.after(() => {
    voice.close();
    live.close();
  });
  await a.call("rooms/apply", { code, ...from });
  const pending = await a.call("state");
  assert.equal(pending.room.matchId, match.matchId);
  assert.equal(pending.pendingRoom.roomId, right.roomId);
  await a.call("rooms/cancel", pending.pendingRoom);
  await review(true, 404);
  await a.call("rooms/apply", { code, ...from });
  await review(false);
  assert.equal((await a.call("matches/view", old)).canAct, true);
  const friendId = (await h.call("state")).me.id;
  await a.call("rooms/apply", { friendId, ...from }, 403);
  await a.call("friends/request", { login: h.login });
  await h.call("friends/accept", { userId: id });
  await a.call("rooms/apply", { friendId, ...from });
  await review(true);
  await until(() => voice.readyState === 3);
  const s = await a.call("state");
  assert.equal(s.room.id, right.roomId);
  assert.equal(s.room.members.find((m) => m.id === id).seat, null);
  assert.equal(s.pendingRoom, undefined);
  assert.deepEqual(
    s.resumable.map((m) => [m.matchId, m.seat]),
    [[match.matchId, 1]],
  );
  const prev = (await b.call("state")).room;
  assert.equal(prev.host, (await b.call("state")).me.id);
  assert.equal(prev.members.find((m) => m.id === id).away, true);
  assert.equal(
    app.db.one(
      "SELECT mark FROM play_time WHERE match=? AND uid=?",
      match.matchId,
      id,
    ).mark,
    null,
  );
  await a.call("matches/view", old, 404);
  await a.call("matches/time", { ...old, event: "pulse" }, 404);
  await a.call("rooms/chat", { roomId: left.roomId, text: "old" }, 403);
  await h.call("rooms/resume", { ...to, ...match }, 404);
  await a.call("rooms/resume", { ...from, ...match }, 409);
  const { controller } = await a.call("rooms/resume", { ...to, ...match });
  assert.notEqual(controller, old.controller);
  assert.equal((await a.call("matches/view", old)).canAct, false);
  const fresh = await a.call("matches/view", { ...match, controller });
  assert.equal(fresh.me.seat, 1);
  assert.equal(fresh.canAct, true);
  assert.equal((await a.call("state")).resumable.length, 0);
  assert.equal((await h.call("state")).room.members.length, 2);
  await a.call("matches/act", {
    ...match,
    controller,
    commandId: randomUUID(),
    window: 1,
    action: { start: true },
  });
  const active = await a.ws("live", controller);
  await left.input(active, { end: true }, controller);
  await until(
    () =>
      app.db.one("SELECT ended FROM matches WHERE id=?", match.matchId).ended,
  );
  active.close();
});

test("邀请、创建和回桌均原子执行，保留多局，全部暂离也可原位返回", async (t) => {
  const { app, left, right, a, b, h, f, from, to, id } = await setup(t);
  const { token } = await h.call("rooms/invite", { roomId: right.roomId });
  await a.call("invites/accept", { token }, 409);
  await a.call("invites/accept", { token, ...to }, 409);
  await a.call(
    "rooms/create",
    { ...from, game: { ...game, version: "9.9.9" } },
    404,
  );
  assert.equal((await a.call("state")).room.id, left.roomId);
  await a.call("invites/accept", { token, ...from });
  await b.call("invites/accept", { token, ...from }, 410);
  const next = await b.call("rooms/create", from);
  assert.equal(
    app.db.one("SELECT closed FROM rooms WHERE id=?", left.roomId).closed,
    null,
  );
  await h.call("matches/abort", right.match);
  await a.call("rooms/seat", { ...(await h.guard()), seat: 3 });
  const second = await h.call("rooms/start", await h.guard());
  await a.call("rooms/resume", { ...to, ...left.match });
  const back = await a.call("state");
  assert.equal(back.room.host, id);
  assert.equal(back.resumable[0].matchId, second.matchId);
  const third = await a.call("rooms/create", from);
  assert.equal((await a.call("state")).resumable.length, 2);
  await h.call("matches/abort", second);
  await a.call("rooms/resume", { ...second, fromRoomId: third.roomId }, 404);
  assert.equal((await a.call("state")).room.id, third.roomId);
  await b.call("rooms/resume", { ...left.match, fromRoomId: next.roomId });
  await a.call("rooms/resume", { ...left.match, fromRoomId: third.roomId });
  assert.ok(
    app.db.one("SELECT closed FROM rooms WHERE id=?", third.roomId).closed,
  );
  assert.equal((await a.call("state")).room.members.length, 2);
  assert.equal((await f.call("state")).room.id, right.roomId);
});

test("保留座位计入容量，返回满房无需新邀请，旧申请和旧邀请不能覆盖新位置", async (t) => {
  const { app, left, right, a, b, h, from, to, code, review } = await setup(
    t,
    10,
  );
  const { token } = await b.call("rooms/invite", {
    roomId: left.roomId,
    uses: 2,
  });
  await a.call("rooms/apply", { code, ...from });
  const x = await a.call("rooms/create", from);
  await review(true, 404);
  await h.call("invites/accept", { token, ...to }, 409);
  assert.equal((await h.call("state")).room.id, right.roomId);
  const invitation = await h.call("rooms/invite", { roomId: right.roomId });
  const request = async (op, body) => {
    const res = await fetch(app.origin + "/api/v1/" + op, {
      method: "POST",
      headers: {
        origin: app.origin,
        cookie: a.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ ...body, fromRoomId: x.roomId }),
    });
    const data = await res.json();
    return res.ok ? "accepted" : data.error.code;
  };
  const results = await Promise.all([
    request("rooms/resume", left.match),
    request("invites/accept", { token: invitation.token }),
  ]);
  assert.deepEqual(results.sort(), ["STALE_ROOM", "accepted"]);
  if ((await a.call("state")).room.id === right.roomId)
    await a.call("rooms/resume", { ...left.match, ...to });
  assert.equal((await a.call("state")).room.members.length, 12);
  await h.call(
    "rooms/apply",
    { code: (await a.call("state")).room.code, ...to },
    409,
  );
  assert.equal(
    app.db.one("select count(*) n from members where room=?", left.roomId).n,
    12,
  );
  await a.call("rooms/leave", await a.guard());
  assert.equal((await a.call("state")).room, null);
  await a.call("rooms/resume", left.match);
  assert.equal((await a.call("state")).room.id, left.roomId);
});

test("开局取消等待室申请，原局超时不影响玩家所在的新房", async (t) => {
  const { app, left, right, a, b, h, from, code, review } = await setup(t);
  await a.call("matches/abort", left.match);
  await b.call("rooms/seat", { ...(await b.guard()), seat: 2 });
  await a.call("rooms/apply", { code, ...from });
  const match = await a.call("rooms/start", await a.guard());
  await review(true, 404);
  const { token } = await h.call("rooms/invite", { roomId: right.roomId });
  await a.call("invites/accept", { token, ...from });
  app.db.run(
    "UPDATE rooms SET last_activity=? WHERE id=?",
    Date.now() - 3601000,
    left.roomId,
  );
  app.sweep();
  const current = await a.call("state");
  assert.equal(current.resumable.length, 0);
  assert.equal(current.room.id, right.roomId);
  assert.equal(current.expiredRoomId, undefined);
  await a.call("rooms/resume", { ...match, fromRoomId: right.roomId }, 404);
  assert.equal((await a.call("state")).room.id, right.roomId);
  assert.equal((await b.call("state")).expiredRoomId, left.roomId);
});
