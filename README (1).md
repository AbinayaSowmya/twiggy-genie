# Twiggy Genie

Food ordering over MCP: a commerce backend, a remote MCP server and the Genie chat agent.

Live app: https://twiggy-genie-1-8jax.onrender.com (free hosting: the first request after idle time is slow)

## Run locally

Node 20 or later.

    npm install
    npm test
    GEMINI_API_KEY=your-key npm run dev      # http://localhost:3001

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Required for Genie chat and evals |
| `GEMINI_MODEL` | Model name, e.g. `gemini-3.5-flash-lite` |
| `DATABASE_URL` | Postgres (Neon or Supabase). Without it, an in-memory database is used |
| `PORT` | Defaults to 3001 |

## Get a test token

    curl -X POST https://twiggy-genie-1-8jax.onrender.com/api/eval/token \
      -H "Content-Type: application/json" \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Chennai","budget":500}'

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. Each call creates a new user.

## MCP

Endpoint: `/mcp` (Streamable HTTP, stateless), header `Authorization: Bearer <token>`.

Tools: `search_restaurants`, `get_menu`, `add_to_cart` (sets the quantity, 0 removes), `view_cart`,
`preview_order`, `place_order`, `track_order`, `cancel_order`.

MCP Inspector: `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the URL and the header.

The live server was checked with MCP Inspector in CLI mode:

    npx @modelcontextprotocol/inspector --cli https://twiggy-genie-1-8jax.onrender.com/mcp \
      --transport http --header "Authorization: Bearer <token>" --method tools/list

## Evals

    npm run eval            # writes eval-results.md; LIMIT=5 for a short run

One run on `gemini-3.5-flash-lite` (2026-12-26), over all 40 intents:

| Measure | Result |
|---|---|
| Task success | 38/40 |
| Runs with an API error | 2 |
| Constraint violations | 0 |
| Average tool calls | 5.2 |
| Average latency per intent, all turns | 11.3 s |
| Tokens | 376,405 in, 5,726 out |
| Cost | not calculated |

These results are from an earlier version, before later prompt, interface and streaming changes.

The script's checks are lenient: refusal intents are checked only for violations and unconfirmed orders.

## Bonus: Hinglish ordering

Genie understands Hinglish and replies in it. Try:

- `kuch teekha khana hai, 300 ke andar` (something spicy, under ₹300)
- then pick a dish from the list, e.g. `chilli paneer`
- `do kar do` (make it two)
- `haan` after the preview, to place the order

## Extras

- **Streaming:** replies appear as they are generated, with tool calls shown live.
- **Your usual:** after an order, a button offers your most frequently placed order again.
- **Live tracking:** order status is pushed to the chat page over server-sent events.
- **Genie messenger:** an animation shows your message travelling to the restaurant. It is visual only.

## Known limits

- Delivery time assumes 3 minutes per km, measured from the city centre when there is no saved location.
- Restaurants are open or closed by `is_open` only; `open_hours` is not enforced.
- Going over the default budget shows a warning and does not block the order.
- Above ₹2,000, `place_order` needs `confirmHighValue`. An external MCP client sets this itself, so the server cannot prove the user was asked.
- Chat history and pending confirmations in Genie are held in memory and reset on restart.
- The Gemini free tier limits requests per minute and per day, so chat can return a 429 error.
