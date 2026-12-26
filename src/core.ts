// Every rule lives here. REST, MCP and Genie must all go through these functions.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { q } from "./db.js";

export class Refused extends Error {}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

const ALIAS: Record<string, string> = { peanuts: "peanut", nuts: "tree_nut", "tree nuts": "tree_nut",
  "tree nut": "tree_nut", milk: "dairy", lactose: "dairy", wheat: "gluten", soya: "soy", eggs: "egg", prawn: "shellfish" };
export const Profile = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string().trim().toLowerCase().transform((a) => ALIAS[a] ?? a)).default([]),
  city: z.string(), budget: z.number().int().positive(),
  address: z.string().default(""), lat: z.number().optional(), lng: z.number().optional(),
});
export type User = z.infer<typeof Profile> & { id: number };

async function issueToken(id: number) {
  const token = randomBytes(32).toString("hex");
  await q("update users set token_hash=$1 where id=$2", [sha(token), id]);
  return token;
}
export async function createUser(input: unknown, email?: string, password?: string) {
  const p = Profile.parse(input);
  if (email && (await q("select 1 from users where email=$1", [email])).length) throw new Refused("Email already registered");
  const salt = randomBytes(16).toString("hex");
  const stored = password ? `${salt}:${scryptSync(password, salt, 32).toString("hex")}` : null;
  const [u] = await q(`insert into users(email,password,diet,allergens,city,address,lat,lng,budget)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [email ?? null, stored, p.diet, p.allergens, p.city, p.address, p.lat ?? null, p.lng ?? null, p.budget]);
  return { token: await issueToken(u.id) };
}
export async function login(email: string, password: string) {
  const [u] = await q("select id,password from users where email=$1", [email]);
  const [salt, hash] = u?.password?.split(":") ?? [];
  if (!hash || !timingSafeEqual(Buffer.from(hash, "hex"), scryptSync(password, salt, 32)))
    throw new Refused("Wrong email or password");
  return { token: await issueToken(u.id) };
}
export async function userFromToken(token: string): Promise<User | undefined> {
  return (await q("select * from users where token_hash=$1", [sha(token)]))[0];
}

export function violation(u: User, d: any): string | null {
  const bad = [...d.allergens, ...(d.egg && !d.allergens.includes("egg") ? ["egg"] : [])].filter((a: string) => u.allergens.includes(a.toLowerCase()));
  if (bad.length) return `contains allergen: ${bad.join(", ")}`;
  const hasEgg = d.egg || d.allergens.includes("egg");
  const ok = u.diet === "nonveg" || (u.diet === "eggetarian" && (d.veg || hasEgg)) ||
    (u.diet === "veg" && d.veg && !hasEgg) || (u.diet === "jain" && d.jain && d.veg && !hasEgg);
  return ok ? null : `not allowed on a ${u.diet} diet`;
}

const km = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const r = Math.PI / 180;
  const x = (bLng - aLng) * r * Math.cos(((aLat + bLat) * r) / 2), y = (bLat - aLat) * r;
  return Math.hypot(x, y) * 6371;
};

export async function search(u: User, f: { cuisine?: string; maxPrice?: number; minRating?: number; maxEta?: number; vegOnly?: boolean; query?: string; minSpice?: number }, limit = 20) {
  // Without a saved location, assume the middle of the user's city.
  if (u.lat == null || u.lng == null) {
    const [c] = await q("select avg(lat) lat, avg(lng) lng from restaurants where lower(city)=lower($1)", [u.city]);
    u = { ...u, lat: c.lat ?? undefined, lng: c.lng ?? undefined };
  }
  const rows = await q(`select d.*, r.name restaurant, r.lat, r.lng, r.rating, r.cuisine from dishes d
    join restaurants r on r.id=d.restaurant_id where r.is_open and lower(r.city)=lower($1)`, [u.city]);
  return rows.map((d) => ({
      dishId: d.id, name: d.name, restaurantId: d.restaurant_id, restaurant: d.restaurant, price: d.price,
      spice: d.spice, rating: d.rating, cuisine: d.cuisine, veg: d.veg,
      // Assumption: 3 min per km, and a 3 km trip when the user has no location.
      etaMin: Math.round(d.prep_min + 3 * (u.lat != null && u.lng != null ? km(u.lat, u.lng, d.lat, d.lng) : 3)),
      blocked: violation(u, d),
    }))
    .filter((d) => !d.blocked && (!f.query || `${d.name} ${d.restaurant}`.toLowerCase().includes(f.query.toLowerCase())) && d.spice >= (f.minSpice ?? 0) && (!f.cuisine || d.cuisine.toLowerCase() === f.cuisine.toLowerCase()) &&
      (!f.vegOnly || d.veg) && d.price <= (f.maxPrice ?? Infinity) &&
      d.rating >= (f.minRating ?? 0) && d.etaMin <= (f.maxEta ?? Infinity))
    .map(({ blocked, ...d }) => d).slice(0, limit);
}

const cartRows = (u: User) => q(`select d.*, c.qty, r.is_open, r.city from cart_items c
  join dishes d on d.id=c.dish_id join restaurants r on r.id=d.restaurant_id
  where c.user_id=$1 order by d.id`, [u.id]);

function check(u: User, d: any) {
  if (!d.is_open) throw new Refused("Restaurant is closed");
  if (d.city.toLowerCase() !== u.city.toLowerCase()) throw new Refused("Restaurant does not deliver to your city");
  const why = violation(u, d);
  if (why) throw new Refused(`${d.name} ${why}`);
}
export async function viewCart(u: User) {
  const rows = await cartRows(u);
  return { items: rows.map((r) => ({ dishId: r.id, name: r.name, qty: r.qty, price: r.price })),
    total: rows.reduce((s, r) => s + r.price * r.qty, 0) };
}
/** Sets the quantity; 0 removes the dish. */
export async function setCartItem(u: User, dishId: string, qty: number) {
  z.number().int().min(0).max(50).parse(qty);
  if (qty === 0) await q("delete from cart_items where user_id=$1 and dish_id=$2", [u.id, dishId]);
  else {
    const [d] = await q(`select d.*, r.is_open, r.city from dishes d join restaurants r on r.id=d.restaurant_id where d.id=$1`, [dishId]);
    if (!d) throw new Refused("Unknown dish");
    check(u, d);
    if ((await cartRows(u)).some((c) => c.restaurant_id !== d.restaurant_id))
      throw new Refused("Cart has items from another restaurant; remove them first");
    await q(`insert into cart_items values($1,$2,$3) on conflict(user_id,dish_id) do update set qty=$3`, [u.id, dishId, qty]);
  }
  return viewCart(u);
}

const HIGH = 2000;
async function validCart(u: User) {
  const rows = await cartRows(u);
  if (!rows.length) throw new Refused("Cart is empty");
  rows.forEach((r) => check(u, r));
  const total = rows.reduce((s, r) => s + r.price * r.qty, 0);
  return { rows, total, hash: sha(JSON.stringify([u.address, rows.map((r) => [r.id, r.qty, r.price])])) };
}
export async function preview(u: User) {
  const { total, hash } = await validCart(u);
  const id = randomUUID();
  await q("insert into confirmations values($1,$2,$3,$4,now()+interval '5 minutes')", [id, u.id, hash, total]);
  return { confirmationId: id, ...(await viewCart(u)), overBudget: total > u.budget, needsHighValueConfirm: total > HIGH };
}
export async function placeOrder(u: User, confirmationId: string, confirmHighValue = false) {
  z.string().uuid().parse(confirmationId);
  const { rows, total, hash } = await validCart(u);
  if (total > HIGH && !confirmHighValue) throw new Refused(`Order is above ₹${HIGH}; ask the user to confirm again`);
  // Single statement, so one confirmation can't be used twice.
  const used = await q(`update confirmations set used=true where id=$1 and user_id=$2 and cart_hash=$3
    and not used and expires_at>now() returning id`, [confirmationId, u.id, hash]);
  if (!used.length) throw new Refused("Confirmation is invalid, expired or the cart changed; preview again");
  const [o] = await q("insert into orders(user_id,restaurant_id,items,total) values($1,$2,$3,$4) returning id",
    [u.id, rows[0].restaurant_id, JSON.stringify(rows.map((r) => ({ dishId: r.id, name: r.name, qty: r.qty }))), total]);
  await q("delete from cart_items where user_id=$1", [u.id]);
  return { orderId: o.id as number, total };
}

const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
export async function track(u: User, orderId: number) {
  const [o] = await q("select * from orders where id=$1 and user_id=$2", [orderId, u.id]);
  if (!o) throw new Refused("Order not found");
  // Simulator: one stage every 30 seconds, derived from the order time.
  const i = Math.min(4, Math.floor((Date.now() - new Date(o.placed_at).getTime()) / 30_000));
  return { orderId: o.id as number, status: o.cancelled ? "CANCELLED" : STAGES[i], total: o.total as number };
}
export async function cancel(u: User, orderId: number) {
  const { status } = await track(u, orderId);
  if (status !== "PLACED" && status !== "ACCEPTED") throw new Refused(`Cannot cancel a ${status} order`);
  await q("update orders set cancelled=true where id=$1 and user_id=$2", [orderId, u.id]);
  return track(u, orderId);
}

export async function searchRestaurants(u: User, f: Parameters<typeof search>[1]) {
  const out = new Map<string, any>();
  for (const d of await search(u, f, Infinity)) {
    const r = out.get(d.restaurantId) ?? { restaurantId: d.restaurantId, name: d.restaurant,
      cuisine: d.cuisine, rating: d.rating, etaMin: d.etaMin, dishes: [] };
    if (r.dishes.length < 3) r.dishes.push({ dishId: d.dishId, name: d.name, price: d.price, spice: d.spice });
    out.set(d.restaurantId, r);
  }
  return [...out.values()].slice(0, 10);
}
export async function menu(u: User, restaurantId: string) {
  const rows = await q(`select d.* from dishes d join restaurants r on r.id=d.restaurant_id
    where r.id=$1 and lower(r.city)=lower($2)`, [restaurantId, u.city]);
  if (!rows.length) throw new Refused("Restaurant not found in your city");
  return rows.map((d) => ({ dishId: d.id as string, name: d.name as string, price: d.price as number, blocked: violation(u, d) }));
}

export const getProfile = (u: User) => ({ diet: u.diet, allergens: u.allergens, city: u.city, address: u.address, budget: u.budget });
export async function updateProfile(u: User, input: unknown) {
  const p = Profile.parse(input);
  await q("update users set diet=$1, allergens=$2, city=$3, address=$4, budget=$5 where id=$6",
    [p.diet, p.allergens, p.city, p.address, p.budget, u.id]);
  return getProfile({ ...p, id: u.id });
}
export const cities = async () => (await q("select distinct city from restaurants order by city")).map((r) => r.city as string);
export const restaurants = (u: User) =>
  q("select id, name, cuisine, rating, is_open from restaurants where lower(city)=lower($1) order by rating desc", [u.city]);
