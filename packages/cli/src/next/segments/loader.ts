import { bindRoute, routeId } from './route.js';

type LoaderContext = {
  resourcePath: string;
  getOptions(): { config?: string; catalogs?: boolean };
  addDependency(file: string): void;
  addContextDependency(directory: string): void;
};

// oxlint-disable-next-line import/no-default-export -- Turbopack loads the default export as the loader function.
export default async function segmentLoader(
  this: LoaderContext,
  source: string
) {
  const { config, catalogs } = this.getOptions();
  if (!catalogs) return bindRoute(routeId(this.resourcePath), source);
  if (config) this.addDependency(config);
  const { extractCatalogs } = await import('./catalogs.js');
  const settings = config
    ? (await import('../../fs/config/loadConfig.js')).loadConfig(config)
    : {};
  const hashes = await extractCatalogs(
    settings,
    (file) => this.addDependency(file),
    (dir) => this.addContextDependency(dir)
  );
  const value = JSON.stringify(hashes);
  return this.resourcePath.endsWith('.mjs')
    ? `export const segmentCatalogs = ${value};`
    : `exports.segmentCatalogs = ${value};`;
}
