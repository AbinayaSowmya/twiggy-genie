import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { app } from "./api.js";
import { createUser } from "./core.js";
import "./sample.js";

test("order through MCP", async () => {
  const server = app.listen(0);
  try {
    const { token } = await createUser({ diet: "veg", allergens: ["peanut"], city: "Chennai", budget: 500 });
    const c = new Client({ name: "t", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(new URL(`http://localhost:${(server.address() as any).port}/mcp`),
      { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    assert.equal((await c.listTools()).tools.length, 8);
    const call = async (name: string, args = {}) => (await c.callTool({ name, arguments: args })) as any;
    assert.equal((await call("search_restaurants")).structuredContent.restaurants.length, 1);
    await call("get_menu", { restaurantId: "s1" });
    assert.ok((await call("add_to_cart", { dishId: "d2", qty: 1 })).isError);
    await call("add_to_cart", { dishId: "d1", qty: 2 });
    await call("view_cart");
    const p = (await call("preview_order")).structuredContent;
    const o = (await call("place_order", { confirmationId: p.confirmationId })).structuredContent;
    await call("track_order", { orderId: o.orderId });
    assert.equal((await call("cancel_order", { orderId: o.orderId })).structuredContent.status, "CANCELLED");
    await c.close();
  } finally { server.close(); }
});
