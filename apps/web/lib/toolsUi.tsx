
import type { CSSProperties, ReactNode } from 'react';
import { LanguagePicker } from '../components/UiLanguage';

export const card: CSSProperties = { background: '#0f1a2b', border: '1px solid #24334d', borderRadius: 10, padding: 16 };
export const btn: CSSProperties = { background: '#1c2a42', color: '#e6edf5', border: '1px solid #34496b', borderRadius: 6, padding: '7px 12px', fontSize: 13, cursor: 'pointer' };
export const primary: CSSProperties = { ...btn, background: '#e8590c', borderColor: '#e8590c', color: '#fff' };
export const input: CSSProperties = { background: '#111c2e', color: '#e6edf5', border: '1px solid #34496b', borderRadius: 6, padding: '6px 8px', fontSize: 13 };

/** Page frame shared by the travel tools: header with links, centred column. */
export function ToolPage({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', color: '#e6edf5', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', padding: '12px 18px', borderBottom: '1px solid #1c2a42' }}>
        <a href="/" style={{ color: '#e6edf5', fontWeight: 800, textDecoration: 'none', letterSpacing: 0.4 }}>MapMotion</a>
        <nav style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 13 }}>
          <a href="/editor" style={{ color: '#9fb0c8' }}>Editor</a>
          <a href="/tools/countries" style={{ color: '#9fb0c8' }}>Countries visited</a>
          <a href="/tools/timeline" style={{ color: '#9fb0c8' }}>Timeline</a>
          <a href="/tools/visa" style={{ color: '#9fb0c8' }}>Stay calculators</a>
        </nav>
        <LanguagePicker style={{ marginLeft: 'auto' }} />
      </header>
      <main style={{ maxWidth: 980, margin: '0 auto', padding: '22px 16px 60px', boxSizing: 'border-box' }}>
        <h1 style={{ fontSize: 26, margin: '0 0 6px' }}>{title}</h1>
        <p style={{ opacity: 0.7, margin: '0 0 18px', fontSize: 14, lineHeight: 1.5 }}>{intro}</p>
        {children}
      </main>
    </div>
  );
}

/** Save a canvas or a blob as a file. */
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
