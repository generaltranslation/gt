import type { NextConfig } from 'next';
// oxlint-disable-next-line no-restricted-imports -- only loaded from next.config
import * as v from 'valibot';
import {
  installEvidence,
  invalidOption,
  type ReportHandler,
} from '../plugin/evidence/config';
import { appDirectory, nonEmptyPath } from '../plugin/evidence/scope';

export type TranslationEvidenceReport = Parameters<ReportHandler>[0];

const optionsSchema = v.object({
  manifestPath: nonEmptyPath,
  onReport: v.custom<ReportHandler>((value) => typeof value === 'function'),
});

/** Installs production Turbopack instrumentation and reports the current build after existing compiler hooks. */
export function withTranslationEvidence(
  config: NextConfig,
  options: v.InferInput<typeof optionsSchema>
): NextConfig {
  const result = v.safeParse(optionsSchema, options);
  if (!result.success)
    invalidOption('withTranslationEvidence', v.getDotPath(result.issues[0]));
  const { manifestPath, onReport } = result.output;
  return installEvidence(config, {
    app: appDirectory(manifestPath),
    manifestPath,
    onReport,
  });
}
