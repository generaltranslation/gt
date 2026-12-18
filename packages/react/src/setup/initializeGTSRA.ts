import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { addRuntimeCredentials } from '@generaltranslation/web';

/**
 * Initialize GT for server-rendered React runtimes.
 * @param config - Runtime configuration, locale options, and translation loader for server rendering.
 */
export function initializeGTSRA(config: ReactInitializeGTParams): void {
  internalInitializeGTSRA(addRuntimeCredentials(config, 'gt-react'));
}
