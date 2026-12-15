import type { Client } from '../client/sdkClient';
import { queryJobs } from '../generated/sdk/queryJobs.gen';
import type { QueryJobsResponse } from '../generated/types.gen';
import {
  createBatches,
  DEFAULT_BATCH_SIZE,
  processBatches,
} from '../transport/batch';
import { API_VERSION } from '../transport/apiVersion';
import { ApiError, isTransientApiError } from '../transport/errors';
// Per-poll cap so a hung connection fails fast instead of eating the whole deadline.
import { DEFAULT_TIMEOUT_MS as MAX_POLL_TIMEOUT_MS } from '../transport/transport';

const DEFAULT_POLLING_INTERVAL_SECONDS = 5;
const DEFAULT_TIMEOUT_SECONDS = 600;

export type JobResult = QueryJobsResponse['results'][number];
/** Client-side status for a job not polled before the deadline; the API never returns it. */
export type UnpolledJobResult = {
  /** Job identifier. */
  id: string;
  /** Client-side status indicating the job was never polled before the deadline. */
  status: 'unknown';
};

export type AwaitJobsOptions = {
  /**
   * Base delay in seconds between polls.
   * @defaultValue 5
   */
  pollingIntervalSeconds?: number;
  /**
   * Overall polling deadline in seconds.
   * @defaultValue 600
   */
  timeoutSeconds?: number;
  /** Callback invoked on each poll with the `JobResult[]` returned by that poll's succeeded batches. */
  onPoll?: (statuses: JobResult[]) => void;
};

export type AwaitJobsResult = {
  /** `true` when no pending jobs remain. Does not guarantee every job succeeded; inspect each job's `status`. */
  complete: boolean;
  /** Final known status for each requested job in input order, or `{ id, status: 'unknown' }` if never polled before the deadline. */
  jobs: Array<JobResult | UnpolledJobResult>;
};

/**
 * A batch read that may succeed on a later poll: a transient API failure, such
 * as a 429 whose wait outlasted this poll, or this poll's own timeout. A custom
 * fetch can reject a timeout with its own error rather than the signal's
 * reason, so any non-API failure once the poll aborted counts as one.
 */
function isRecoverable(error: unknown, pollAborted: boolean): boolean {
  if (pollAborted && !(error instanceof ApiError)) return true;
  return isTransientApiError(error);
}

async function queryJobsBatch(
  client: Client,
  projectId: string,
  jobIds: string[],
  signal: AbortSignal | undefined
): Promise<JobResult[]> {
  const result = await queryJobs({
    body: { jobs: jobIds.map((id) => ({ id })) },
    client,
    headers: { 'gt-api-version': API_VERSION },
    path: { projectId },
    signal,
    throwOnError: true,
  });
  return result.data.results;
}

/**
 * Reads job statuses through `queryJobs` in batches the server accepts.
 * Results follow `jobIds` order. Repeated IDs are rejected by the server.
 *
 * @param client - Client returned by `createApiClient`.
 * @param projectId - Project identifier that owns the jobs.
 * @param jobIds - Job IDs to query in batches of up to 100.
 * @param signal - Optional `AbortSignal` to cancel the request.
 */
export async function queryJobsInBatches(
  client: Client,
  projectId: string,
  jobIds: readonly string[],
  signal?: AbortSignal
): Promise<JobResult[]> {
  return processBatches(jobIds, (batch) =>
    queryJobsBatch(client, projectId, batch, signal)
  );
}

/**
 * Polls `queryJobs` in batches of up to 100 pending job IDs until every job
 * reaches a terminal state or the overall timeout expires.
 *
 * @param client - Client returned by `createApiClient`.
 * @param projectId - Project identifier that owns the jobs.
 * @param jobIds - Job IDs to poll until terminal or timeout.
 * @param options - Polling interval, overall deadline, and per-poll callback.
 */
export async function awaitJobs(
  client: Client,
  projectId: string,
  jobIds: readonly string[],
  options: AwaitJobsOptions = {}
): Promise<AwaitJobsResult> {
  if (jobIds.length === 0) return { complete: true, jobs: [] };

  const pollingInterval =
    (options.pollingIntervalSeconds ?? DEFAULT_POLLING_INTERVAL_SECONDS) *
    1_000;
  const timeout = (options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS) * 1_000;
  const deadline = Date.now() + timeout;
  const finalStatuses = new Map<string, JobResult | UnpolledJobResult>(
    jobIds.map((id) => [id, { id, status: 'unknown' }])
  );
  const pendingJobIds = new Set(jobIds);
  const recordStatuses = (statuses: JobResult[]) => {
    for (const job of statuses) {
      finalStatuses.set(job.id, job);
      if (
        job.status === 'completed' ||
        job.status === 'failed' ||
        job.status === 'not_found'
      ) {
        pendingJobIds.delete(job.id);
      }
    }
  };

  let failedPolls = 0;
  while (pendingJobIds.size > 0 && Date.now() < deadline) {
    const signal = AbortSignal.timeout(
      Math.min(deadline - Date.now(), MAX_POLL_TIMEOUT_MS)
    );
    const batches = createBatches([...pendingJobIds], DEFAULT_BATCH_SIZE);
    // A batch that settles after the deadline keeps its jobs' last known
    // statuses, whether it succeeded or failed.
    const loads = await Promise.all(
      batches.map((batch) =>
        queryJobsBatch(client, projectId, batch, signal).then(
          (statuses) =>
            Date.now() >= deadline ? undefined : { batch, statuses },
          // Whether the poll had aborted when this batch failed, not later.
          (error: unknown) =>
            Date.now() >= deadline
              ? undefined
              : { batch, error, pollAborted: signal.aborted }
        )
      )
    );
    const polledJobIds: string[] = [];
    const statuses: JobResult[] = [];
    let failedBatches = 0;
    let retryAfterMs = 0;
    let permanentFailure: { error: unknown } | undefined;
    for (const load of loads) {
      if (!load) continue;
      if ('error' in load) {
        if (!isRecoverable(load.error, load.pollAborted)) {
          permanentFailure ??= { error: load.error };
          continue;
        }
        failedBatches++;
        if (load.error instanceof ApiError && load.error.retryAfterMs) {
          retryAfterMs = Math.max(retryAfterMs, load.error.retryAfterMs);
        }
      } else {
        polledJobIds.push(...load.batch);
        statuses.push(...load.statuses);
      }
    }
    if (permanentFailure) {
      // The caller still learns what the other batches of this poll returned.
      options.onPoll?.(statuses);
      throw permanentFailure.error;
    }
    if (Date.now() >= deadline) {
      options.onPoll?.(statuses);
      recordStatuses(statuses);
      break;
    }

    const returnedJobIds = new Set(statuses.map(({ id }) => id));
    const missingJobIds = polledJobIds.filter((id) => !returnedJobIds.has(id));
    if (missingJobIds.length > 0) {
      throw new Error(
        `Job status response has no result for job IDs: ${missingJobIds.join(', ')}`
      );
    }

    options.onPoll?.(statuses);
    recordStatuses(statuses);

    // Back off while batches keep failing; their jobs stay pending for the next poll.
    failedPolls = failedBatches > 0 ? failedPolls + 1 : 0;
    if (pendingJobIds.size > 0) {
      // A rate-limited batch waits as long as the API asked, past the usual cap.
      const delay = Math.max(
        Math.min(pollingInterval * 2 ** failedPolls, MAX_POLL_TIMEOUT_MS),
        retryAfterMs
      );
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(delay, deadline - Date.now()))
      );
    }
  }

  return {
    complete: pendingJobIds.size === 0,
    jobs: [...finalStatuses.values()],
  };
}
