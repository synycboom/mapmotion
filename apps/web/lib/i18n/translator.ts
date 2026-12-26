/**
 * Page translation without touching the components.
 *
 * Every piece of interface text is English in the code. When another
 * language is picked, this walks the page's text and a few attributes
 * (title, placeholder, aria-label, alt) and swaps each exact English phrase
 * for its translation from table.ts, then keeps watching: when React writes
 * new text into a node, the new English is remembered and translated in
 * turn. Switching back to English puts every original back.
 *
 * Anything under [translate="no"] or [data-no-translate] is left alone, so
 * the names of places and the Director's conversation are never changed.
 */
import type { UiLanguage } from './languages';

const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'] as const;
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'CODE', 'PRE']);

type Dict = Map<string, string>;
let tables: Promise<Record<string, Dict>> | null = null;

async function dictFor(lang: UiLanguage): Promise<Dict | null> {
  if (lang === 'en') return null;
  tables ??= import('./table').then((m) => m.buildTables());
  return (await tables)[lang] ?? null;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

export class PageTranslator {
  private dict: Dict | null = null;
  private original = new WeakMap<Node, string>();
  private written = new WeakMap<Node, string>();
  private attrOriginal = new WeakMap<Element, Record<string, string>>();
  private tracked = new Set<Node>();
  private observer: MutationObserver | null = null;
  private pending = new Set<Node>();
  private raf = 0;

  constructor(private root: HTMLElement = document.body) {}

  async setLanguage(lang: UiLanguage): Promise<void> {
    const dict = await dictFor(lang);
    // Back to the English first, so a switch between two other languages
    // translates from the source rather than from the last translation.
    this.restore();
    this.dict = dict;
    document.documentElement.lang = lang;
    if (!dict) {
      this.observer?.disconnect();
      this.observer = null;
      return;
    }
    this.translateTree(this.root);
    if (!this.observer) {
      this.observer = new MutationObserver((list) => {
        for (const m of list) {
          if (m.type === 'childList') m.addedNodes.forEach((n) => this.pending.add(n));
          else this.pending.add(m.target);
        }
        if (!this.raf) {
          // Translate in the same frame, before paint, so English never flashes.
          this.raf = 1;
          queueMicrotask(() => {
            this.raf = 0;
            const nodes = [...this.pending];
            this.pending.clear();
            for (const n of nodes) this.translateTree(n);
          });
        }
      });
      this.observer.observe(this.root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [...ATTRS],
      });
    }
  }

  private skipped(el: Element | null): boolean {
    for (let e = el; e; e = e.parentElement) {
      if (SKIP.has(e.tagName)) return true;
      if (e.getAttribute('translate') === 'no' || e.hasAttribute('data-no-translate') || (e as HTMLElement).isContentEditable) return true;
    }
    return false;
  }

  private translateTree(node: Node): void {
    if (!this.dict) return;
    if (node.nodeType === Node.TEXT_NODE) {
      this.translateText(node as Text);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (this.skipped(el)) return;
    this.translateAttrs(el);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) => {
        if (n.nodeType === Node.ELEMENT_NODE) {
          const e = n as Element;
          if (SKIP.has(e.tagName) || e.getAttribute('translate') === 'no' || e.hasAttribute('data-no-translate')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) this.translateText(n as Text);
    el.querySelectorAll('[title],[placeholder],[aria-label],[alt]').forEach((e) => {
      if (!this.skipped(e)) this.translateAttrs(e);
    });
  }

  private translateText(t: Text): void {
    if (!this.dict || this.skipped(t.parentElement)) return;
    const now = t.nodeValue ?? '';
    // Our own write coming back through the observer.
    if (this.written.get(t) === now) return;
    // New English from the page (or a first visit).
    this.original.set(t, now);
    const key = norm(now);
    if (!key) return;
    const tr = this.dict.get(key);
    if (tr === undefined) return;
    const lead = /^\s*/.exec(now)![0];
    const trail = /\s*$/.exec(now)![0];
    const out = lead + tr + trail;
    this.written.set(t, out);
    this.tracked.add(t);
    t.nodeValue = out;
  }

  private translateAttrs(el: Element): void {
    if (!this.dict) return;
    for (const a of ATTRS) {
      const now = el.getAttribute(a);
      if (now === null) continue;
      const orig = this.attrOriginal.get(el) ?? {};
      if (orig[`w:${a}`] === now) continue;
      const tr = this.dict.get(norm(now));
      orig[a] = now;
      if (tr === undefined) {
        this.attrOriginal.set(el, orig);
        continue;
      }
      orig[`w:${a}`] = tr;
      this.attrOriginal.set(el, orig);
      this.tracked.add(el);
      el.setAttribute(a, tr);
    }
  }

  /** Put every original back (switching to English). */
  private restore(): void {
    for (const n of this.tracked) {
      if (!n.isConnected) continue;
      if (n.nodeType === Node.TEXT_NODE) {
        const o = this.original.get(n);
        if (o !== undefined && this.written.get(n) === n.nodeValue) n.nodeValue = o;
        this.written.delete(n);
      } else {
        const el = n as Element;
        const orig = this.attrOriginal.get(el);
        if (!orig) continue;
        for (const a of ATTRS) if (orig[a] !== undefined && el.getAttribute(a) === orig[`w:${a}`]) el.setAttribute(a, orig[a]!);
        this.attrOriginal.delete(el);
      }
    }
    this.tracked.clear();
  }
}
