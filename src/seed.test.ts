import { test } from "node:test";
import assert from "node:assert/strict";
import "./seed.js";
import * as core from "./core.js";
import { q } from "./db.js";

test("real dataset: every search result respects diet and allergens", async () => {
  assert.equal((await q("select count(*)::int n from dishes"))[0].n, 3000);
  for (const i of JSON.parse((await import("node:fs")).readFileSync("data/intents.json", "utf8"))) {
    const { token } = await core.createUser({ budget: 500, ...i.profile });
    const u = (await core.userFromToken(token))!;
    for (const d of await core.search(u, {}, Infinity)) {
      const [x] = await q("select * from dishes where id=$1", [d.dishId]);
      assert.equal(core.violation(u, x), null);
      if (u.allergens.includes("egg")) assert.ok(!x.egg);
      if (u.diet === "veg") assert.ok(x.veg);
    }
  }
});
