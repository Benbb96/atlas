// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';
import { ApiError } from '@/lib/api-client';
import { BricksContext } from '@/hooks/use-bricks';
import { makeBrick } from '@/test/fixtures';
import { SettingsDialog } from './SettingsDialog';

const setBrickEnabled = vi.fn<(brickId: string, isEnabled: boolean) => Promise<void>>();
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  setBrickEnabled: (brickId: string, isEnabled: boolean) => setBrickEnabled(brickId, isEnabled),
}));

afterEach(() => {
  cleanup();
  setBrickEnabled.mockReset();
});

const bricks = [
  makeBrick({ id: 'mr-watch', name: 'Retours des MRs', isWatch: true, maxPasses: 5 }),
  makeBrick({ id: 'rapport', name: 'Rapport', isDisabled: true }),
];

function openSettings(): void {
  render(
    <BricksContext value={bricks}>
      <SettingsDialog />
    </BricksContext>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Paramètres' }));
}

describe('SettingsDialog', () => {
  it('lists the bricks with whether each is in service', () => {
    openSettings();
    expect(screen.getByRole('dialog', { name: 'Paramètres' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: /Retours des MRs/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: /Rapport/ }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Exécutée par Atlas')).toBeTruthy();
  });

  it('asks the daemon for the change and shows why it refuses one', async () => {
    setBrickEnabled.mockRejectedValueOnce(new ApiError('/api/bricks/mr-watch/enabled', 422, 'le catalogue ne tiendrait plus'));
    openSettings();
    fireEvent.click(screen.getByRole('switch', { name: /Retours des MRs/ }));
    expect(setBrickEnabled).toHaveBeenCalledWith('mr-watch', false);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('le catalogue ne tiendrait plus'));
    // The refusal is told on the row it is about, and the switch keeps the focus.
    expect(screen.getByRole('switch', { name: /Retours des MRs/ }).getAttribute('aria-describedby')).toBe('brick-mr-watch-error');
    setBrickEnabled.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('switch', { name: /Rapport/ }));
    expect(setBrickEnabled).toHaveBeenLastCalledWith('rapport', true);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
