import { test } from "node:test";
import assert from "node:assert/strict";
import { app } from "./api.js";
import { chat } from "./agent.js";
import { createUser } from "./core.js";
import "./sample.js";

test("agent orders only after yes (Gemini faked)", async () => {
  const server = app.listen(0), real = globalThis.fetch;
  const script = [{ functionCall: { name: "add_to_cart", args: { dishId: "d1", qty: 1 } } },
    { functionCall: { name: "preview_order", args: {} } }, { text: "Reply yes" }];
  globalThis.fetch = (async (u: any, o: any) => String(u).includes("googleapis")
    ? new Response("data: " + JSON.stringify({ candidates: [{ content: { parts: [script.shift()] } }] }) + "\r\n\r\n") : real(u, o)) as typeof fetch;
  try {
    const { token } = await createUser({ diet: "veg", allergens: [], city: "Chennai", budget: 500 });
    const url = `http://localhost:${(server.address() as any).port}/mcp`, seen: any[] = [];
    await chat(token, "one dosa", url, (e) => seen.push(e));
    assert.ok(!seen.some((e) => e.name === "place_order"));
    await chat(token, "yes", url, (e) => seen.push(e));
    assert.ok(seen.some((e) => e.type === "text" && /placed/.test(e.text)));
  } finally { globalThis.fetch = real; server.close(); }
});
