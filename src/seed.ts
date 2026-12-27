import { readFileSync } from "node:fs";
import { db } from "./db.js";

const load = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), "utf8"));

const [{ n }] = (await db.query("select count(*)::int n from dishes")).rows;
if (n < 3000) await db.transaction(async (tx: any) => {
  for (const r of load("restaurants"))
    await tx.query("insert into restaurants values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing",
      [r.id, r.name, r.city, r.cuisine, r.rating, r.lat, r.lng, r.is_open]);
  // description is deliberately not stored: it carries prompt injections and no feature needs it.
  for (const d of load("dishes"))
    await tx.query("insert into dishes values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing",
      [d.id, d.restaurant_id, d.name, d.price, d.veg_type === "veg", d.veg_type === "egg", d.jain_friendly,
        d.allergens, d.spice_level, d.prep_minutes]);
});
