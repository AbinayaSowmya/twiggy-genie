import { test } from "node:test";
import assert from "node:assert/strict";
import { app } from "./api.js";
import * as core from "./core.js";
import { usual } from "./extras.js";
import "./sample.js";

test("usual order and live tracking", async () => {
  const server = app.listen(0);
  try {
    const { token } = await core.createUser({ diet: "veg", city: "Chennai", budget: 500 });
    const u = (await core.userFromToken(token))!;
    assert.equal(await usual(u), null);
    await core.setCartItem(u, "d1", 2);
    const o = await core.placeOrder(u, (await core.preview(u)).confirmationId);
    assert.equal((await usual(u))!.items[0].qty, 2);
    const r = await fetch(`http://localhost:${(server.address() as any).port}/api/orders/${o.orderId}/stream`, { headers: { Authorization: `Bearer ${token}` } });
    const reader = r.body!.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /PLACED/);
    await reader.cancel();
  } finally { server.close(); }
});
