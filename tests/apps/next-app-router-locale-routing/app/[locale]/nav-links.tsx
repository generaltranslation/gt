import Link from 'next/link';

const localePrefixes = { en: '/en', fr: '/fr', zh: '/zh' };

export function NavLinks({ locale }: { locale: string }) {
  const prefix = localePrefixes[locale as keyof typeof localePrefixes];
  return (
    <nav className='panel'>
      <Link href={`${prefix}/server-only`}>Server-only page</Link>{' '}
      <Link href={`${prefix}/streamed`}>Streamed page</Link>{' '}
      {Object.entries(localePrefixes).map(([target, targetPrefix]) => (
        <Link key={target} href={`${targetPrefix}/streamed?from=${locale}`}>
          Streamed page ({target})
        </Link>
      ))}
    </nav>
  );
}
