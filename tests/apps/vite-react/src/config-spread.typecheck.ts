import { vite as gtCompiler } from '@generaltranslation/compiler';
import { initializeGTSPA } from 'gt-react/spa';
import { initializeGT as initializeGTForTests } from 'gt-react/testing';
import gtConfig from './gt-config-with-optional-files.json';

// @ts-expect-error A config names its default locale.
initializeGTSPA({});

// @ts-expect-error So does a test.
initializeGTForTests();
initializeGTForTests({ defaultLocale: 'en' });

initializeGTSPA({
  defaultLocale: 'en',
  locales: ['fr'],
  loadTranslations: async () => ({}),
});

initializeGTSPA({
  ...gtConfig,
  loadTranslations: async () => ({}),
});

gtCompiler({ defaultLocale: 'en', locales: ['fr'] });
gtCompiler({ ...gtConfig });
gtCompiler({ gtConfig });
