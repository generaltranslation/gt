import { GTProvider } from '../../index.types';

export const providers = [
  <GTProvider fallback='Loading' />,
  <GTProvider locale='fr' translations={{}} />,
  // @ts-expect-error only the internal provider can force source rendering
  <GTProvider locale='fr' translations={{}} sourceOnly />,
  // @ts-expect-error omit translations to let the provider load the locale
  <GTProvider locale='fr' translations={null} />,
];
