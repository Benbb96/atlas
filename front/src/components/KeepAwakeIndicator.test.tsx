// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { showLanguage } from '@/lib/i18n';
import { KeepAwakeIndicator } from './KeepAwakeIndicator';

afterEach(cleanup);

describe('KeepAwakeIndicator', () => {
  it('names what it signals for a screen reader and is reachable with the keyboard', () => {
    render(<KeepAwakeIndicator />);
    const cup = screen.getByRole('img', { name: /^Machine maintenue éveillée\. caffeinate empêche la mise en veille/ });
    expect(cup.tabIndex).toBe(0);
  });

  it('explains itself on focus, in the language of the master', () => {
    showLanguage('en');
    render(<KeepAwakeIndicator />);
    fireEvent.focus(screen.getByRole('img'));
    expect(screen.getByRole('tooltip').textContent).toContain('caffeinate prevents sleep while an agent is still in its workflow.');
  });
});
