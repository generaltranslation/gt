// What `generaltranslation/runtime` loads to translate at run time: one
// operation and a client without retry. A CommonJS build ships whatever its
// entry reaches, so this entry reaches little.
export {
  createDirectApiClient,
  type DirectApiClientConfig,
} from './client/createDirectApiClient';
export { translateContent } from './generated/sdk/translateContent.gen';
export { API_VERSION } from './transport/apiVersion';
export {
  createBatches,
  jsonByteLength,
  MAX_REQUEST_BODY_BYTES,
} from './transport/batch';
export { DEFAULT_TIMEOUT_MS } from './transport/transport';
