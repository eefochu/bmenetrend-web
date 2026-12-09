import { expect, test, mock } from "bun:test";
import { createEmmaRelay, validateOperation } from "../tools/emma-relay/server";
import {
  EMMA_QUERIES,
  OFFICIAL_EMMA_URL,
} from "../src/lib/transit/emma-contract";

const origin = "http://localhost:3000";
const variables = { south: 47.45, west: 18.8, north: 47.5, east: 18.87 };
const request = (
  query: string = EMMA_QUERIES.vehicles,
  vars: object = variables,
  from = origin,
) =>
  new Request("http://localhost:8788/graphql", {
    method: "POST",
    headers: { Origin: from, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: vars }),
  });
const mockedFetch = (
  handler: (
    url: string | URL | Request,
    init?: RequestInit,
  ) => Promise<Response>,
) => mock(handler) as unknown as typeof fetch;

test("adapter supplies actual browser CORS headers and fixed official upstream", async () => {
  const upstream = mockedFetch(async (url, init) => {
    expect(url).toBe(OFFICIAL_EMMA_URL);
    expect(init?.redirect).toBe("error");
    return Response.json({
      data: { vehiclePositions: [{ vehicleId: "1:real-feed" }] },
    });
  });
  const handler = createEmmaRelay({
    origins: [origin],
    upstreamFetch: upstream,
  });
  const preflight = await handler(
    new Request("http://localhost:8788/graphql", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    }),
  );
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  const response = await handler(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    data: { vehiclePositions: [{ vehicleId: "1:real-feed" }] },
  });
});
test("unapproved origins, arbitrary GraphQL and oversized areas never reach upstream", async () => {
  const upstream = mockedFetch(async () => Response.json({ data: {} })),
    handler = createEmmaRelay({ origins: [origin], upstreamFetch: upstream });
  expect(
    (
      await handler(
        request(EMMA_QUERIES.vehicles, variables, "https://unapproved.example"),
      )
    ).status,
  ).toBe(403);
  expect((await handler(request("{ __schema { types {name} } }"))).status).toBe(
    400,
  );
  expect(
    (
      await handler(
        request(EMMA_QUERIES.vehicles, {
          south: 46,
          west: 16,
          north: 48,
          east: 22,
        }),
      )
    ).status,
  ).toBe(400);
  expect(
    (await handler(request(EMMA_QUERIES.trip, { id: "BKK_F00057" }))).status,
  ).toBe(400);
  expect(
    (await handler(request(EMMA_QUERIES.trip, { id: "BKK:F00057" }))).status,
  ).toBe(400);
  expect(
    (
      await handler(
        request(EMMA_QUERIES.trip, {
          id: "1:trip",
          url: "https://example.com",
        }),
      )
    ).status,
  ).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});
test("identical adapter requests are coalesced and TTL-cached", async () => {
  let finish!: () => void;
  const upstream = mockedFetch(async () => {
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    return Response.json({ data: { vehiclePositions: [] } });
  });
  const handler = createEmmaRelay({
    origins: [origin],
    upstreamFetch: upstream,
  });
  const one = handler(request()),
    two = handler(request());
  // Request body parsing yields before the single upstream call.
  await new Promise((resolve) => setTimeout(resolve, 5));
  finish();
  expect((await one).status).toBe(200);
  expect((await two).status).toBe(200);
  expect((await handler(request())).status).toBe(200);
  expect(upstream).toHaveBeenCalledTimes(1);
});
test("GraphQL failures are not cached as empty successful snapshots", async () => {
  const upstream = mockedFetch(async () =>
      Response.json({ data: null, errors: [{ message: "backend failure" }] }),
    ),
    handler = createEmmaRelay({ origins: [origin], upstreamFetch: upstream });
  expect((await handler(request())).status).toBe(502);
  expect((await handler(request())).status).toBe(502);
  expect(upstream).toHaveBeenCalledTimes(2);
});
test("relay refuses oversized payloads and stale board requests", async () => {
  const handler = createEmmaRelay({
    origins: [origin],
    upstreamFetch: mockedFetch(async () => Response.json({ data: {} })),
  });
  const big = new Request("http://localhost:8788/graphql", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: "x".repeat(20000),
  });
  expect((await handler(big)).status).toBe(400);
  expect(() =>
    validateOperation(EMMA_QUERIES.board, {
      id: "1:station",
      start: 0,
      range: 3600,
    }),
  ).toThrow();
});
test("Volán stop boards and trips pass, other operators' IDs do not", () => {
  const start = Math.floor(Date.now() / 1000);
  expect(() =>
    validateOperation(EMMA_QUERIES.board, { id: "hkir:hkir_669106_2", start, range: 7200 }),
  ).not.toThrow();
  expect(() => validateOperation(EMMA_QUERIES.trip, { id: "hkir:hkir_8464_328-3" })).not.toThrow();
  expect(() => validateOperation(EMMA_QUERIES.trip, { id: "BKK:F00057" })).toThrow();
});
test("planner queries accept coordinates in Hungary and a near date only", async () => {
  const { EMMA_QUERIES: Q } = await import("../src/lib/transit/emma-contract");
  const today = new Date().toISOString().slice(0, 10);
  const ok = { from: "47.570300,18.404000", to: "47.473100,18.823700", date: today, time: "07:21:00" };
  expect(() => validateOperation(Q.plan, ok)).not.toThrow();
  expect(() => validateOperation(Q.planWalkAverse, ok)).not.toThrow();
  expect(() => validateOperation(Q.plan, { ...ok, from: "Budapest::47.5,19.0" })).toThrow();
  expect(() => validateOperation(Q.plan, { ...ok, to: "52.52,13.40" })).toThrow();
  expect(() => validateOperation(Q.plan, { ...ok, date: "2020-01-01" })).toThrow();
  expect(() => validateOperation(Q.plan, { ...ok, time: "25:00:00" })).toThrow();
});

test("the deployed function serves its own site and rejects other origins", async () => {
  const { POST } = await import("../api/emma");
  const upstream = mock(async (_url: string) => Response.json({ data: { vehiclePositions: [] } }));
  const original = globalThis.fetch;
  globalThis.fetch = upstream as unknown as typeof fetch;
  try {
    const call = (from: string, path = "/api/emma") =>
      POST(
        new Request(`https://bmenetrend.vercel.app${path}`, {
          method: "POST",
          headers: { Origin: from, Host: "bmenetrend.vercel.app", "Content-Type": "application/json" },
          body: JSON.stringify({ query: EMMA_QUERIES.vehicles, variables }),
        }),
      );
    const own = await call("https://bmenetrend.vercel.app");
    expect(own.status).toBe(200);
    expect(own.headers.get("Access-Control-Allow-Origin")).toBe("https://bmenetrend.vercel.app");
    expect((await call("https://evil.example")).status).toBe(403);
    expect((await call("https://bmenetrend.vercel.app", "/graphql")).status).toBe(404);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(String(upstream.mock.calls[0]?.[0])).toBe(OFFICIAL_EMMA_URL);
  } finally {
    globalThis.fetch = original;
  }
});

test("a MÁV refusal is retried once, later, and never pauses other requests", async () => {
  let calls = 0;
  const upstream = mock(async () =>
    ++calls === 1 ? new Response("denied", { status: 403 }) : Response.json({ data: { vehiclePositions: [] } }),
  );
  const handler = createEmmaRelay({ origins: [origin], upstreamFetch: upstream, refusalRetry: 5, calmGap: 5 });
  expect((await handler(request())).status).toBe(200);
  expect(upstream).toHaveBeenCalledTimes(2);
  expect((await handler(request(EMMA_QUERIES.stops, { ...variables, south: 47.46 }))).status).toBe(200);
});

test("a queued adapter never lets a burst reach MÁV at once", async () => {
  let running = 0,
    peak = 0;
  const upstream = mock(async () => {
    peak = Math.max(peak, ++running);
    await new Promise((resolve) => setTimeout(resolve, 20));
    running--;
    return Response.json({ data: { stopsByBbox: [] } });
  });
  const handler = createEmmaRelay({ origins: [origin], upstreamFetch: upstream, upstreamConcurrency: 2, upstreamGap: 5 });
  const replies = await Promise.all(
    Array.from({ length: 8 }, (_, index) => handler(request(EMMA_QUERIES.stops, { ...variables, south: 47.4 + index / 100 }))),
  );
  expect(replies.every((reply) => reply.status === 200)).toBe(true);
  expect(upstream).toHaveBeenCalledTimes(8);
  expect(peak).toBeLessThanOrEqual(2);
});

test("only a real MÁV rate limit pauses every request", async () => {
  const upstream = mock(async () => new Response("slow down", { status: 429, headers: { "Retry-After": "5" } }));
  const handler = createEmmaRelay({ origins: [origin], upstreamFetch: upstream });
  expect((await handler(request())).status).toBe(502);
  const paused = await handler(request(EMMA_QUERIES.stops));
  expect(paused.status).toBe(429);
  expect(Number(paused.headers.get("Retry-After"))).toBeLessThanOrEqual(5);
});
