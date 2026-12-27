# Architecture

    Browser ──► /api/chat ──► Genie agent ──► Gemini
                                  │ MCP client
    Claude, Cursor, Inspector ──► /mcp ──┐
    REST clients ──► /api/* ─────────────┤
                                         ▼
                                   src/core.ts  (all rules)
                                         ▼
                              Postgres (Neon) or PGlite

One Node process (Express, TypeScript) serves the web page, REST API, MCP server and agent.

| File | Role |
|---|---|
| `core.ts` | Auth, profile, search, cart, guardrails, confirmation, order lifecycle |
| `mcp.ts` | Eight typed tools over `core.ts`, one server per request, bound to the token's user |
| `agent.ts` | Gemini tool loop that reaches the app only through MCP |
| `db.ts`, `seed.ts` | Schema and dataset loading |

## Guardrails

- Allergen and diet checks run in `core.ts` at add to cart, preview and place order. Egg dishes count as containing egg.
- A confirmation id is tied to the user and a hash of the cart, expires in 5 minutes and works once.
- Genie's model is never given `place_order`. Code calls it only after the user replies yes.
- Restaurant descriptions are not stored, so instructions hidden in them never reach a model. Names are still passed on as data.
- Passwords are hashed with scrypt; tokens are stored as SHA-256 hashes. Orders and carts are filtered by user.

## Order lifecycle

Status is derived from the order time, one stage every 30 seconds: PLACED, ACCEPTED, PREPARING,
OUT_FOR_DELIVERY, DELIVERED. No timers, so it survives restarts. Cancel is allowed up to ACCEPTED.

## Trade-offs

- A new login replaces the user's earlier token.
- Search filters in application code, which is fine for 3,000 dishes.
- No rate limiting on signup or the test token endpoint.
