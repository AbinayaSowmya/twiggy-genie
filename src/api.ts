import express, { type Request, type Response } from "express";
import { z } from "zod";
import * as core from "./core.js";
import { chat } from "./agent.js";
import { destination, latestOrder, usual } from "./extras.js";
import { handleMcp } from "./mcp.js";

export const app = express();
app.use(express.json());
class Unauthorized extends Error {}
const run = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { res.json(await fn(req)); }
  catch (e) {
    if (e instanceof Unauthorized) res.status(401).json({ error: e.message });
    else if (e instanceof core.Refused) res.status(400).json({ error: e.message });
    else if (e instanceof z.ZodError) res.status(422).json({ error: e.issues });
    else { console.error(e); res.status(500).json({ error: "Server error" }); }
  }
};
const authed = (fn: (u: core.User, req: Request) => Promise<unknown>) => run(async (req) => {
  const u = await core.userFromToken(req.headers.authorization?.replace("Bearer ", "") ?? "");
  if (!u) throw new Unauthorized("Unauthorized");
  return fn(u, req);
});
const Creds = z.object({ email: z.string().email(), password: z.string().min(8) });

app.post("/api/eval/token", run((r) => core.createUser(r.body)));
app.post("/api/signup", run(async (r) => { const c = Creds.parse(r.body); return core.createUser(r.body.profile, c.email, c.password); }));
app.post("/api/login", run(async (r) => { const c = Creds.parse(r.body); return core.login(c.email, c.password); }));
app.get("/api/search", authed((u, r) => core.search(u, z.object({ cuisine: z.string().optional(),
  maxPrice: z.coerce.number().optional(), minRating: z.coerce.number().optional(), maxEta: z.coerce.number().optional(),
  vegOnly: z.enum(["true", "false"]).transform((v) => v === "true").optional() }).parse(r.query))));
app.get("/api/cities", run(() => core.cities()));
app.get("/api/profile", authed(async (u) => core.getProfile(u)));
app.put("/api/profile", authed((u, r) => core.updateProfile(u, r.body)));
app.get("/api/restaurants", authed((u) => core.restaurants(u)));
app.get("/api/restaurants/:id/menu", authed((u, r) => core.menu(u, String(r.params.id))));
app.get("/api/usual", authed((u) => usual(u)));
app.get("/api/latest-order", authed((u) => latestOrder(u)));
app.get("/api/destination", authed((u) => destination(u)));
// Live tracking over server-sent events.
app.get("/api/orders/:id/stream", async (req, res) => {
  const u = await core.userFromToken(req.headers.authorization?.replace("Bearer ", "") ?? "");
  const id = Number(req.params.id);
  if (!u || !Number.isInteger(id)) { res.status(401).end(); return; }
  let last = "", timer: NodeJS.Timeout | undefined, closed = false;
  res.on("close", () => { closed = true; clearTimeout(timer); });
  const tick = async () => {
    try {
      const o = await core.track(u, id);
      if (closed) return;
      if (!res.headersSent) res.setHeader("Content-Type", "text/event-stream");
      if (o.status !== last) res.write(`data: ${JSON.stringify(o)}\n\n`);
      last = o.status;
      if (o.status === "DELIVERED" || o.status === "CANCELLED") res.end();
      else timer = setTimeout(tick, 3000);
    } catch { if (!res.headersSent) res.status(404); res.end(); }
  };
  await tick();
});
app.get("/api/cart", authed((u) => core.viewCart(u)));
app.put("/api/cart", authed((u, r) => core.setCartItem(u, String(r.body.dishId), r.body.qty)));
app.post("/api/orders/preview", authed((u) => core.preview(u)));
app.post("/api/orders", authed((u, r) => core.placeOrder(u, r.body.confirmationId, r.body.confirmHighValue === true)));
app.get("/api/orders/:id", authed((u, r) => core.track(u, z.coerce.number().int().parse(r.params.id))));
app.delete("/api/orders/:id", authed((u, r) => core.cancel(u, z.coerce.number().int().parse(r.params.id))));
app.all("/mcp", handleMcp);
app.use(express.static("public"));
app.post("/api/chat", async (req, res) => {
  const { token, message } = req.body ?? {};
  if (typeof message !== "string" || !(await core.userFromToken(String(token)))) { res.status(401).end(); return; }
  res.setHeader("Content-Type", "application/x-ndjson");
  const emit = (e: object) => void res.write(JSON.stringify(e) + "\n");
  try { await chat(token, message.slice(0, 1000), `http://localhost:${req.socket.localPort}/mcp`, emit); }
  catch (e) { console.error(e); emit({ type: "error", text: (e as Error).message }); }
  res.end();
});
if (process.argv[1]?.endsWith("api.ts")) {
  await import(process.env.SAMPLE ? "./sample.js" : "./seed.js");
  app.listen(Number(process.env.PORT ?? 3001), () => console.log("API ready"));
}
