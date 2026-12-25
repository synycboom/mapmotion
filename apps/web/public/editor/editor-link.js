// Builds a MapMotion editor link for a trip, so an agent on any site can hand
// a visitor a fly-through that opens ready to play and export.
//
// The editor keeps the whole project in its query string (apps/web/lib/urlState.ts),
// so a link needs no server and no account. This module writes the same format
// for the fields an agent can choose: stops, travel modes, frame and map style.
// It has no imports and touches no page, so the page's own actions and the
// action bridge (which runs in a hidden frame with no page) both use it.

/** One-letter codes per travel mode, as in packages/engine/src/travel.ts. */
export const MODE_CODES = Object.freeze({
  direct: "x",
  air: "f",
  car: "d",
  moto: "m",
  bus: "u",
  train: "r",
  sea: "s",
  bike: "b",
  walk: "w",
});

export const LINK_STYLES = Object.freeze([
  "liberty", "bright", "positron", "paper",
  "midnight", "atlas", "seachart", "blueprint", "neon", "comic", "pastel", "toy", "ink",
  "minimal",
]);
export const LINK_FORMATS = Object.freeze(["16x9", "9x16", "1x1"]);
export const MAX_LINK_STOPS = 12;

/**
 * Build the link, or explain why it can't be built.
 *
 * :param args: {stops: [{name, lng, lat}], legModes?, format?, styleId?}
 * :param origin: The editor's origin, such as https://mapmotion-web.vercel.app
 * :return: {ok: true, url, stops, legModes} or {ok: false, reason, field}.
 */
export function buildEditorLink(args, origin) {
  const stops = Array.isArray(args?.stops) ? args.stops : null;
  if (!stops || stops.length < 2) {
    return { ok: false, reason: "A trip needs at least 2 stops.", field: "stops" };
  }
  if (stops.length > MAX_LINK_STOPS) {
    return { ok: false, reason: `A link can hold at most ${MAX_LINK_STOPS} stops.`, field: "stops" };
  }
  const parts = [];
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i] ?? {};
    // The query uses "~" between stops and "," between fields, so those two
    // characters can't appear in a name. The editor drops them the same way.
    const name = String(s.name ?? "").replace(/[~,]/g, " ").replace(/\s+/g, " ").trim();
    if (!name) {
      return { ok: false, reason: `Stop ${i + 1} has no name.`, field: `stops[${i}].name` };
    }
    if (typeof s.lng !== "number" || !Number.isFinite(s.lng) || s.lng < -180 || s.lng > 180) {
      return { ok: false, reason: `Stop ${i + 1} needs a longitude between -180 and 180.`, field: `stops[${i}].lng` };
    }
    if (typeof s.lat !== "number" || !Number.isFinite(s.lat) || s.lat < -85 || s.lat > 85) {
      return { ok: false, reason: `Stop ${i + 1} needs a latitude between -85 and 85.`, field: `stops[${i}].lat` };
    }
    parts.push([name, s.lng.toFixed(4), s.lat.toFixed(4)].join(","));
  }
  const legs = stops.length - 1;
  const modesIn = Array.isArray(args?.legModes) ? args.legModes : [];
  if (modesIn.length > legs) {
    return { ok: false, reason: `There are ${legs} legs but ${modesIn.length} travel modes.`, field: "legModes" };
  }
  const legModes = [];
  for (let i = 0; i < legs; i++) {
    const mode = modesIn[i] ?? "air";
    if (!Object.hasOwn(MODE_CODES, mode)) {
      return { ok: false, reason: `Leg ${i + 1} has an unknown travel mode "${mode}".`, field: `legModes[${i}]` };
    }
    legModes.push(mode);
  }
  const format = args?.format ?? "16x9";
  if (!LINK_FORMATS.includes(format)) {
    return { ok: false, reason: `Unknown format "${format}".`, field: "format" };
  }
  const styleId = args?.styleId ?? "liberty";
  if (!LINK_STYLES.includes(styleId)) {
    return { ok: false, reason: `Unknown map style "${styleId}".`, field: "styleId" };
  }
  const params = new URLSearchParams();
  params.set("s", parts.join("~"));
  if (legModes.some((m) => m !== "air")) {
    params.set("l", legModes.map((m) => MODE_CODES[m]).join(""));
  }
  params.set("f", format);
  params.set("style", styleId);
  const url = new URL("/editor", origin);
  url.search = params.toString();
  return {
    ok: true,
    url: url.href,
    stops: stops.map((s) => String(s.name).trim()),
    legModes,
    note: "Opening the link shows the trip in the MapMotion editor, ready to preview and export. Titles are not part of the link.",
  };
}
