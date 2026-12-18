import { initializeGTSPA } from 'gt-react/spa';
import gtConfig from '../gt.config.json';
import loadTranslations from './loadTranslations';

await initializeGTSPA({
  ...gtConfig,
  loadTranslations,
});

await import('./main'); // render the app only after GT is ready
