import { distanceMeters, type GeoPoint } from "~/lib/places";

/** The Worker's (and the client's) largest map query radius. */
export const MAX_QUERY_RADIUS = 5_000;
/** Grid step of query centres (BkkWorkerRepository.STEP), so nearby views produce identical URLs. */
const STEP = 0.01;

export type QueryArea = GeoPoint & { radius: number };

/**
 * Port of BkkWorkerRepository.queryArea's reuse rule for the web's radius queries: the current query
 * circle stays while it still contains the view, so pans and zooms inside it cause no new map requests
 * (the per-URL caches and running polls keep serving it). A new circle is centred on the 0.01° grid
 * and reaches a margin past the view, so the next small pans are covered as well.
 */
export function queryArea(current: QueryArea | null, view: QueryArea): QueryArea {
  if (current) {
    const moved = distanceMeters(current, view);
    if (moved + view.radius <= current.radius) return current;
    // Zoomed out past one request's reach: nothing covers the view, so move only for a real pan.
    if (view.radius >= MAX_QUERY_RADIUS && current.radius >= MAX_QUERY_RADIUS && moved < 1_500) return current;
  }
  const centre = {
    lat: Math.round(Math.round(view.lat / STEP) * STEP * 1e5) / 1e5,
    lon: Math.round(Math.round(view.lon / STEP) * STEP * 1e5) / 1e5,
  };
  const reach = distanceMeters(centre, view) + view.radius + Math.max(1_000, view.radius * 0.3);
  return { ...centre, radius: Math.min(MAX_QUERY_RADIUS, Math.ceil(reach / 500) * 500) };
}

/** The map screen's first view (INITIAL_CAMERA, before MapLibre reports its real size). */
export const INITIAL_VIEW = { lat: 47.473, lon: 18.825, radius: 4000, zoom: 13.2 };
