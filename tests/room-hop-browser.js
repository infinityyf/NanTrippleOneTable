// Run after npm run build using the host's Chrome installation.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { platform } from "../server/app.js";
import { seed, createRoom, until } from "./voice-lab.js";

const app = platform({ path: ":memory:", port: 15983, gamePort: 15984 });
const out = "output/playwright";
mkdirSync(out, { recursive: true });
let browser;
try {
  seed(app.db);
  await app.start();
  const left = await createRoom(app, 2, "leap");
  const right = await createRoom(app, 2, "other");
  const [a, b] = left.users;
  const [h] = right.users;
  const roomA = (await a.call("state")).room;
  const roomB = (await h.call("state")).room;
  browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  async function tab(user, mobile = false) {
    const p = await browser.newPage({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1280, height: 860 },
    });
    p.setDefaultTimeout(6500);
    p.on("pageerror", (e) => errors.push(e.message));
    await p
      .context()
      .addCookies([
        {
          name: "nan_session",
          value: user.cookie.split("=")[1],
          url: app.origin,
        },
      ]);
    await p.addInitScript(
      ([id, token]) => {
        if (window === top && !sessionStorage.getItem("seeded")) {
          sessionStorage.setItem(id, token);
          sessionStorage.setItem("seeded", "1");
        }
      },
      [user === h ? right.match.matchId : left.match.matchId, user.controller],
    );
    await p.goto(app.origin + "/#room");
    await p.getByRole("button", { name: "换房", exact: true }).waitFor();
    return p;
  }
  const button = (p, name) =>
    p.getByRole("button", { name, exact: typeof name === "string" });
  const fit = async (p) =>
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  const [phone, origin, target] = await Promise.all([
    tab(a, true),
    tab(b),
    tab(h),
  ]);
  await fit(phone);
  await phone.screenshot({ path: out + "/hop-mobile.png" });
  await button(phone, "换房").click();
  await phone.getByPlaceholder("请输入房号").fill(roomB.code);
  await button(phone, "申请加入").click();
  await button(phone, "撤回申请").waitFor();
  assert.equal((await a.call("state")).room.id, left.roomId);
  await button(target, "同意").click();
  await phone.getByRole("heading", { name: "房间 " + roomB.code }).waitFor();
  await origin.getByText("1 号 · 暂离留座", { exact: true }).waitFor();
  await fit(phone);
  await phone.screenshot({ path: out + "/hop-away.png" });
  await button(phone, /回到隔离测试/).click();
  await phone.waitForURL("**/play/" + left.match.matchId);
  await phone.getByText(/leap0 · 1 号位/).waitFor({ state: "attached" });
  const controller = await phone.evaluate(
    (id) => sessionStorage.getItem(id),
    left.match.matchId,
  );
  assert.equal(
    (await a.call("matches/view", { ...left.match, controller })).canAct,
    true,
  );
  await fit(phone);
  await button(phone, "换房").click();
  await button(phone, "另开新房").click();
  await phone
    .locator("dialog")
    .getByRole("button", { name: "创建房间" })
    .click();
  await button(phone, /回到隔离测试/).waitFor();
  await until(async () => (await a.call("state")).room.id !== left.roomId);
  const { token } = await h.call("rooms/invite", { roomId: right.roomId });
  await phone.goto(app.origin + "/#invite/" + token);
  await phone
    .locator("dialog")
    .getByRole("button", { name: "进入房间" })
    .click();
  await phone.getByRole("heading", { name: "房间 " + roomB.code }).waitFor();
  await button(phone, "游戏大厅").click();
  await button(phone, "换房").click();
  await phone
    .locator("dialog")
    .getByRole("button", { name: /回到隔离测试/ })
    .click();
  await phone.waitForURL("**/play/" + left.match.matchId);
  assert.equal((await a.call("state")).room.id, roomA.id);
  assert.deepEqual(errors, []);
  console.log(
    "Three clients passed: apply / review / reserve / resume / create / invitation / repeat resume",
  );
} catch (e) {
  for (const [i, c] of (browser?.contexts() ?? []).entries())
    await c
      .pages()[0]
      .screenshot({ path: out + "/hop-fail" + i + ".png" })
      .catch(() => {});
  throw e;
} finally {
  await browser?.close();
  await app.close();
}
