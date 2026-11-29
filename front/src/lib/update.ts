// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { connectToDaemon } from '@/lib/daemon-connection';

/** Before the first check, so that it does not compete with the start of the daemon. */
export const FIRST_CHECK_DELAY_MS = 5_000;
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1_000;

/** A newer version; what changed is on its release page, never in the application. */
export interface AvailableUpdate {
  version: string;
  releasePage: string | null;
}

export interface DownloadProgress {
  downloaded: number;
  /** Null when the server does not tell the size. */
  total: number | null;
}

/** What the shell answers to a check (`update.rs`). */
type UpdateCheck = { state: 'disabled' } | { state: 'upToDate' } | ({ state: 'available' } & AvailableUpdate);

/**
 * `disabled`: this build was given no source of updates, or no shell runs the page.
 * `installing`: downloading, then installing; the application restarts at the end.
 */
export type UpdatePhase = 'idle' | 'disabled' | 'checking' | 'available' | 'installing';

export interface UpdateState {
  phase: UpdatePhase;
  /** Kept through a failed installation, so that it can be tried again. */
  available: AvailableUpdate | null;
  progress: DownloadProgress | null;
  /** Why the last check or installation failed, worded by the shell. */
  error: string | null;
  checkedAt: number | null;
}

const INITIAL: UpdateState = { phase: 'idle', available: null, progress: null, error: null, checkedAt: null };

let state: UpdateState = INITIAL;
const listeners = new Set<() => void>();

function setState(next: UpdateState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function currentUpdate(): UpdateState {
  return state;
}

export function subscribeUpdate(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Asks the shell for a newer version; `silent` keeps a failed background check from showing. */
export async function checkForUpdates({ silent = false } = {}): Promise<void> {
  if (state.phase === 'disabled' || state.phase === 'checking' || state.phase === 'installing') return;
  if (!isTauri()) {
    setState({ ...INITIAL, phase: 'disabled' });
    return;
  }
  const before = state;
  setState({ ...state, phase: 'checking', error: null });
  try {
    const check = await invoke<UpdateCheck>('check_for_update');
    const checkedAt = Date.now();
    if (check.state === 'disabled') setState({ ...INITIAL, phase: 'disabled' });
    else if (check.state === 'upToDate') setState({ ...INITIAL, checkedAt });
    else setState({ ...INITIAL, phase: 'available', available: { version: check.version, releasePage: check.releasePage }, checkedAt });
  } catch (error) {
    setState(silent ? before : { ...before, error: reason(error), checkedAt: Date.now() });
  }
}

/** Downloads and installs the update found, then the shell restarts Atlas on it. */
export async function installUpdate(): Promise<void> {
  if (state.phase !== 'available') return;
  const onProgress = new Channel<DownloadProgress>();
  onProgress.onmessage = (progress) => {
    if (state.phase === 'installing') setState({ ...state, progress });
  };
  setState({ ...state, phase: 'installing', progress: null, error: null });
  try {
    // Resolves only when the installation failed: on success the shell restarts before answering.
    await invoke('install_update', { onProgress });
  } catch (error) {
    setState({ ...state, phase: 'available', progress: null, error: reason(error) });
    // The shell stopped the daemon before installing and started it again: the page asks for it anew.
    await connectToDaemon().catch(() => undefined);
  }
}

/** Checks a moment after the start, then every few hours; returns the teardown. */
export function startUpdateChecks(): () => void {
  const first = setTimeout(() => void checkForUpdates({ silent: true }), FIRST_CHECK_DELAY_MS);
  const periodic = setInterval(() => void checkForUpdates({ silent: true }), CHECK_INTERVAL_MS);
  return () => {
    clearTimeout(first);
    clearInterval(periodic);
  };
}

/** The share downloaded, 100 once the download is done; null while the size is not known. */
export function installPercent(progress: DownloadProgress | null): number | null {
  if (progress === null || progress.total === null || progress.total === 0) return null;
  return Math.min(100, Math.floor((progress.downloaded * 100) / progress.total));
}
