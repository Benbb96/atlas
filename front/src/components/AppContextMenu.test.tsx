// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppContextMenu } from './AppContextMenu';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.getSelection()?.removeAllRanges();
});

function rightClick(element: Element): Event {
  const event = createEvent.contextMenu(element);
  fireEvent(element, event);
  return event;
}

describe('AppContextMenu', () => {
  it('keeps the webview menu away and opens nothing where there is nothing to do', () => {
    render(
      <AppContextMenu>
        <p>Bonjour</p>
      </AppContextMenu>,
    );
    const event = rightClick(screen.getByText('Bonjour'));
    expect(event.defaultPrevented).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('copies the selection of the page', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(
      <AppContextMenu>
        <p>Bonjour</p>
      </AppContextMenu>,
    );
    const paragraph = screen.getByText('Bonjour');
    window.getSelection()?.selectAllChildren(paragraph);
    const event = rightClick(paragraph);
    expect(event.defaultPrevented).toBe(true);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Copier/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Bonjour'));
  });
});
