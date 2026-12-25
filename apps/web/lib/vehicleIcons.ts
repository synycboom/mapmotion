import type { Map as MLMap } from 'maplibre-gl';

/**
 * Vehicle sprites, generated at runtime.
 *
 * Rather than shipping a sprite sheet, each icon is an inline SVG rasterised
 * into a MapLibre image on demand. That keeps them independent of whichever
 * basemap style is loaded (a style swap wipes the sprite, and OpenFreeMap's
 * sprite has no vehicles anyway) and lets us tint per leg without an SDF —
 * we just re-render the SVG in the requested colour and cache by
 * icon+colour.
 *
 * Every icon is drawn pointing NORTH, because MapLibre's `icon-rotate`
 * measures degrees clockwise from north — the same convention the engine's
 * `bearingBetween` returns.
 */

const SIZE = 64; // rasterised at 2x for crisp display at ~32px

type IconBuilder = (color: string) => string;

const stroke = (d: string, color: string, width = 6) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

const PIN_ICONS: Record<string, IconBuilder> = {
  // Drawn with the point at the BOTTOM of the viewbox so the sprite can be
  // bottom-anchored on its coordinate, the way a real map pin sits.
  pinshape: (c) => `
    <path d="M32 62 C32 62 54 36 54 24 A22 22 0 1 0 10 24 C10 36 32 62 32 62 Z"
      fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="32" cy="24" r="8" fill="rgba(255,255,255,0.9)"/>`,
  markershape: (c) => `
    <path d="M32 62 L20 34 A14 14 0 1 1 44 34 Z"
      fill="${c}" stroke="rgba(0,0,0,0.4)" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="32" cy="24" r="10" fill="${c}" stroke="rgba(0,0,0,0.4)" stroke-width="2"/>
    <circle cx="32" cy="24" r="4.5" fill="rgba(255,255,255,0.95)"/>`,
};

const ICONS: Record<string, IconBuilder> = {
  ...PIN_ICONS,
  plane: (c) => `
    <path d="M32 4 L38 26 L60 36 L60 42 L38 37 L37 52 L44 57 L44 60 L32 57 L20 60 L20 57 L27 52 L26 37 L4 42 L4 36 L26 26 Z"
      fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5" stroke-linejoin="round"/>`,
  car: (c) => `
    <rect x="18" y="8" width="28" height="48" rx="9"
      fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <path d="M23 20 L41 20 L38 13 L26 13 Z" fill="rgba(255,255,255,0.75)"/>
    <path d="M23 44 L41 44 L39 51 L25 51 Z" fill="rgba(255,255,255,0.45)"/>`,
  moto: (c) => `
    <circle cx="32" cy="16" r="8" fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <circle cx="32" cy="48" r="8" fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    ${stroke('M32 24 L32 40', c, 7)}`,
  train: (c) => `
    <rect x="19" y="6" width="26" height="52" rx="7"
      fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <rect x="24" y="12" width="16" height="12" rx="3" fill="rgba(255,255,255,0.8)"/>
    <circle cx="26" cy="50" r="3" fill="rgba(255,255,255,0.6)"/>
    <circle cx="38" cy="50" r="3" fill="rgba(255,255,255,0.6)"/>`,
  ship: (c) => `
    <path d="M32 4 L44 30 L44 48 Q32 60 20 48 L20 30 Z"
      fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5" stroke-linejoin="round"/>
    <rect x="28" y="20" width="8" height="14" rx="2" fill="rgba(255,255,255,0.75)"/>`,
  bike: (c) => `
    <circle cx="18" cy="44" r="11" fill="none" stroke="${c}" stroke-width="5"/>
    <circle cx="46" cy="44" r="11" fill="none" stroke="${c}" stroke-width="5"/>
    ${stroke('M18 44 L30 26 L46 44 M30 26 L38 26', c, 5)}`,
  walk: (c) => `
    <circle cx="32" cy="12" r="7" fill="${c}"/>
    ${stroke('M32 20 L32 38 M32 38 L24 56 M32 38 L41 56 M32 26 L21 32 M32 26 L43 32', c, 6)}`,
  bus: (c) => `
    <rect x="17" y="4" width="30" height="56" rx="6" fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <rect x="21" y="9" width="22" height="8" rx="2" fill="rgba(255,255,255,0.8)"/>
    <rect x="21" y="22" width="22" height="30" rx="2" fill="rgba(255,255,255,0.25)"/>
    <rect x="21" y="54" width="22" height="3" rx="1" fill="rgba(255,255,255,0.5)"/>`,
  van: (c) => `
    <rect x="18" y="6" width="28" height="52" rx="8" fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <path d="M22 18 L42 18 L40 11 L24 11 Z" fill="rgba(255,255,255,0.8)"/>
    <rect x="22" y="26" width="20" height="26" rx="3" fill="rgba(255,255,255,0.9)"/>
    <rect x="22" y="36" width="20" height="3" fill="${c}"/>`,
  lorry: (c) => `
    <rect x="19" y="4" width="26" height="15" rx="4" fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <rect x="23" y="7" width="18" height="6" rx="1.5" fill="rgba(255,255,255,0.8)"/>
    <rect x="16" y="21" width="32" height="39" rx="2" fill="#f1f3f5" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <rect x="16" y="21" width="32" height="6" fill="${c}"/>`,
  jet: (c) => `
    <path d="M32 3 C35 3 36 8 36 14 L36 28 L56 40 L56 44 L36 38 L35 50 L42 56 L42 59 L32 57 L22 59 L22 56 L29 50 L28 38 L8 44 L8 40 L28 28 L28 14 C28 8 29 3 32 3 Z"
      fill="#f8f9fa" stroke="rgba(0,0,0,0.4)" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M36 28 L56 40 L56 44 L36 38 Z M28 28 L8 40 L8 44 L28 38 Z" fill="${c}"/>
    <path d="M29.5 9 L34.5 9 L33.5 14 L30.5 14 Z" fill="#343a40"/>`,
  heli: (c) => `
    ${stroke('M8 14 L56 50 M56 14 L8 50', 'rgba(40,40,40,0.75)', 3)}
    <ellipse cx="32" cy="30" rx="10" ry="14" fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <rect x="30" y="42" width="4" height="18" rx="2" fill="${c}"/>
    <ellipse cx="32" cy="24" rx="6" ry="5" fill="rgba(255,255,255,0.75)"/>
    <circle cx="32" cy="32" r="2.5" fill="#333"/>`,
  balloon: (c) => `
    <path d="M32 4 C46 4 54 14 54 26 C54 38 42 44 38 48 L26 48 C22 44 10 38 10 26 C10 14 18 4 32 4 Z"
      fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <path d="M32 4 C26 12 25 34 28 48 M32 4 C38 12 39 34 36 48" fill="none" stroke="rgba(255,255,255,0.6)" stroke-width="2"/>
    ${stroke('M27 48 L28 54 M37 48 L36 54', 'rgba(60,40,20,0.8)', 1.5)}
    <rect x="26" y="54" width="12" height="8" rx="1.5" fill="#8d5a2b" stroke="rgba(0,0,0,0.4)" stroke-width="1"/>`,
  steam: (c) => `
    <rect x="20" y="16" width="24" height="44" rx="5" fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <circle cx="32" cy="12" r="8" fill="#343a40" stroke="rgba(0,0,0,0.4)" stroke-width="1.5"/>
    <circle cx="32" cy="12" r="3.5" fill="#868e96"/>
    <rect x="23" y="44" width="18" height="13" rx="2" fill="rgba(0,0,0,0.35)"/>
    <rect x="23" y="22" width="18" height="3" fill="rgba(255,255,255,0.5)"/>`,
  sail: (c) => `
    <path d="M32 4 L44 34 L44 48 Q32 60 20 48 L20 34 Z" fill="#8d5a2b" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <path d="M31 10 L31 46 L14 40 Z" fill="${c}" stroke="rgba(0,0,0,0.3)" stroke-width="1"/>
    <path d="M33 14 L33 44 L48 38 Z" fill="#f8f9fa" stroke="rgba(0,0,0,0.3)" stroke-width="1"/>`,
  sleigh: (c) => `
    ${stroke('M18 6 L18 50 Q18 60 26 58 M46 6 L46 50 Q46 60 38 58', '#c0a062', 3)}
    <rect x="21" y="24" width="22" height="28" rx="5" fill="${c}" stroke="rgba(0,0,0,0.35)" stroke-width="1.5"/>
    <rect x="24" y="40" width="16" height="9" rx="2" fill="#a0522d"/>
    <circle cx="27" cy="10" r="4" fill="#8d5a2b"/><circle cx="37" cy="10" r="4" fill="#8d5a2b"/>
    ${stroke('M27 14 L27 24 M37 14 L37 24', '#8d5a2b', 2)}`,
  dot: (c) => `
    <circle cx="32" cy="32" r="13" fill="#ffffff" stroke="${c}" stroke-width="7"/>`,
};

export const VEHICLE_ICON_IDS = Object.keys(ICONS);

/** Stable image id for an icon+colour pair. */
export function vehicleImageId(icon: string, color: string, mirror = false): string {
  // Emoji are not safe in an id everywhere; their code points are.
  const key = icon.startsWith('emoji:')
    ? `emoji-${[...icon.slice(6)].map((c) => c.codePointAt(0)!.toString(16)).join('-')}`
    : icon;
  return `mm-veh-${key}-${color.replace(/[^a-z0-9]/gi, '')}${mirror ? '-m' : ''}`;
}

function svgFor(icon: string, color: string): string {
  const build = ICONS[icon] ?? ICONS.dot!;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 64 64">${build(color)}</svg>`;
}

/** Photos used as vehicles, by key. Data URLs are too big for the icon id. */
const PHOTOS = new Map<string, string>();
export function setVehiclePhoto(key: string, url: string): void {
  PHOTOS.set(key, url);
}

/**
 * Draw an emoji or a photo vehicle straight onto a canvas. Emoji vehicles
 * mostly point left, so the mirrored copy is the one used when the vehicle
 * travels to the right of the screen.
 */
async function rasteriseSpecial(icon: string, color: string, mirror: boolean): Promise<ImageData | null> {
  const size = icon.startsWith('photo:') ? 96 : SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  if (icon.startsWith('emoji:')) {
    if (mirror) {
      g.translate(size, 0);
      g.scale(-1, 1);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${Math.round(size * 0.78)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    g.fillText(icon.slice(6), size / 2, size / 2 + size * 0.04);
  } else {
    const url = PHOTOS.get(icon.slice(6));
    if (!url) return null;
    const res = await fetch(url);
    const bitmap = await createImageBitmap(await res.blob());
    const side = Math.min(bitmap.width, bitmap.height);
    g.save();
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
    g.clip();
    g.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
    g.restore();
    g.lineWidth = 5;
    g.strokeStyle = color;
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
    g.stroke();
    bitmap.close();
  }
  return g.getImageData(0, 0, size, size);
}

/**
 * Register one icon. Resolves once the image is available on the map, so
 * callers can await it and know a render will not miss the sprite — which
 * matters for export, where a late-arriving image would produce a frame
 * without the vehicle.
 */
async function registerIcon(
  map: MLMap,
  icon: string,
  color: string,
  mirror = false,
): Promise<void> {
  const id = vehicleImageId(icon, color, mirror);
  if (map.hasImage(id)) return;
  if (icon.startsWith('emoji:') || icon.startsWith('photo:')) {
    const data = await rasteriseSpecial(icon, color, mirror);
    if (data && !map.hasImage(id)) map.addImage(id, data, { pixelRatio: 2 });
    return;
  }

  const svg = svgFor(icon, color);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  const img = new Image(SIZE, SIZE);
  img.decoding = 'sync';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`icon ${icon} failed to rasterise`));
    img.src = url;
  });

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context for vehicle icon');
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  const data = ctx.getImageData(0, 0, SIZE, SIZE);

  // A style swap can land between the await above and here.
  if (map.hasImage(id)) return;
  map.addImage(id, data, { pixelRatio: 2 });
}

/**
 * Ensure every icon+colour a project needs is on the map.
 * Failures are swallowed per icon: a missing sprite should cost you a
 * vehicle, not the whole render.
 */
export async function ensureVehicleIcons(
  map: MLMap,
  pairs: ReadonlyArray<{ icon: string; color: string }>,
): Promise<void> {
  const seen = new Set<string>();
  await Promise.all(
    pairs.map(async ({ icon, color }) => {
      const key = `${icon}|${color}`;
      if (seen.has(key)) return;
      seen.add(key);
      try {
        await registerIcon(map, icon, color);
        if (icon.startsWith('emoji:')) await registerIcon(map, icon, color, true);
      } catch {
        /* keep going — the layer falls back to no icon */
      }
    }),
  );
}

/**
 * Load user-supplied marker images (photos) into the map's sprite atlas.
 *
 * `icon-image` resolves against images registered on the map, so a layer that
 * references an id nothing ever added renders NOTHING — silently, with only a
 * console warning. That is how the 'image' pin style shipped without ever
 * having drawn a pixel: the id was generated, the feature property was set,
 * the layer filter matched, and no image was ever registered.
 */
export async function ensureMarkerImages(
  map: MLMap,
  markers: Array<{ id: string; url: string }>,
  prefix = 'mm-pinimg-',
): Promise<void> {
  // Sweep images from a previous project. Photos are large, ids are content
  // -addressed, and nothing else will ever remove them.
  const wanted = new Set(markers.map((m) => m.id));
  try {
    for (const id of map.listImages()) {
      if (id.startsWith(prefix) && !wanted.has(id)) map.removeImage(id);
    }
  } catch {
    /* listImages is unavailable until the style loads */
  }

  await Promise.all(
    markers.map(async ({ id, url }) => {
      if (!url || map.hasImage(id)) return;
      try {
        const data = await rasterise(url);
        if (data && !map.hasImage(id)) map.addImage(id, data, { pixelRatio: 2 });
      } catch {
        // A broken data URL costs that one marker its picture, nothing more.
      }
    }),
  );
}

/** Decode a data/blob URL into ImageData the sprite atlas can take. */
async function rasterise(url: string): Promise<ImageData | null> {
  const res = await fetch(url);
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  return g.getImageData(0, 0, canvas.width, canvas.height);
}
