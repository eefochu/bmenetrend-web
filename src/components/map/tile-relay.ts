import { WORKER_URL } from "~/lib/transit/worker-url";

export const OPENFREEMAP_PLANET = "https://tiles.openfreemap.org/planet";
export const TILE_RELAY_PLANET = `${WORKER_URL}/map/planet`;

let relayEnabled = false;

export function isTileRelayEnabled(): boolean {
  return relayEnabled;
}

export function enableTileRelay(): void {
  relayEnabled = true;
}

export function resetTileRelay(): void {
  relayEnabled = false;
}

/**
 * Rewrites OpenFreeMap planet TileJSON and vector-tile requests to the Worker relay once a direct
 * load has failed (e.g., blocked by EasyPrivacy's `||tiles.openfreemap.org/planet` rule).
 */
export function rewriteTileUrl(url: string): string {
  if (!relayEnabled) return url;
  if (url === OPENFREEMAP_PLANET || url.startsWith(`${OPENFREEMAP_PLANET}/`)) {
    return `${TILE_RELAY_PLANET}${url.slice(OPENFREEMAP_PLANET.length)}`;
  }
  return url;
}

export function shouldFallbackToTileRelay({
  settled,
  sourceId,
  online = true,
}: {
  settled: boolean;
  sourceId?: string;
  online?: boolean;
}): boolean {
  return !settled && !relayEnabled && online && sourceId === "openmaptiles";
}
