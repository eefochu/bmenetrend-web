import { createEmmaRelay } from "../tools/emma-relay/relay.js";

/**
 * The deployed MÁV adapter (a Vercel Function beside the static export). The official EMMA endpoint
 * sends no CORS headers and refuses the Cloudflare Worker, so the site's own origin relays the same
 * fixed, validated queries as the local development adapter (tools/emma-relay). The Vercel build
 * points the browser here with NEXT_PUBLIC_EMMA_GRAPHQL_URL=/api/emma (vercel.json).
 */
const relay = createEmmaRelay({
  origins: [],
  sameOrigin: true,
  path: "/api/emma",
  // MÁV bans a datacenter address for minutes after a burst: at most four calls at once, four starts a second.
  upstreamConcurrency: 4,
  upstreamGap: 250,
});

export function POST(request: Request) {
  return relay(request);
}

export function OPTIONS(request: Request) {
  return relay(request);
}
