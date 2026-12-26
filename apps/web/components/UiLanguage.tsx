'use client';

import { useEffect, useState } from 'react';
import { currentUiLanguage, onUiLanguage, setUiLanguage, UI_LANGUAGES, type UiLanguage } from '../lib/i18n/languages';
import { PageTranslator } from '../lib/i18n/translator';

/** Mounted once in the root layout: keeps the page in the chosen language. */
export function UiTranslator() {
  useEffect(() => {
    const tr = new PageTranslator(document.body);
    void tr.setLanguage(currentUiLanguage());
    return onUiLanguage((code) => void tr.setLanguage(code));
  }, []);
  return null;
}

/** A compact language menu for a page header. */
export function LanguagePicker({ style }: { style?: React.CSSProperties }) {
  const [lang, setLang] = useState<UiLanguage>('en');
  useEffect(() => {
    setLang(currentUiLanguage());
    return onUiLanguage(setLang);
  }, []);
  return (
    <select
      data-testid="ui-language"
      aria-label="Language"
      translate="no"
      value={lang}
      onChange={(e) => setUiLanguage(e.target.value as UiLanguage)}
      style={{
        background: 'transparent',
        color: 'inherit',
        border: '1px solid #34496b',
        borderRadius: 6,
        padding: '4px 6px',
        fontSize: 12,
        cursor: 'pointer',
        // The closed menu shows the code; the open list shows each name.
        width: 74,
        textOverflow: 'ellipsis',
        ...style,
      }}
    >
      {UI_LANGUAGES.map((l) => (
        <option key={l.code} value={l.code} style={{ color: '#111' }}>
          {l.code.toUpperCase()} · {l.label}
        </option>
      ))}
    </select>
  );
}
