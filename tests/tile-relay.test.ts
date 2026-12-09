import { afterEach, expect, test } from "bun:test";
import {
  OPENFREEMAP_PLANET,
  TILE_RELAY_PLANET,
  enableTileRelay,
  isTileRelayEnabled,
  resetTileRelay,
  rewriteTileUrl,
  shouldFallbackToTileRelay,
} from "../src/components/map/tile-relay";

afterEach(() => {
  resetTileRelay();
});

test("tile relay leaves direct OpenFreeMap requests untouched until enabled", () => {
  const tileJson = OPENFREEMAP_PLANET;
  const tile = `${OPENFREEMAP_PLANET}/20261122_124456_pt/13/4523/2865.pbf`;
  expect(isTileRelayEnabled()).toBe(false);
  expect(rewriteTileUrl(tileJson)).toBe(tileJson);
  expect(rewriteTileUrl(tile)).toBe(tile);

  enableTileRelay();
  expect(isTileRelayEnabled()).toBe(true);
  expect(rewriteTileUrl(tileJson)).toBe(TILE_RELAY_PLANET);
  expect(rewriteTileUrl(tile)).toBe(
    `${TILE_RELAY_PLANET}/20261122_124456_pt/13/4523/2865.pbf`,
  );
});

test("tile relay never rewrites sprites, fonts, local styles, or prefix-spoofed URLs", () => {
  enableTileRelay();
  for (const url of [
    "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.json",
    "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf",
    "https://tiles.openfreemap.org/planet-other",
    "https://example.test/https://tiles.openfreemap.org/planet",
    "/map/google-light.json",
  ]) {
    expect(rewriteTileUrl(url)).toBe(url);
  }
});

test("tile relay fallback activates only for unsettled online openmaptiles errors", () => {
  expect(shouldFallbackToTileRelay({ settled: false, sourceId: "openmaptiles", online: true })).toBe(true);
  expect(shouldFallbackToTileRelay({ settled: true, sourceId: "openmaptiles", online: true })).toBe(false);
  expect(shouldFallbackToTileRelay({ settled: false, sourceId: "openmaptiles", online: false })).toBe(false);
  expect(shouldFallbackToTileRelay({ settled: false, sourceId: "bm-stops", online: true })).toBe(false);
  expect(shouldFallbackToTileRelay({ settled: false, online: true })).toBe(false);

  enableTileRelay();
  expect(shouldFallbackToTileRelay({ settled: false, sourceId: "openmaptiles", online: true })).toBe(false);
});
