import { ToolPage, card } from '../../lib/toolsUi';

export const metadata = { title: 'MapMotion travel tools' };

const TOOLS = [
  { href: '/tools/countries', title: 'Countries visited', text: 'Mark the countries you have been to and save a passport-style picture.' },
  { href: '/tools/timeline', title: 'Google Timeline analyzer', text: 'Days abroad and border crossings per year, a year-in-review picture, and a video of the year.' },
  { href: '/tools/visa', title: 'Stay calculators', text: 'Schengen and Turkey 90/180, and the CA-4 90 days, with calendar reminders.' },
];

export default function ToolsPage() {
  return (
    <ToolPage title="Travel tools" intro="Free tools that go with MapMotion. Everything runs in your browser.">
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        {TOOLS.map((t) => (
          <a key={t.href} href={t.href} style={{ ...card, color: '#e6edf5', textDecoration: 'none', display: 'block' }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>{t.title}</div>
            <div style={{ fontSize: 13, opacity: 0.7 }}>{t.text}</div>
          </a>
        ))}
      </div>
    </ToolPage>
  );
}
