import {
  OFFICIAL_EMMA_URL,
  EMMA_QUERIES,
  PLAN_OPERATIONS,
  WALK_OPERATIONS,
  type EmmaOperation,
} from "../../src/lib/transit/emma-contract.js";

/**
 * The bounded MÁV adapter: only the fixed queries of `emma-contract.ts`, validated variables, the one
 * official endpoint, short caches and request limits. Shared by the local development server
 * (`server.ts`) and the deployed same-origin Vercel Function (`api/emma.ts`); it uses no Node APIs.
 */
const TTL: Record<EmmaOperation, number> = {
  stops: 300_000,
  vehicles: 10_000,
  search: 30_000,
  board: 10_000,
  trip: 30_000,
  plan: 15_000,
  planWalkAverse: 15_000,
  planBus: 15_000,
  planWalkAverseBus: 15_000,
  // Street walks do not change within a session; the browser keeps its own 60-day store too.
  walk1: 600_000,
  walk2: 600_000,
  walk3: 600_000,
  walk4: 600_000,
  walk5: 600_000,
  walk6: 600_000,
  walk7: 600_000,
  walk8: 600_000,
};
/** One retry of a request MÁV refused with 403, after this wait (ms) plus up to the same again at random. */
const REFUSAL_RETRY = 1500;
/** After a refusal, upstream starts stay at least this far apart (ms) for [CALM_FOR]. */
const CALM_GAP = 1000,
  CALM_FOR = 20_000;
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new Error("aborted"));
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), reject(new Error("aborted"))), { once: true });
  });
const MAX_BODY = 16_384,
  MAX_REPLY = 2_000_000;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const isPlan = (operation: EmmaOperation) => (PLAN_OPERATIONS as readonly string[]).includes(operation);
const isWalk = (operation: EmmaOperation) => (WALK_OPERATIONS as readonly string[]).includes(operation);

export function validateOperation(
  query: unknown,
  input: unknown,
): { operation: EmmaOperation; variables: Record<string, unknown> } {
  const operation = (Object.keys(EMMA_QUERIES) as EmmaOperation[]).find(
    (name) => EMMA_QUERIES[name] === query,
  );
  if (!operation) throw new Error("Unsupported GraphQL operation");
  const variables = record(input);
  const expected =
    operation === "vehicles" || operation === "stops"
      ? ["east", "north", "south", "west"]
      : operation === "search"
        ? ["name"]
        : operation === "board"
          ? ["id", "range", "start"]
          : isPlan(operation)
            ? ["date", "from", "time", "to"]
            : isWalk(operation)
              ? [
                  "date",
                  ...Array.from({ length: Number(operation.slice(4)) }, (_, i) => [`from${i}`, `to${i}`]).flat(),
                  "time",
                ].sort()
              : ["id"];
  if (Object.keys(variables).sort().join(",") !== expected.join(","))
    throw new Error("Invalid variables");
  if (operation === "vehicles" || operation === "stops") {
    const { south, west, north, east } = variables;
    if (
      ![south, west, north, east].every(
        (v) => typeof v === "number" && Number.isFinite(v),
      )
    )
      throw new Error("Invalid bounds");
    const s = south as number,
      w = west as number,
      n = north as number,
      e = east as number;
    if (
      s < 45.5 ||
      n > 48.8 ||
      w < 15.9 ||
      e > 23.1 ||
      n <= s ||
      e <= w ||
      n - s > 0.12 ||
      e - w > 0.2
    )
      throw new Error("Area must be bounded to Hungary");
  }
  if (
    operation === "search" &&
    (typeof variables.name !== "string" ||
      variables.name.trim().length < 2 ||
      variables.name.length > 100)
  )
    throw new Error("Invalid search text");
  if (isPlan(operation) || isWalk(operation)) {
    // Coordinates only (no place names), inside Hungary; a local date and time near today.
    const fields = isPlan(operation) ? ["from", "to"] : Object.keys(variables).filter((key) => /^(?:from|to)\d$/.test(key));
    for (const field of fields) {
      const match =
        typeof variables[field] === "string"
          ? /^(-?\d{1,2}(?:\.\d{1,8})?),(-?\d{1,3}(?:\.\d{1,8})?)$/.exec(variables[field])
          : null;
      const lat = Number(match?.[1]),
        lon = Number(match?.[2]);
      if (!match || lat < 45.5 || lat > 48.8 || lon < 15.9 || lon > 23.1)
        throw new Error("Planner endpoints must be coordinates in Hungary");
    }
    const date = typeof variables.date === "string" ? Date.parse(`${variables.date}T12:00:00Z`) : NaN;
    if (
      typeof variables.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(variables.date) ||
      !Number.isFinite(date) ||
      date < Date.now() - 2 * 86_400_000 ||
      date > Date.now() + 62 * 86_400_000 ||
      typeof variables.time !== "string" ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(variables.time)
    )
      throw new Error("Invalid planner date or time");
  }
  if (operation === "board" || operation === "trip") {
    if (
      typeof variables.id !== "string" ||
      !/^(?:1|hkir):[A-Za-z0-9_.:-]{1,160}$/.test(variables.id)
    )
      // MÁV (`1:`) and Volán (`hkir:`) identities: FUTÁR lacks rural Volán timetables, as on Android.
      throw new Error("Only explicit MÁV or Volán identities are supported");
  }
  if (operation === "board") {
    if (
      typeof variables.start !== "number" ||
      !Number.isInteger(variables.start) ||
      Math.abs(variables.start - Date.now() / 1000) > 3600 ||
      typeof variables.range !== "number" ||
      !Number.isInteger(variables.range) ||
      variables.range < 1 ||
      variables.range > 18_000
    )
      throw new Error("Invalid departure window");
  }
  return { operation, variables };
}

async function boundedText(
  stream: ReadableStream<Uint8Array> | null,
  maximum: number,
) {
  if (!stream) throw new Error("Empty body");
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maximum) {
        await reader.cancel();
        throw new Error("Body too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const part of chunks) {
    body.set(part, offset);
    offset += part.length;
  }
  return new TextDecoder().decode(body);
}

export function createEmmaRelay({
  origins,
  upstreamFetch = (input: string, init: RequestInit) => fetch(input, init),
  path = "/graphql",
  sameOrigin = false,
  identity,
  upstreamConcurrency = 6,
  upstreamGap = 0,
  refusalRetry = REFUSAL_RETRY,
  calmGap = CALM_GAP,
}: {
  origins: string[];
  upstreamFetch?: (input: string, init: RequestInit) => Promise<Response>;
  /** The GraphQL path (`/graphql` locally, `/api/emma` as the deployed Vercel Function). */
  path?: string;
  /** Also accept browser requests from the host serving this handler (the deployed site itself). */
  sameOrigin?: boolean;
  /** Served at `/health` (the local launcher's compatibility check); no health route without it. */
  identity?: Record<string, unknown>;
  /**
   * Upstream calls running at once, and the minimum time (ms) between their starts. MÁV's firewall
   * bans a datacenter address for minutes after a burst, so the deployed function queues its calls;
   * further requests wait for a slot (within their timeout) instead of all reaching MÁV together.
   */
  upstreamConcurrency?: number;
  upstreamGap?: number;
  /** Tests shorten the refusal retry wait and the calmer spacing after a refusal. */
  refusalRetry?: number;
  calmGap?: number;
}) {
  const allowed = new Set(origins);
  const cache = new Map<string, { body: string; until: number }>();
  const pending = new Map<
    string,
    Promise<{ body: string; status: number; retry?: string }>
  >();
  let cacheSize = 0,
    times: number[] = [],
    inFlight = 0,
    running = 0,
    lastStart = 0,
    refusedAt = 0,
    cooldown = 0;
  /** Waits for an upstream slot (concurrency and start spacing); the caller releases it. */
  const slot = async (signal: AbortSignal) => {
    for (;;) {
      const gap = Date.now() - refusedAt < CALM_FOR ? Math.max(upstreamGap, calmGap) : upstreamGap;
      const wait = lastStart + gap - Date.now();
      if (running < upstreamConcurrency && wait <= 0) {
        running++;
        lastStart = Date.now();
        return;
      }
      await pause(Math.max(wait, 40), signal);
    }
  };
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url),
      origin = request.headers.get("Origin");
    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
      "X-Content-Type-Options": "nosniff",
    });
    const ownHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
    const own = (() => {
      try {
        return sameOrigin && !!origin && new URL(origin).host === ownHost;
      } catch {
        return false;
      }
    })();
    if (origin && !allowed.has(origin) && !own)
      return Response.json(
        { error: "Origin not allowed" },
        { status: 403, headers },
      );
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Expose-Headers", "Retry-After");
    const response = (body: string, status = 200) =>
      new Response(body, { status, headers });
    const error = (text: string, status: number) =>
      response(JSON.stringify({ error: text }), status);
    if (identity && request.method === "GET" && url.pathname === "/health")
      return response(
        JSON.stringify({
          status: "ok",
          service: "Local MÁV adapter",
          ...identity,
          origins: [...allowed],
        }),
      );
    if (url.pathname !== path) return error("Not found", 404);
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return error("Method not allowed", 405);
    if (!request.headers.get("Content-Type")?.includes("application/json"))
      return error("JSON body required", 415);
    let operation: EmmaOperation, variables: Record<string, unknown>;
    try {
      const input = record(
        JSON.parse(await boundedText(request.body, MAX_BODY)),
      );
      if (
        Object.keys(input).some((key) => key !== "query" && key !== "variables")
      )
        throw new Error("Unsupported request field");
      ({ operation, variables } = validateOperation(
        input.query,
        input.variables,
      ));
    } catch {
      return error("Unsupported or invalid MÁV request", 400);
    }
    const key = JSON.stringify([
      operation,
      Object.entries(variables).sort(([a], [b]) => a.localeCompare(b)),
    ]);
    const cached = cache.get(key);
    if (cached && cached.until > Date.now()) return response(cached.body);
    if (cooldown > Date.now()) {
      headers.set(
        "Retry-After",
        String(Math.ceil((cooldown - Date.now()) / 1000)),
      );
      return error("MÁV retry cooldown", 429);
    }
    let shared = pending.get(key);
    if (!shared) {
      times = times.filter((time) => Date.now() - time < 60_000);
      if (times.length >= 60) {
        headers.set("Retry-After", "10");
        return error("Local adapter request limit", 429);
      }
      // A queued (deployed) adapter lets more requests wait for a slot than the local one runs at once.
      if (inFlight >= (upstreamGap ? 16 : 6)) {
        // Momentary congestion (a slow national plan holds a slot): retry shortly, no global pause.
        headers.set("Retry-After", "1");
        return error("Local adapter busy", 429);
      }
      times.push(Date.now());
      inFlight++;
      shared = (async () => {
        const controller = new AbortController(),
          // EMMA's national planner routinely needs 8–10 s; other queries keep the short limit.
          timer = setTimeout(
            () => controller.abort(),
            isPlan(operation) || isWalk(operation) ? 20_000 : 6000,
          );
        try {
          const call = async () => {
            await slot(controller.signal);
            try {
              return await upstreamFetch(OFFICIAL_EMMA_URL, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Accept: "application/json",
                },
                body: JSON.stringify({ query: EMMA_QUERIES[operation], variables }),
                signal: controller.signal,
                redirect: "error",
                cache: "no-store",
              });
            } finally {
              running--;
            }
          };
          let upstream = await call();
          // MÁV's firewall refuses requests from datacenter addresses (the deployed function) after a
          // burst. Retry a refusal once, later and with calmer spacing for everyone, instead of failing
          // it at once; never turn one refusal into a pause for all requests.
          if (upstream.status === 403) {
            refusedAt = Date.now();
            await upstream.body?.cancel().catch(() => undefined);
            await pause(refusalRetry + Math.random() * refusalRetry, controller.signal);
            upstream = await call();
            if (upstream.status === 403) refusedAt = Date.now();
          }
          if (!upstream.ok) {
            // Only a real rate limit pauses every MÁV request, for as long as MÁV asks (30 s by default).
            if (upstream.status === 429) {
              const asked = Number(upstream.headers.get("Retry-After"));
              cooldown = Date.now() + (asked > 0 ? Math.min(asked, 120) : 30) * 1000;
            }
            return {
              body: JSON.stringify({
                error: `MÁV upstream unavailable (${upstream.status})`,
              }),
              status: 502,
            };
          }
          const body = await boundedText(upstream.body, MAX_REPLY),
            json = record(JSON.parse(body));
          if (!json.data || (Array.isArray(json.errors) && json.errors.length))
            return {
              body: JSON.stringify({ error: "MÁV query failed" }),
              status: 502,
            };
          cacheSize -= cache.get(key)?.body.length ?? 0;
          cacheSize += body.length;
          cache.set(key, { body, until: Date.now() + TTL[operation] });
          while (cacheSize > MAX_REPLY || cache.size > 60) {
            const oldest = cache.keys().next().value!;
            cacheSize -= cache.get(oldest)!.body.length;
            cache.delete(oldest);
          }
          return { body, status: 200 };
        } catch {
          return {
            body: JSON.stringify({
              error: "MÁV connection failed or timed out",
            }),
            status: 502,
          };
        } finally {
          clearTimeout(timer);
          inFlight--;
          pending.delete(key);
        }
      })();
      pending.set(key, shared);
    }
    const result = await shared;
    return response(result.body, result.status);
  };
}

