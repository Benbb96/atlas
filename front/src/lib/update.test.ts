// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as UpdateModule from './update';

const shell = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>(),
  isTauri: vi.fn(() => true),
  connect: vi.fn(() => Promise.resolve()),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: shell.invoke,
  isTauri: shell.isTauri,
  Channel: class {
    onmessage: (message: unknown) => void = () => undefined;
  },
}));
vi.mock('@/lib/daemon-connection', () => ({ connectToDaemon: shell.connect }));

/** A fresh module each time: the state of the update lives in it. */
async function loadUpdate(): Promise<typeof UpdateModule> {
  vi.resetModules();
  return import('./update');
}

const AVAILABLE = { state: 'available', version: '1.2.0', releasePage: 'https://github.com/owner/atlas/releases/tag/v1.2.0' };

beforeEach(() => {
  shell.invoke.mockReset();
  shell.isTauri.mockReturnValue(true);
  shell.connect.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('checkForUpdates', () => {
  it('keeps the version found and its release page', async () => {
    const update = await loadUpdate();
    shell.invoke.mockResolvedValueOnce(AVAILABLE);
    await update.checkForUpdates();
    expect(shell.invoke).toHaveBeenCalledWith('check_for_update');
    expect(update.currentUpdate()).toMatchObject({
      phase: 'available',
      available: { version: '1.2.0', releasePage: AVAILABLE.releasePage },
      error: null,
    });
  });

  it('tells when Atlas is up to date, and when it was checked', async () => {
    const update = await loadUpdate();
    shell.invoke.mockResolvedValueOnce({ state: 'upToDate' });
    await update.checkForUpdates();
    expect(update.currentUpdate()).toMatchObject({ phase: 'idle', available: null });
    expect(update.currentUpdate().checkedAt).not.toBeNull();
  });

  it('stops asking once the shell says this build receives no update', async () => {
    const update = await loadUpdate();
    shell.invoke.mockResolvedValueOnce({ state: 'disabled' });
    await update.checkForUpdates();
    await update.checkForUpdates();
    expect(shell.invoke).toHaveBeenCalledTimes(1);
    expect(update.currentUpdate().phase).toBe('disabled');
  });

  it('asks nothing outside the desktop shell', async () => {
    shell.isTauri.mockReturnValue(false);
    const update = await loadUpdate();
    await update.checkForUpdates();
    expect(shell.invoke).not.toHaveBeenCalled();
    expect(update.currentUpdate().phase).toBe('disabled');
  });

  it('shows the failure of a check asked for, not of a background one', async () => {
    const update = await loadUpdate();
    shell.invoke.mockResolvedValueOnce(AVAILABLE);
    await update.checkForUpdates();

    shell.invoke.mockRejectedValueOnce('offline');
    await update.checkForUpdates({ silent: true });
    expect(update.currentUpdate()).toMatchObject({ phase: 'available', error: null });

    shell.invoke.mockRejectedValueOnce('offline');
    await update.checkForUpdates();
    expect(update.currentUpdate()).toMatchObject({ phase: 'available', available: { version: '1.2.0' }, error: 'offline' });
  });
});

describe('installUpdate', () => {
  it('does nothing while no update was found', async () => {
    const update = await loadUpdate();
    await update.installUpdate();
    expect(shell.invoke).not.toHaveBeenCalled();
  });

  it('follows the download, then offers the update again when the installation fails', async () => {
    const update = await loadUpdate();
    shell.invoke.mockResolvedValueOnce(AVAILABLE);
    await update.checkForUpdates();

    let failInstall: (reason: string) => void = () => undefined;
    shell.invoke.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failInstall = reject;
        }),
    );
    const installing = update.installUpdate();
    expect(update.currentUpdate().phase).toBe('installing');
    const call = shell.invoke.mock.calls[1];
    expect(call?.[0]).toBe('install_update');
    const channel = call?.[1]?.onProgress as { onmessage: (progress: unknown) => void };
    channel.onmessage({ downloaded: 50, total: 200 });
    expect(update.installPercent(update.currentUpdate().progress)).toBe(25);

    failInstall('disk full');
    await installing;
    expect(update.currentUpdate()).toMatchObject({ phase: 'available', progress: null, error: 'disk full' });
    // The shell stopped the daemon to install and started it again.
    expect(shell.connect).toHaveBeenCalledTimes(1);
  });
});

describe('startUpdateChecks', () => {
  it('checks a moment after the start, then every few hours, until torn down', async () => {
    vi.useFakeTimers();
    const update = await loadUpdate();
    shell.invoke.mockResolvedValue({ state: 'upToDate' });
    const stop = update.startUpdateChecks();
    expect(shell.invoke).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(update.FIRST_CHECK_DELAY_MS);
    expect(shell.invoke).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(update.CHECK_INTERVAL_MS);
    expect(shell.invoke).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(update.CHECK_INTERVAL_MS);
    expect(shell.invoke).toHaveBeenCalledTimes(2);
  });
});

describe('installPercent', () => {
  it('stays unknown without a size and stops at 100', async () => {
    const { installPercent } = await loadUpdate();
    expect(installPercent(null)).toBeNull();
    expect(installPercent({ downloaded: 10, total: null })).toBeNull();
    expect(installPercent({ downloaded: 10, total: 0 })).toBeNull();
    expect(installPercent({ downloaded: 199, total: 200 })).toBe(99);
    expect(installPercent({ downloaded: 300, total: 200 })).toBe(100);
  });
});
