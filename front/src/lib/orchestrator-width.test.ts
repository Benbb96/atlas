// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampOrchestratorWidth, readOrchestratorWidth, storeOrchestratorWidth } from './orchestrator-width';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('clampOrchestratorWidth', () => {
  it('keeps the width between its bounds', () => {
    expect(clampOrchestratorWidth(100, 2000)).toBe(280);
    expect(clampOrchestratorWidth(431.6, 2000)).toBe(432);
    expect(clampOrchestratorWidth(1500, 2000)).toBe(720);
  });

  it('leaves the board its share of a narrow window, never going under the minimum', () => {
    expect(clampOrchestratorWidth(700, 1024)).toBe(544);
    expect(clampOrchestratorWidth(700, 600)).toBe(280);
  });
});

describe('readOrchestratorWidth', () => {
  it('reads back the stored width, and null once it is forgotten', () => {
    storeOrchestratorWidth(420);
    expect(readOrchestratorWidth()).toBe(420);
    storeOrchestratorWidth(null);
    expect(readOrchestratorWidth()).toBeNull();
  });

  it('ignores a value that is not a number, and clamps one that no longer fits', () => {
    window.localStorage.setItem('atlas-orchestrator-width', 'wide');
    expect(readOrchestratorWidth()).toBeNull();
    window.localStorage.setItem('atlas-orchestrator-width', '9000');
    expect(readOrchestratorWidth()).toBe(clampOrchestratorWidth(9000, window.innerWidth));
  });

  it('falls back to the default when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readOrchestratorWidth()).toBeNull();
  });
});
