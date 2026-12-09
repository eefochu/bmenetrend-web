import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EMMA_QUERIES } from "../../src/lib/transit/emma-contract";
import { createEmmaRelay as createRelay } from "./relay";

export { validateOperation } from "./relay";

// Identify compatible adapters without exposing the local workspace path.
export const RELAY_IDENTITY = {
  protocol: 1,
  workspace: createHash("sha256")
    .update(realpathSync(fileURLToPath(new URL("../../", import.meta.url))))
    .digest("hex"),
  contract: createHash("sha256")
    .update(JSON.stringify(EMMA_QUERIES))
    .digest("hex"),
};

/** The local development adapter: `/graphql` and `/health`, for the given frontend origins. */
export const createEmmaRelay = (options: { origins: string[]; upstreamFetch?: (input: string, init: RequestInit) => Promise<Response> }) =>
  createRelay({ ...options, identity: RELAY_IDENTITY });

if (import.meta.main) {
  const port = Number(process.env.EMMA_RELAY_PORT ?? 8788);
  const origins = (
    process.env.EMMA_RELAY_ORIGINS ??
    "http://localhost:3000,http://127.0.0.1:3000"
  )
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    fetch: createEmmaRelay({ origins }),
  });
  console.log(`Local MÁV adapter: http://localhost:${server.port}/graphql`);
}
