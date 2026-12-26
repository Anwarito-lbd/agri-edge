/**
 * What lies under the map, in one place. No API keys; tiles load straight from the browser.
 *
 * - satellite: the 2016 cloudless mosaic of Sentinel-2 pictures (10 m, all of Canada). EOX offers
 *   2016 under CC BY 4.0, which allows commercial use; its newer years do not, so do not swap them in.
 * - crops: what was seeded in each field, from the federal Annual Crop Inventory (30 m, Open
 *   Government Licence – Canada, which allows commercial use and asks for the credit below).
 * - street: OpenStreetMap. Its policy (https://operations.osmfoundation.org/policies/tiles/) allows
 *   light use with attribution and a Referer, which this site's Referrer-Policy sends. Real traffic
 *   should move to a paid or self-hosted provider.
 *
 * A new host goes here and in TILE_HOSTS in public/sw.js. next.config.ts reads this file.
 */

export type BasemapId = "satellite" | "crops" | "street";

const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

export const CROP_YEAR = 2024;

export const BASEMAPS: Record<BasemapId, { host: string; path: string; attribution: string; maxNativeZoom: number }> = {
  satellite: {
    host: "https://tiles.maps.eox.at",
    path: "/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg",
    attribution: `${link("https://cloudless.eox.at", "EOxCloudless")} by ${link("https://eox.at", "EOX")} (modified Copernicus Sentinel data 2016), ${link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")}`,
    maxNativeZoom: 14,
  },
  crops: {
    host: "https://agriculture.canada.ca",
    // The tile layer adds the bounding box; the rest of what it adds, this server ignores.
    path: `/imagery-images/rest/services/annual_crop_inventory/${CROP_YEAR}/ImageServer/exportImage?f=image&bboxSR=3857&imageSR=3857&size=256,256&interpolation=RSP_NearestNeighbor`,
    attribution: `Annual Crop Inventory ${CROP_YEAR}. Contains information licensed under the ${link("https://open.canada.ca/en/open-government-licence-canada", "Open Government Licence – Canada")}`,
    maxNativeZoom: 16,
  },
  street: {
    host: "https://tile.openstreetmap.org",
    path: "/{z}/{x}/{y}.png",
    attribution: `&copy; ${link("https://www.openstreetmap.org/copyright", "OpenStreetMap")} contributors`,
    maxNativeZoom: 19,
  },
};

export const TILE_ORIGINS = Object.values(BASEMAPS).map((b) => b.host);

/** Natural Resources Canada, for the field planner: place names, then ground heights (lib/land.ts). */
export const LAND_ORIGINS = ["https://geolocator.api.geo.ca", "https://geogratis.gc.ca"];

/** The crops a prairie farmer meets most, in the inventory's own colours (its legend service). */
export const CROP_COLOURS = {
  canola: "#D6FF70",
  wheat: "#92A55B",
  lentils: "#B85900",
  peas: "#8F6C3D",
  barley: "#DAE31D",
  grass: "#CCCC00",
} as const;

/** How many failed tiles, with none loaded, before the map says the basemap is down. */
export const TILE_FAILURE_THRESHOLD = 4;
