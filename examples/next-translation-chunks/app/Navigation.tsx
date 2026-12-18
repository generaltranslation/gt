'use client';

import Link from 'next/link';
import { msg, useGT, useLocale, useMessages } from 'gt-next';

// A deferred message can be read on any route, so its translation stays in HOISTED.
const title = msg`Field notes`;

export function Navigation() {
  const t = useGT();
  const m = useMessages();
  const nextLocale = useLocale() === 'en' ? 'fr' : 'en';

  function switchLanguage() {
    document.cookie = `generaltranslation.locale=${nextLocale}; path=/; SameSite=Lax`;
    // Start a new document with its own language and lazy translation index.
    window.location.reload();
  }

  return (
    <header>
      <Link href='/' prefetch={false}>
        {m(title)}
      </Link>
      <Link href='/settings' prefetch={false}>{t`Settings`}</Link>
      <button onClick={switchLanguage} lang={nextLocale}>
        {nextLocale === 'fr' ? 'Français' : 'English'}
      </button>
    </header>
  );
}
