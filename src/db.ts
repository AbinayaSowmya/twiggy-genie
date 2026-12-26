import { PGlite } from "@electric-sql/pglite";
// Embedded Postgres for development. Swap for Neon/Supabase when deploying.
export const db = new PGlite(process.env.DATA_DIR);
export const q = async <T = any>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

await db.exec(`
create table if not exists users(id serial primary key, email text unique, password text,
  token_hash text unique, diet text not null, allergens text[] not null, city text not null,
  address text not null default '', lat float, lng float, budget int not null);
create table if not exists restaurants(id text primary key, name text, city text, cuisine text,
  rating float, lat float, lng float, is_open boolean);
create table if not exists dishes(id text primary key, restaurant_id text references restaurants,
  name text, price int, veg boolean, egg boolean, jain boolean, allergens text[], spice int, prep_min int);
create table if not exists cart_items(user_id int references users, dish_id text references dishes,
  qty int check (qty > 0), primary key(user_id, dish_id));
create table if not exists confirmations(id uuid primary key, user_id int references users,
  cart_hash text, total int, expires_at timestamptz, used boolean default false);
create table if not exists orders(id serial primary key, user_id int references users,
  restaurant_id text, items jsonb, total int, placed_at timestamptz default now(), cancelled boolean default false);
`);
