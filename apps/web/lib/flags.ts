/**
 * Country flags for the recap, drawn from bundled SVGs (flag-icons, MIT —
 * see public/flags/LICENSE.txt) rather than emoji, because flag emoji show
 * as two letters on Windows. Loaded on demand and awaited before an export
 * so no frame is drawn without its flags.
 */
const cache = new Map<string, HTMLImageElement | null>();
const pending = new Map<string, Promise<void>>();

export function flagIfLoaded(a2: string): HTMLImageElement | null {
  return cache.get(a2.toLowerCase()) ?? null;
}

export function ensureFlags(codes: readonly string[]): Promise<void> {
  return Promise.all(
    codes.map((raw) => {
      const a2 = raw.toLowerCase();
      if (!/^[a-z]{2}$/.test(a2) || cache.has(a2)) return Promise.resolve();
      let p = pending.get(a2);
      if (!p) {
        p = new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            cache.set(a2, img);
            resolve();
          };
          img.onerror = () => {
            cache.set(a2, null);
            resolve();
          };
          img.src = `/flags/${a2}.svg`;
        }).finally(() => pending.delete(a2));
        pending.set(a2, p);
      }
      return p;
    }),
  ).then(() => undefined);
}
