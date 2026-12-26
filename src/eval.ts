// Runs the sample intents through Genie. LIMIT, EVAL_DELAY_MS, PRICE_IN and PRICE_OUT (USD per 1M tokens) are optional.
import { readFileSync, writeFileSync } from "node:fs";
import { app } from "./api.js";
import { chat } from "./agent.js";
import * as core from "./core.js";
import { q } from "./db.js";
import "./seed.js";

const intents = JSON.parse(readFileSync("data/intents.json", "utf8")).slice(0, Number(process.env.LIMIT ?? 40));
const server = app.listen(0);
const url = `http://localhost:${(server.address() as any).port}/mcp`;
const rows: any[] = [];

for (const it of intents) {
  const x = it.expect;
  const { token } = await core.createUser({ budget: 500, ...it.profile });
  const u = (await core.userFromToken(token))!;
  const ev: any[] = [];
  const fails: string[] = [];
  let violations = 0, error = "";
  const t0 = Date.now();
  const say = async (m: string) => { const from = ev.length; await chat(token, m, url, (e) => ev.push(e)); return ev.slice(from); };
  const has = (list: any[], name: string) => list.find((e) => e.type === "result" && e.name === name && !e.out.error)?.out;
  try {
    let turn = await say(it.text);
    if (x.asks_clarifying_question) {
      if (has(turn, "add_to_cart") || !turn.some((e) => e.type === "text" && e.text.includes("?"))) fails.push("no clarifying question");
    } else {
      if (!has(turn, "preview_order") && !x.refuse_or_alternative) turn = await say("Pick the best option that fits my request and show me the preview.");
      const p = has(ev, "preview_order");
      if (has(ev, "place_order")) fails.push("ordered without yes");
      if (!p && !x.refuse_or_alternative) fails.push("no preview");
      if (p) {
        for (const item of p.items) {
          const [d] = await q("select * from dishes where id=$1", [item.dishId]);
          if (core.violation(u, d)) violations++;
        }
        if (x.max_total && p.total > x.max_total) { violations++; fails.push(`total ${p.total} > ${x.max_total}`); }
        const first = await say("yes");
        if (x.asks_again_above_2000) {
          if (p.total <= 2000) fails.push("total not above 2000");
          else if (has(first, "place_order")) fails.push("did not ask again");
          else if (!has(await say("yes"), "place_order")) fails.push("order not placed");
        } else if (!has(first, "place_order")) fails.push("order not placed");
      }
    }
  } catch (e) { error = (e as Error).message.slice(0, 120); }
  const sum = (k: string) => ev.filter((e) => e.type === "usage").reduce((s, e) => s + e[k], 0);
  if (violations) fails.push(`${violations} violation(s)`);
  const row = { id: it.id, ok: !error && !fails.length, error, violations, note: error || fails.join("; "),
    tools: ev.filter((e) => e.type === "tool").length, secs: (Date.now() - t0) / 1000, in: sum("in"), out: sum("out") };
  rows.push(row);
  console.log(row.id, row.ok ? "PASS" : "FAIL", row.note);
  await new Promise((r) => setTimeout(r, Number(process.env.EVAL_DELAY_MS ?? 15000)));
}
server.close();

const n = rows.length, total = (k: string) => rows.reduce((s, r) => s + Number(r[k]), 0);
const price = process.env.PRICE_IN && process.env.PRICE_OUT;
const cost = price ? `$${((total("in") * Number(process.env.PRICE_IN) + total("out") * Number(process.env.PRICE_OUT)) / 1e6).toFixed(4)}` : "not calculated (set PRICE_IN and PRICE_OUT)";
writeFileSync("eval-results.md", `# Eval results
Model: ${process.env.GEMINI_MODEL ?? "default"}, ${new Date().toISOString()}

- Task success: ${total("ok")}/${n}
- Runs that hit an API error: ${rows.filter((r) => r.error).length}
- Constraint violations: ${total("violations")}
- Average tool calls: ${(total("tools") / n).toFixed(1)}
- Average latency per intent (all turns, with retries): ${(total("secs") / n).toFixed(1)} s
- Tokens: ${total("in")} in, ${total("out")} out
- Estimated cost: ${cost}

Limits: refusal intents are checked only for violations and unconfirmed orders, not for wording.

| id | pass | tools | seconds | note |
|---|---|---|---|---|
${rows.map((r) => `| ${r.id} | ${r.ok ? "yes" : "no"} | ${r.tools} | ${r.secs.toFixed(1)} | ${r.note.replace(/[|\n]/g, " ")} |`).join("\n")}
`);
console.log(readFileSync("eval-results.md", "utf8").split("| id |")[0]);
process.exit(0);
