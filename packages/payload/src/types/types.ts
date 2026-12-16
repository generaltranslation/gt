import type { ProjectHandle } from 'generaltranslation';

// A Payload document or part of one, as the Local API returns it.
export type Data = Record<string, unknown>;

// The GT project calls the plugin makes.
export type GtClient = Pick<
  ProjectHandle,
  | 'uploadSourceFiles'
  | 'translateFiles'
  | 'awaitJobs'
  | 'queryFilesContent'
  | 'uploadTranslations'
  | 'queryJobs'
  | 'translateMany'
>;

export type TranslateTarget =
  | { collection: string; id: string | number }
  | { global: string };

// Why a translated string was not written.
export type SkippedReason =
  // The row or block holding it no longer exists.
  | 'removed'
  // A link or format did not come back, or an unexpected tag did.
  | 'broken_markup'
  // The translation has no value for it.
  | 'missing'
  // The locale's edit to it could not be saved to GT, as its links differ
  // from the source's, so it was kept rather than replaced.
  | 'unsaved_edit';

export type SkippedString = {
  /** Stable field key for the skipped string. */
  key: string;
  /** Reason the translated string was not written. */
  reason: SkippedReason;
};

export type LocaleResult =
  | {
      status: 'applied';
      applied: string[];
      skipped: SkippedString[];
    }
  | { status: 'failed'; error: string };

export type TranslateResult = {
  /** Target-level error message when the document could not be read or uploaded. */
  error?: string;
  /** Billing or quota refusal from General Translation (HTTP 402), with the API message and optional code. */
  billingError?: { message: string; code?: string };
  /** Translation outcome keyed by Payload locale code. */
  locales: Record<string, LocaleResult>;
};
