/** Interface languages. English is the source; the others come from table.ts. */
export const UI_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'uk', label: 'Українська' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'pt', label: 'Português' },
  { code: 'id', label: 'Bahasa Indonesia' },
] as const;

export type UiLanguage = (typeof UI_LANGUAGES)[number]['code'];

const KEY = 'mm-ui-lang';
const EVENT = 'mm-ui-lang';

export function isUiLanguage(v: unknown): v is UiLanguage {
  return UI_LANGUAGES.some((l) => l.code === v);
}

/** The chosen language: saved choice, else the browser's, else English. */
export function currentUiLanguage(): UiLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = localStorage.getItem(KEY);
    if (isUiLanguage(saved)) return saved;
  } catch {
    /* storage blocked */
  }
  for (const l of navigator.languages ?? [navigator.language]) {
    const base = l?.slice(0, 2).toLowerCase();
    if (isUiLanguage(base)) return base;
  }
  return 'en';
}

export function setUiLanguage(code: UiLanguage): void {
  try {
    localStorage.setItem(KEY, code);
  } catch {
    /* storage blocked: the choice lasts for this page */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: code }));
}

export function onUiLanguage(fn: (code: UiLanguage) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent).detail as UiLanguage);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
