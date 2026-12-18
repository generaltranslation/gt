// Translating documents in three steps that each fit in one short request:
// start (read, upload, enqueue), check (job statuses) and finish (download
// and save into Payload). translateDocument and translateSite run all three.
import { formatDiagnosticErrorDetails } from 'generaltranslation/diagnostics';
import { ApiError } from '@generaltranslation/api';
import type { Payload } from 'payload';
import type { FileReference } from 'generaltranslation';
import {
  collectUnits,
  fileKey,
  readFile,
  sourceFile,
  targetFile,
  type Unit,
} from '../content/file';
import { walkFields } from '../content/fields';
import { readPlainText } from '../content/html';
import { decodeElement, encodeElement, hasInlineText } from '../content/inline';
import { createGtPayloadDiagnostic } from '../utils/diagnostics';
import { fitToLimits, type OverLimit } from './limits';
import { targetKey } from './targets';
import {
  canUpdate,
  fieldContext,
  fileNameOf,
  listSiteTargets,
  readDocument,
  resolveTarget,
  sourceLocaleOf,
  writeDocument,
  type Access,
  type ResolvedTarget,
} from './documents';
import {
  type Data,
  type GtClient,
  type LocaleResult,
  type SkippedString,
  type TranslateResult,
  type TranslateTarget,
} from '../types/types';

export type TranslateDocumentInput = {
  /** Initialized Payload instance. */
  payload: Payload;
  /** Client used for uploads, jobs, downloads, and shorter retries. */
  gt: GtClient;
  /** Collection document or global identity. */
  target: TranslateTarget;
  /** Payload locale codes to process. Duplicates and the source locale are removed. */
  locales: string[];
  /**
   * Save known Payload locale edits before translating and keep edits that cannot be sent.
   * @defaultValue false
   */
  saveLocalEdits?: boolean;
} & Access;

export type TranslateSiteInput = Omit<TranslateDocumentInput, 'target'>;

export type TargetsInput = TranslateSiteInput & { targets: TranslateTarget[] };

export type DocumentResult<T> = {
  /** Collection document or global identity. */
  target: TranslateTarget;
  /** Operation result for this target. */
  result: T;
};

export type SiteResult = {
  /** Site-level error message when the batch could not run. */
  error?: string;
  /** Per-document translation results for targets with translated locales or errors. */
  documents: DocumentResult<TranslateResult>[];
};

export type SaveTranslationsResult = {
  /** Target-level error message when General Translation could not be reached or the document could not be read. */
  error?: string;
  /** Save outcome keyed by Payload locale code. */
  locales: Record<
    string,
    // unsaved counts text that could not be sent, as its links differ from
    // the source's.
    | { status: 'saved'; unsaved?: number }
    // The locale has no text in Payload for this document.
    | { status: 'no_translations'; unsaved?: number }
    | { status: 'failed'; error: string }
  >;
};

// One locale of one document. Without a job id, GT already had the
// translation and queued nothing, so it is ready to download.
export type TranslationJob = {
  jobId?: string;
  target: TranslateTarget;
  fileId: string;
  versionId: string;
  branchId: string;
  locale: string;
  // The document has no text left to translate, so the locale only has text
  // removed from the source cleared and nothing is downloaded.
  clearOnly?: true;
};

export type JobStatus = { jobId: string; status: string; error?: string };

export type StartResult = {
  jobs: TranslationJob[];
  // Documents already finished at the start: not found, nothing to
  // translate (no locales), or refused by GT.
  documents: DocumentResult<TranslateResult>[];
};

// A document read and serialized, ready to send.
type Prepared = ResolvedTarget & {
  units: Unit[];
  source: Data;
  fileName: string;
};

type Batch = {
  payload: Payload;
  gt: GtClient;
  sourceLocale: string;
  locales: string[];
  access: Access;
  // Set with saveLocalEdits: locale edits that could not be saved to GT are
  // kept instead of replaced.
  keepEdits: boolean;
};

const FILE_FORMAT = 'HTML' as const;
// Saves into Payload run a few documents at a time.
const WRITE_CONCURRENCY = 4;
const JOB_TIMEOUT_SECONDS = 60 * 60;

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

// GT answers 402 only when billing stops the work.
const billingErrorOf = (error: unknown): TranslateResult['billingError'] =>
  error instanceof ApiError && error.status === 402
    ? { message: error.message, code: error.code }
    : undefined;

async function inPool<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>
) {
  const queue = items.values();
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (const item of queue) await run(item);
    })
  );
}

function batchFor(
  payload: Payload,
  gt: GtClient,
  locales: string[],
  access: Access,
  keepEdits = false
): Batch {
  const sourceLocale = sourceLocaleOf(payload);
  return {
    payload,
    gt,
    sourceLocale,
    locales: [...new Set(locales)].filter((l) => l !== sourceLocale),
    access,
    keepEdits,
  };
}

// Reads each target in the source locale and serializes it. Missing documents
// get an error; documents with nothing to translate finish with no locales.
async function prepare(batch: Batch, targets: TranslateTarget[]) {
  const ctx = fieldContext(batch.payload);
  const prepared: Prepared[] = [];
  const done: DocumentResult<TranslateResult>[] = [];
  // Documents with nothing left to translate, whose locales may still hold
  // text removed from the source.
  const emptied: ResolvedTarget[] = [];
  for (const target of targets) {
    try {
      const resolved = resolveTarget(batch.payload, target);
      const source = await readDocument(
        batch.payload,
        target,
        batch.sourceLocale,
        batch.access
      );
      if (!source) {
        done.push({
          target,
          result: { error: 'The document does not exist.', locales: {} },
        });
        continue;
      }
      if (!(await canUpdate(batch.payload, target, batch.access))) {
        done.push({
          target,
          result: {
            error: 'You do not have permission to edit this document.',
            locales: {},
          },
        });
        continue;
      }
      const units = collectUnits(resolved.fields, source, undefined, ctx);
      if (units.length)
        prepared.push({
          ...resolved,
          units,
          source,
          fileName: fileNameOf(batch.payload, target, source),
        });
      else emptied.push(resolved);
    } catch (error) {
      done.push({
        target,
        result: { error: errorMessage(error), locales: {} },
      });
    }
  }
  return { prepared, done, emptied };
}

const fileReference = (
  doc: Prepared,
  ref: { versionId: string; branchId: string }
) => ({
  fileId: doc.fileId,
  versionId: ref.versionId,
  branchId: ref.branchId,
  fileName: doc.fileName,
  fileFormat: FILE_FORMAT,
});

async function uploadSources(batch: Batch, docs: Prepared[]) {
  const refs = new Map<string, FileReference>();
  const failed = new Map<string, string>();
  if (!docs.length) return { refs, failed };
  const { results } = await batch.gt.uploadSourceFiles(
    docs.map((doc) => ({
      source: {
        content: sourceFile(doc.units),
        fileName: doc.fileName,
        fileFormat: FILE_FORMAT,
        locale: batch.sourceLocale,
        fileId: doc.fileId,
      },
    })),
    { sourceLocale: batch.sourceLocale }
  );
  const uploads = new Map(results.map((result) => [result.fileId, result]));
  for (const doc of docs) {
    const upload = uploads.get(doc.fileId);
    if (upload?.status === 'succeeded')
      refs.set(doc.fileId, fileReference(doc, upload));
    else
      failed.set(
        doc.fileId,
        upload?.error ?? 'GT could not save the document.'
      );
  }
  return { refs, failed };
}

// Each locale's current text in Payload for a document, as files.
type TargetFile = { content: string | null; unsaved: number };

async function targetFiles(batch: Batch, doc: Prepared) {
  const ctx = fieldContext(batch.payload);
  const files = new Map<string, TargetFile>();
  for (const locale of batch.locales) {
    const target = await readDocument(
      batch.payload,
      doc.target,
      locale,
      batch.access
    );
    const units = target
      ? collectUnits(doc.fields, doc.source, target, ctx)
      : [];
    files.set(locale, {
      content: target ? targetFile(units) : null,
      unsaved: units.filter((unit) => unit.unsaved).length,
    });
  }
  return files;
}

type SentFile = { sent: boolean; unsaved: number; error?: string };
type SentFiles = Map<string, Map<string, SentFile>>;

type TranslationUpload = Parameters<GtClient['uploadTranslations']>[0][number];

// Sends each document's current translations as the translation of a
// version, and reports per locale whether there was anything to send.
async function sendTranslations(
  batch: Batch,
  docs: { doc: Prepared; version: FileReference; sourceContent: string }[]
) {
  const sent: SentFiles = new Map();
  const uploads: TranslationUpload[] = [];
  // Each uploaded translation's entry in sent, in the order GT reports them.
  const uploaded: SentFile[] = [];
  for (const { doc, version, sourceContent } of docs) {
    const files = await targetFiles(batch, doc);
    const outcomes = new Map<string, SentFile>();
    sent.set(doc.fileId, outcomes);
    const translations: TranslationUpload['translations'] = [];
    for (const [locale, file] of files) {
      const outcome: SentFile = {
        sent: file.content !== null,
        unsaved: file.unsaved,
      };
      outcomes.set(locale, outcome);
      if (file.content === null) continue;
      translations.push({ ...version, locale, content: file.content });
      uploaded.push(outcome);
    }
    if (translations.length)
      uploads.push({
        source: { ...version, content: sourceContent },
        translations,
      });
  }
  if (!uploads.length) return sent;
  const { results } = await batch.gt.uploadTranslations(uploads);
  uploaded.forEach((outcome, index) => {
    const result = results[index];
    if (result?.status === 'failed') outcome.error = result.error;
  });
  return sent;
}

// The latest version GT holds of each document, with its source content.
async function latestVersions(batch: Batch, docs: Prepared[]) {
  const { results } = await batch.gt.queryFilesContent(
    docs.map((doc) => ({ fileId: doc.fileId }))
  );
  return new Map(
    results.flatMap(({ status, fileId, versionId, branchId, data }) =>
      status === 'ready' && versionId && branchId && typeof data === 'string'
        ? [[fileId, { versionId, branchId, data }] as const]
        : []
    )
  );
}

// Sends each locale's current text in Payload to GT as a translation: of the
// version GT holds when it has the document, otherwise of the current source,
// uploaded first, unless onlyKnown. GT treats the upload as that version's
// complete translation. Nothing is translated.
async function saveToGt(
  batch: Batch,
  docs: Prepared[],
  { onlyKnown = false } = {}
) {
  if (!docs.length) return new Map() as SentFiles;
  const latest = await latestVersions(batch, docs);
  const unknown = onlyKnown
    ? []
    : docs.filter((doc) => !latest.has(doc.fileId));
  const { refs, failed } = await uploadSources(batch, unknown);
  const sent = await sendTranslations(
    batch,
    docs.flatMap((doc) => {
      const held = latest.get(doc.fileId);
      const ref = refs.get(doc.fileId);
      if (held)
        return [
          { doc, version: fileReference(doc, held), sourceContent: held.data },
        ];
      return ref
        ? [
            {
              doc,
              version: fileReference(doc, ref),
              sourceContent: sourceFile(doc.units),
            },
          ]
        : [];
    })
  );
  for (const [fileId, error] of failed)
    sent.set(
      fileId,
      new Map(
        batch.locales.map((locale) => [
          locale,
          { sent: false, unsaved: 0, error },
        ])
      )
    );
  return sent;
}

// Strings not written: broken markup, translations whose place is gone (named
// by file key, since their field path no longer exists), and strings the
// translation lacks.
function skippedFor(
  units: Unit[],
  translations: Map<string, string>,
  applied: Set<string>,
  broken: Set<string>,
  kept: Set<string>
): SkippedString[] {
  const used = new Set([...applied, ...broken, ...kept].map(fileKey));
  return [
    ...[...broken].map((key) => ({ key, reason: 'broken_markup' as const })),
    ...[...kept].map((key) => ({ key, reason: 'unsaved_edit' as const })),
    ...[...translations.keys()]
      .filter((key) => !used.has(key))
      .map((key) => ({ key, reason: 'removed' as const })),
    ...units
      .filter((u) => !translations.has(fileKey(u.key)) && !kept.has(u.key))
      .map((u) => ({ key: u.key, reason: 'missing' as const })),
  ];
}

// Rebuilds the locale from the document as it is now and saves it.
async function applyTranslation(
  batch: Batch,
  doc: ResolvedTarget,
  locale: string,
  translations: Map<string, string>
): Promise<LocaleResult> {
  const source = await readDocument(
    batch.payload,
    doc.target,
    batch.sourceLocale,
    batch.access
  );
  if (!source)
    return { status: 'failed', error: 'The document no longer exists.' };
  const target =
    (await readDocument(batch.payload, doc.target, locale, batch.access)) ??
    undefined;
  const ctx = fieldContext(batch.payload);
  const applied = new Set<string>();
  const broken = new Set<string>();
  const kept = new Set<string>();
  const plainText = (key: string) => {
    const html = translations.get(fileKey(key));
    return html === undefined ? undefined : readPlainText(html);
  };
  // First pass: translations longer than their field allows.
  const over: OverLimit[] = [];
  walkFields(
    doc.fields,
    source,
    target,
    '',
    false,
    {
      text(key, sourceText, _target, limit) {
        const text = plainText(key);
        if (limit && text && text.length > limit.maxChars)
          over.push({ key, source: sourceText, translation: text, limit });
        return undefined;
      },
      element: () => undefined,
    },
    ctx
  );
  const fitted = await fitToLimits(
    batch.gt,
    over,
    { locale, sourceLocale: batch.sourceLocale },
    (error) =>
      batch.payload.logger.warn(
        createGtPayloadDiagnostic({
          severity: 'Warning',
          whatHappened:
            'Could not translate again the translations that run over their field length',
          reassurance: 'Translations over a maxLength were cut to fit instead',
          details: formatDiagnosticErrorDetails(error),
        })
      )
  );
  const rebuilt = walkFields(
    doc.fields,
    source,
    target,
    '',
    false,
    {
      text(key) {
        const text = fitted.get(key) ?? plainText(key);
        if (text === undefined) return undefined;
        if (text === null) broken.add(key);
        else applied.add(key);
        return text ?? undefined;
      },
      element(key, encoded, current) {
        // With saveLocalEdits, an edit that could not be saved is kept.
        if (
          batch.keepEdits &&
          current &&
          hasInlineText(current) &&
          encodeElement(current, encoded) === null
        ) {
          kept.add(key);
          return structuredClone(current.children);
        }
        const html = translations.get(fileKey(key));
        if (html === undefined) return undefined;
        const decoded = decodeElement(html, encoded);
        if ('problems' in decoded) {
          broken.add(key);
          return undefined;
        }
        applied.add(key);
        return decoded.children;
      },
    },
    ctx
  );
  if (rebuilt.changed)
    await writeDocument(
      batch.payload,
      doc.target,
      locale,
      rebuilt.value,
      batch.access
    );
  const sent = collectUnits(doc.fields, source, undefined, ctx);
  return {
    status: 'applied',
    applied: [...applied],
    skipped: skippedFor(sent, translations, applied, broken, kept),
  };
}

const failedLocales = (locales: string[], error: string): TranslateResult => ({
  error,
  locales: Object.fromEntries(
    locales.map((locale) => [locale, { status: 'failed' as const, error }])
  ),
});

// Reads and uploads the documents and puts them in GT's queue.
export async function startTranslation({
  payload,
  gt,
  targets,
  locales,
  saveLocalEdits = false,
  user,
}: TargetsInput): Promise<StartResult> {
  const batch = batchFor(payload, gt, locales, { user });
  const { prepared, done, emptied } = await prepare(batch, targets);
  // Saved when the other jobs are, so runs hold the document while clearing.
  const clearing: TranslationJob[] = emptied.flatMap((doc) =>
    batch.locales.map((locale) => ({
      target: doc.target,
      fileId: doc.fileId,
      versionId: '',
      branchId: '',
      locale,
      clearOnly: true as const,
    }))
  );
  if (!prepared.length || !batch.locales.length) {
    return {
      jobs: clearing,
      documents: [
        ...done,
        ...(batch.locales.length ? [] : emptied).map((doc) => ({
          target: doc.target,
          result: { locales: {} },
        })),
        ...prepared.map((doc) => ({
          target: doc.target,
          result: { locales: {} },
        })),
      ],
    };
  }
  try {
    // Only documents GT has: an upload for a new one would count as its
    // complete translation and leave missing strings untranslated.
    const edits: SentFiles = saveLocalEdits
      ? await saveToGt(batch, prepared, { onlyKnown: true })
      : new Map();
    // A document whose edits GT did not save is not translated, so the
    // translation cannot replace them. Nor is one GT did not upload.
    const failed = new Map<string, string>();
    for (const [fileId, files] of edits) {
      const error = [...files.values()].find((file) => file.error)?.error;
      if (error) failed.set(fileId, error);
    }
    const { refs, failed: notUploaded } = await uploadSources(
      batch,
      prepared.filter((doc) => !failed.has(doc.fileId))
    );
    for (const [fileId, error] of notUploaded) failed.set(fileId, error);
    const { jobs } = await gt.translateFiles(
      [...refs.values()].map((ref) => ({
        fileId: ref.fileId,
        versionId: ref.versionId,
        branchId: ref.branchId,
        fileName: ref.fileName,
      })),
      { sourceLocale: batch.sourceLocale, targetLocales: batch.locales }
    );
    const queued = jobs.flatMap(({ id, subject }) => {
      if (subject.type !== 'file_translation') return [];
      const doc = prepared.find((d) => d.fileId === subject.fileId);
      return doc
        ? [
            {
              jobId: id,
              target: doc.target,
              fileId: subject.fileId,
              versionId: subject.versionId,
              branchId: subject.branchId,
              locale: subject.locale,
            },
          ]
        : [];
    });
    const isQueued = new Set(
      queued.map((job) => `${job.fileId}|${job.locale}`)
    );
    const ready = prepared.flatMap((doc) => {
      const ref = refs.get(doc.fileId);
      if (!ref) return [];
      return batch.locales
        .filter((locale) => !isQueued.has(`${doc.fileId}|${locale}`))
        .map((locale) => ({
          target: doc.target,
          fileId: doc.fileId,
          versionId: ref.versionId,
          branchId: ref.branchId,
          locale,
        }));
    });
    return {
      jobs: [...queued, ...ready, ...clearing],
      documents: [
        ...done,
        ...prepared.flatMap((doc) => {
          const error = failed.get(doc.fileId);
          return error
            ? [
                {
                  target: doc.target,
                  result: failedLocales(batch.locales, error),
                },
              ]
            : [];
        }),
      ],
    };
  } catch (error) {
    const message = errorMessage(error);
    const billingError = billingErrorOf(error);
    return {
      jobs: clearing,
      documents: [
        ...done,
        ...prepared.map((doc) => ({
          target: doc.target,
          result: {
            ...failedLocales(batch.locales, message),
            ...(billingError && { billingError }),
          },
        })),
      ],
    };
  }
}

// The current status of each job.
export async function checkTranslation({
  gt,
  jobIds,
}: {
  gt: GtClient;
  jobIds: string[];
}): Promise<JobStatus[]> {
  const { results } = await gt.queryJobs(jobIds);
  return results.map((job) => ({
    jobId: job.id,
    status: job.status,
    error: job.error ?? undefined,
  }));
}

// Downloads finished jobs and saves them into Payload. Jobs that did not
// complete are reported as failed.
export async function finishTranslation({
  payload,
  gt,
  jobs,
  statuses,
  saveLocalEdits = false,
  user,
}: {
  payload: Payload;
  gt: GtClient;
  jobs: TranslationJob[];
  statuses: JobStatus[];
  // Keep locale edits that saveLocalEdits could not send.
  saveLocalEdits?: boolean;
} & Access): Promise<DocumentResult<TranslateResult>[]> {
  const batch = batchFor(
    payload,
    gt,
    [...new Set(jobs.map((j) => j.locale))],
    { user },
    saveLocalEdits
  );
  const status = new Map<string | undefined, JobStatus>(
    statuses.map((s) => [s.jobId, s])
  );
  const statusOf = (job: TranslationJob): JobStatus | undefined =>
    job.jobId ? status.get(job.jobId) : { jobId: '', status: 'completed' };
  const completed = jobs.filter(
    (job) => !job.clearOnly && statusOf(job)?.status === 'completed'
  );
  const downloads = completed.length
    ? await gt.queryFilesContent(
        completed.map((job) => ({
          fileId: job.fileId,
          versionId: job.versionId,
          branchId: job.branchId,
          locale: job.locale,
        }))
      )
    : { results: [] };
  const contents = new Map(
    downloads.results.flatMap((file) =>
      file.status === 'ready' && typeof file.data === 'string'
        ? [[`${file.fileId}|${file.locale}`, file.data] as const]
        : []
    )
  );
  const byFile = new Map<string, [TranslationJob, ...TranslationJob[]]>();
  for (const job of jobs) {
    const fileJobs = byFile.get(job.fileId);
    if (fileJobs) fileJobs.push(job);
    else byFile.set(job.fileId, [job]);
  }

  const results: DocumentResult<TranslateResult>[] = [];
  // Documents are saved a few at a time, and one document's locales one
  // after another: each save carries the other locales from the version it
  // started from, so parallel saves of one document lose locales.
  await inPool([...byFile.values()], WRITE_CONCURRENCY, async (fileJobs) => {
    const target = fileJobs[0].target;
    const result: TranslateResult = { locales: {} };
    results.push({ target, result });
    const doc = resolveTarget(payload, target);
    if (fileJobs.every((job) => job.clearOnly)) {
      // Nothing to translate, as when translateSite leaves a document out,
      // unless clearing a locale fails.
      for (const job of fileJobs) {
        try {
          const cleared = await applyTranslation(
            batch,
            doc,
            job.locale,
            new Map()
          );
          if (cleared.status === 'failed') result.locales[job.locale] = cleared;
        } catch (error) {
          result.locales[job.locale] = {
            status: 'failed',
            error: errorMessage(error),
          };
        }
      }
      return;
    }
    for (const job of fileJobs) {
      const jobStatus = statusOf(job);
      const content = contents.get(`${job.fileId}|${job.locale}`);
      if (jobStatus?.status !== 'completed' || content === undefined) {
        result.locales[job.locale] = {
          status: 'failed',
          error:
            jobStatus?.error ??
            `Translation did not finish (${jobStatus?.status ?? 'unknown'}).`,
        };
        continue;
      }
      try {
        result.locales[job.locale] = await applyTranslation(
          batch,
          doc,
          job.locale,
          readFile(content)
        );
      } catch (error) {
        result.locales[job.locale] = {
          status: 'failed',
          error: errorMessage(error),
        };
      }
    }
  });
  return results;
}

// All three steps, waiting on GT in between.
async function translateTargets(input: TargetsInput) {
  const started = await startTranslation(input);
  if (!started.jobs.length) return started.documents;
  const jobIds = started.jobs.flatMap((j) => (j.jobId ? [j.jobId] : []));
  const done = jobIds.length
    ? await input.gt.awaitJobs(jobIds, { timeoutSeconds: JOB_TIMEOUT_SECONDS })
    : { jobs: [] };
  const statuses = done.jobs.map((j) => ({
    jobId: j.id,
    status: j.status,
    error: (j.status !== 'unknown' && j.error) || undefined,
  }));
  return [
    ...started.documents,
    ...(await finishTranslation({ ...input, jobs: started.jobs, statuses })),
  ];
}

/**
 * Sends a document's readable text to GT, waits, and saves the translations
 * into each locale's slots.
 */
export async function translateDocument({
  target,
  ...input
}: TranslateDocumentInput): Promise<TranslateResult> {
  const documents = await translateTargets({ ...input, targets: [target] });
  return (
    documents.find((d) => targetKey(d.target) === targetKey(target))
      ?.result ?? {
      locales: {},
    }
  );
}

/**
 * Translates every document in every collection and global with localized
 * fields, each as its own file, in one batch. Documents with nothing to
 * translate are left out.
 *
 * @param input - Payload instance, GT client, target locales, and optional access control settings.
 */
export async function translateSite(
  input: TranslateSiteInput
): Promise<SiteResult> {
  const targets = await listSiteTargets(input.payload, { user: input.user });
  const documents = await translateTargets({ ...input, targets });
  return {
    documents: documents.filter(
      (d) => d.result.error || Object.keys(d.result.locales).length
    ),
  };
}

// What saving one locale of one document did.
function saveOutcome(file: SentFile | undefined) {
  if (file?.error) return { status: 'failed' as const, error: file.error };
  const unsaved = file?.unsaved ? { unsaved: file.unsaved } : {};
  return file?.sent
    ? { status: 'saved' as const, ...unsaved }
    : { status: 'no_translations' as const, ...unsaved };
}

// saveTranslations for a list of documents, in one batch.
export async function saveDocuments(input: TargetsInput) {
  const batch = batchFor(input.payload, input.gt, input.locales, {
    user: input.user,
  });
  const { prepared, done } = await prepare(batch, input.targets);
  // Documents with nothing to translate have nothing to save either.
  const results: DocumentResult<SaveTranslationsResult>[] = done
    .filter(({ result }) => result.error)
    .map(({ target, result }) => ({
      target,
      result: { error: result.error, locales: {} },
    }));
  try {
    const sent = await saveToGt(batch, prepared);
    for (const doc of prepared) {
      const locales = Object.fromEntries(
        batch.locales.map((locale) => [
          locale,
          saveOutcome(sent.get(doc.fileId)?.get(locale)),
        ])
      );
      results.push({ target: doc.target, result: { locales } });
    }
  } catch (error) {
    results.push(
      ...prepared.map((doc) => ({
        target: doc.target,
        result: { error: errorMessage(error), locales: {} },
      }))
    );
  }
  return results;
}

/**
 * Saves each locale's current text in Payload to GT, so later runs keep it:
 * edits made in Payload, or translations made before GT. Nothing is
 * translated and nothing is written to Payload.
 */
export async function saveTranslations({
  target,
  ...input
}: TranslateDocumentInput): Promise<SaveTranslationsResult> {
  const results = await saveDocuments({ ...input, targets: [target] });
  return (
    results.find((d) => targetKey(d.target) === targetKey(target))?.result ?? {
      locales: {},
    }
  );
}

/**
 * Runs `saveTranslations()` for every document `translateSite()` covers, in one batch.
 *
 * @param input - Payload instance, GT client, target locales, and optional access control settings.
 */
export async function saveSiteTranslations(input: TranslateSiteInput) {
  const targets = await listSiteTargets(input.payload, { user: input.user });
  return { documents: await saveDocuments({ ...input, targets }) };
}
