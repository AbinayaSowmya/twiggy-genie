import type { User } from "./core.js";
import { q } from "./db.js";

/** The order this user has placed most often. */
export async function usual(u: User) {
  const [o] = await q(`select restaurant_id, items, count(*)::int times from orders where user_id=$1 and not cancelled
    group by restaurant_id, items order by count(*) desc, max(placed_at) desc limit 1`, [u.id]);
  if (!o) return null;
  const [r] = await q("select name from restaurants where id=$1", [o.restaurant_id]);
  return { restaurant: r?.name as string, items: o.items as { dishId: string; name: string; qty: number }[], times: o.times as number };
}
export const latestOrder = async (u: User) =>
  ({ orderId: ((await q("select id from orders where user_id=$1 order by id desc limit 1", [u.id]))[0]?.id ?? null) as number | null });
export const destination = async (u: User) =>
  ({ name: ((await q(`select r.name from cart_items c join dishes d on d.id=c.dish_id join restaurants r on r.id=d.restaurant_id
    where c.user_id=$1 limit 1`, [u.id]))[0]?.name ?? null) as string | null });
