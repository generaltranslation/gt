import { relative } from 'node:path';
import { instrumentImports } from './importLoader';

// Turbopack invokes the CommonJS loader directly.
module.exports = function (this: { resourcePath: string }, source: string) {
  return instrumentImports(source, relative(process.cwd(), this.resourcePath));
};
