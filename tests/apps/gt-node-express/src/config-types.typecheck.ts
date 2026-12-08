import { initializeGT, type GTConfig } from 'gt-node';

const config: GTConfig = { defaultLocale: 'en', projectId: 'test-project' };

// @ts-expect-error A config names its default locale.
initializeGT({});
initializeGT(config);
