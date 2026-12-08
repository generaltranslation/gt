// Type-level tests, checked by `tsc --noEmit` (not run by vitest).
import { createRef } from 'react';
import { LocaleSelector } from '../../index.types';

const select = createRef<HTMLSelectElement>();

export const selectors = [
  <LocaleSelector locales={['en-US']} className='locale' disabled />,
  <LocaleSelector ref={select} />,

  // @ts-expect-error the selector sets the locale itself
  <LocaleSelector setLocale={42} />,
  // @ts-expect-error the selector handles changes itself
  <LocaleSelector onChange={() => undefined} />,
  // @ts-expect-error the selector controls its value
  <LocaleSelector value='en-US' />,
  // @ts-expect-error the selector holds one value
  <LocaleSelector multiple />,
  // @ts-expect-error the selector renders its own options
  <LocaleSelector dangerouslySetInnerHTML={{ __html: '' }} />,
];
