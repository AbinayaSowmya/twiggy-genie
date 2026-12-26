import { test } from "node:test";
import assert from "node:assert/strict";
import { app } from "./api.js";
import "./seed.js";

test("signup, login, profile, isolation", async () => {
  const server = app.listen(0), base = `http://localhost:${(server.address() as any).port}`;
  const call = async (path: string, method = "GET", body?: unknown, token?: string) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: (await r.json()) as any };
  };
  try {
    const creds = { email: "a@example.com", password: "password123" };
    const profile = { diet: "veg", allergens: ["peanuts"], city: "Chennai", budget: 400 };
    assert.equal((await call("/api/signup", "POST", { ...creds, profile })).status, 200);
    assert.equal((await call("/api/signup", "POST", { ...creds, profile })).status, 400);
    const { token } = (await call("/api/login", "POST", creds)).data;
    assert.deepEqual((await call("/api/profile", "GET", undefined, token)).data.allergens, ["peanut"]);
    assert.equal((await call("/api/profile", "PUT", { ...profile, budget: 900 }, token)).data.budget, 900);
    const list = (await call("/api/restaurants", "GET", undefined, token)).data;
    assert.ok((await call(`/api/restaurants/${list[0].id}/menu`, "GET", undefined, token)).data.length);
    assert.equal((await call("/api/profile", "GET", undefined, "bad")).status, 401);
    assert.ok((await (await fetch(base)).text()).includes('id="signup"'));
  } finally { server.close(); }
});
