import { test } from "node:test";
import assert from "node:assert/strict";
import * as core from "./core.js";
import { q } from "./db.js";

test("guardrails and confirmation flow", async () => {
  await q("insert into restaurants values('r1','Sample','Chennai','Indian',4.5,13,80,true)");
  await q(`insert into dishes values('ok','r1','Dal',900,true,false,false,'{}',1,15),
    ('nut','r1','Peanut Chaat',100,true,false,false,'{peanut}',1,10)`);
  const { token } = await core.createUser({ diet: "veg", allergens: ["Peanut"], city: "Chennai", budget: 500 });
  const u = (await core.userFromToken(token))!;
  await assert.rejects(core.setCartItem(u, "nut", 1), /allergen/);
  await core.setCartItem(u, "ok", 1);
  const old = await core.preview(u);
  await core.setCartItem(u, "ok", 3);
  await assert.rejects(core.placeOrder(u, old.confirmationId, true), /preview again/);
  const p = await core.preview(u);
  await assert.rejects(core.placeOrder(u, p.confirmationId), /above/);
  const o = await core.placeOrder(u, p.confirmationId, true);
  assert.equal((await core.track(u, o.orderId)).status, "PLACED");
  await assert.rejects(core.placeOrder(u, p.confirmationId, true));
});
