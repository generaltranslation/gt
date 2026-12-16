'use client';

import { useEffect } from 'react';

import { RecordingOverlay } from './RecordingOverlay';
import { useRecorder } from './useRecorder';
import {
  abort,
  configure,
  start as coreStart,
  stop as coreStop,
} from './recorderCore';
import { aspectOf } from '../types/types';
import type {
  FrameOption,
  HarvestOptions,
  RecorderBundle,
} from '../types/types';

export type GTRecorderProps = {
  /**
   * Enables recorder configuration and rendering. When `false`, nothing is wired and `GTRecorder` renders `null`.
   * @defaultValue true
   */
  enabled?: boolean;
  /**
   * CSS selector for the content region to frame during capture.
   * @defaultValue DEFAULT_CONTENT_SELECTOR
   */
  contentSelector?: string;
  /**
   * Reflows the selected region into a centered capture frame.
   * @defaultValue 'none'
   */
  frame?: FrameOption;
  /**
   * Attaches a `window[name]` handle (`{ start, stop }`) for browser automation drivers.
   * @defaultValue false
   */
  expose?: string | false;
  /** Receives the finished `RecorderBundle` after each successful stop and harvest. */
  onComplete?: (bundle: RecorderBundle) => void;
  /**
   * Configures locale overlay generation forwarded to `harvestLocales()`.
   * @defaultValue {}
   */
  harvest?: HarvestOptions;
  /** Overrides the recording badge and stop button text in `RecordingOverlay`. */
  labels?: { rec?: string; stop?: string };
};

/**
 * Mount once (e.g. at the app root, inside <GTProvider>). Renders nothing until
 * recording, then the capture overlay. Owns capture config; drive it from anywhere
 * with useRecorder().
 */
export function GTRecorder({
  enabled = true,
  contentSelector,
  frame = 'none',
  expose = false,
  onComplete,
  harvest,
  labels,
}: GTRecorderProps) {
  const { isRecording, stop } = useRecorder();

  useEffect(() => {
    if (!enabled) return;

    configure({
      ...(contentSelector ? { contentSelector } : {}),
      frame,
      onComplete,
      harvest,
    });

    // Optional global handle for headless/automated drivers.
    const w = window as unknown as Record<string, unknown>;
    if (expose) w[expose] = { start: coreStart, stop: coreStop };

    // A refresh/close ends the in-memory recording; just stop rrweb cleanly.
    const onBeforeUnload = () => abort();
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (
        expose &&
        w[expose] &&
        (w[expose] as { start?: unknown }).start === coreStart
      ) {
        delete w[expose];
      }
    };
  }, [enabled, contentSelector, frame, onComplete, harvest, expose]);

  if (!enabled || !isRecording) return null;
  return (
    <RecordingOverlay onStop={stop} aspect={aspectOf(frame)} labels={labels} />
  );
}
