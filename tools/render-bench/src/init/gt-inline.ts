import { initializeGTSPA } from 'gt-react';
import { loadRemainingTranslations } from '@generated';
import gtConfig from '../../gt.config.json';

export function init(): Promise<void> {
  return initializeGTSPA({
    ...gtConfig,
    loadTranslations: loadRemainingTranslations,
  });
}
