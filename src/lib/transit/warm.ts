import { INITIAL_VIEW, queryArea } from "./query-area";
import { WORKER_URL } from "./worker-url";

/**
 * The first map view's stop and vehicle requests, started from the page entry while the app chunk
 * (MapLibre, screens) is still downloading. The map screen asks for exactly these URLs on mount, and
 * the client takes the running response instead of sending a second request. Kept dependency-free so
 * it stays in the small entry chunk.
 */
const warm = new Map<string, { at: number; response: Promise<Response> }>();
/** Older warm answers are left alone: live vehicles must not inherit an old response. */
const WARM_FOR = 6_000;
let started = false;

export function workerUrl(endpoint: string, params: Record<string, string>) {
  const query = new URLSearchParams(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)));
  return { query, url: `${WORKER_URL}/api/${endpoint}.json?${query}` };
}

/** The map area params, shared by the warm-up and the client so both build identical URLs. */
export const areaParams = (point: { lat: number; lon: number }, radius: number, references: string) => ({
  lat: String(point.lat),
  lon: String(point.lon),
  radius: String(Math.min(5000, radius)),
  includeReferences: references,
});
export const STOP_REFERENCES = "routes";
export const VEHICLE_REFERENCES = "routes,trips";

export function warmInitialMap() {
  if (typeof window === "undefined" || started || document.hidden || !navigator.onLine) return;
  started = true;
  const area = queryArea(null, INITIAL_VIEW);
  for (const [endpoint, references] of [
    ["stops-for-location", STOP_REFERENCES],
    ["vehicles-for-location", VEHICLE_REFERENCES],
  ] as const) {
    const { url } = workerUrl(endpoint, areaParams(area, area.radius, references));
    const response = fetch(url, { cache: "no-store", credentials: "omit" });
    response.catch(() => warm.delete(url));
    warm.set(url, { at: Date.now(), response });
  }
}

/** A warm response for [url] (each one is used once), or undefined. */
export function takeWarm(url: string): Promise<Response> | undefined {
  const entry = warm.get(url);
  if (!entry) return undefined;
  warm.delete(url);
  return Date.now() - entry.at < WARM_FOR ? entry.response : undefined;
}
