// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { makeAgent } from '@/test/fixtures';
import { featureProgress, groupRows, orderRows } from './board';

describe('orderRows', () => {
  it('gives one row per agent, oldest first', () => {
    const rows = orderRows([
      makeAgent({ id: 'late', createdAt: '2026-11-22T21:00:00.000Z' }),
      makeAgent({ id: 'early', createdAt: '2026-11-22T19:00:00.000Z' }),
    ]);
    expect(rows.map((agent) => agent.id)).toEqual(['early', 'late']);
  });

  it('does not reorder the list it was given', () => {
    const agents = [makeAgent({ id: 'b', createdAt: '2026-11-22T21:00:00.000Z' }), makeAgent({ id: 'a', createdAt: '2026-11-22T19:00:00.000Z' })];
    orderRows(agents);
    expect(agents.map((agent) => agent.id)).toEqual(['b', 'a']);
  });
});

describe('groupRows', () => {
  const pay = { id: 'pay', title: 'Paiement', epicRef: 'SHOP-10' };
  const search = { id: 'search', title: 'Recherche', epicRef: null };
  const at = (hour: number): string => `2026-11-22T${String(hour).padStart(2, '0')}:00:00.000Z`;

  it('puts the features first, by their oldest agent, and the loose agents after them', () => {
    const groups = groupRows([
      makeAgent({ id: 'alone', createdAt: at(8) }),
      makeAgent({ id: 'search-1', feature: search, createdAt: at(12) }),
      makeAgent({ id: 'pay-2', feature: pay, createdAt: at(11) }),
      makeAgent({ id: 'pay-1', feature: pay, createdAt: at(9) }),
    ]);
    expect(groups.map((group) => [group.feature?.id ?? null, group.agents.map((agent) => agent.id)])).toEqual([
      ['pay', ['pay-1', 'pay-2']],
      ['search', ['search-1']],
      [null, ['alone']],
    ]);
  });

  it('gives no group of loose agents when every agent is in a feature, and none at all for an empty board', () => {
    expect(groupRows([makeAgent({ feature: pay })]).map((group) => group.feature)).toEqual([pay]);
    expect(groupRows([])).toEqual([]);
  });
});

describe('featureProgress', () => {
  it('counts the agents done and the ones that need the master', () => {
    const agents = [makeAgent({ status: 'done' }), makeAgent({ status: 'waiting' }), makeAgent({ status: 'blocked' }), makeAgent({ status: 'done' })];
    expect(featureProgress(agents)).toEqual({ done: 2, total: 4, waiting: 1, blocked: 1 });
  });
});
