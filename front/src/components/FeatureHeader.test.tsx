// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeAgent } from '@/test/fixtures';
import { FeatureHeader } from './FeatureHeader';

afterEach(cleanup);

const feature = { id: 'pay', title: 'Paiement', epicRef: 'SHOP-10' };

describe('FeatureHeader', () => {
  it('sums up how far the feature is and who needs the master', () => {
    const agents = [makeAgent({ id: 'a', status: 'done' }), makeAgent({ id: 'b', status: 'waiting' }), makeAgent({ id: 'c' })];
    render(<FeatureHeader feature={feature} agents={agents} isCollapsed={false} onToggle={vi.fn()} />);
    expect(screen.getByText('1 sur 3 terminé')).toBeTruthy();
    expect(screen.getByText('1 vous attend')).toBeTruthy();
    expect(screen.queryByText(/bloqué/)).toBeNull();
  });

  it('folds and unfolds the feature from its name', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<FeatureHeader feature={feature} agents={[makeAgent()]} isCollapsed={false} onToggle={onToggle} />);
    const toggle = screen.getByRole('button', { name: /Paiement/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledWith('pay');
    rerender(<FeatureHeader feature={feature} agents={[makeAgent()]} isCollapsed onToggle={onToggle} />);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});
