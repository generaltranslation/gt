import { projectPath } from '../evidence/scope';
import { injectSegment } from './automatic';
type Context = {
  resourcePath: string;
  getOptions(): { app: string; pageExtensions?: string[] };
};
module.exports = function (this: Context, source: string) {
  const { app, pageExtensions } = this.getOptions();
  return injectSegment(
    source,
    projectPath(app, this.resourcePath),
    pageExtensions
  );
};
