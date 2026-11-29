// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

const ORCHESTRATOR_WIDTH_STORAGE_KEY = 'atlas-orchestrator-width';

export const MIN_ORCHESTRATOR_WIDTH = 280;
export const MAX_ORCHESTRATOR_WIDTH = 720;
/** What the panel leaves the board at the least, so a wide panel never hides it. */
export const MIN_BOARD_WIDTH = 480;

/** Keeps the width between its bounds, and narrower than the window minus the board's share. */
export function clampOrchestratorWidth(width: number, viewportWidth: number): number {
  const max = Math.max(MIN_ORCHESTRATOR_WIDTH, Math.min(MAX_ORCHESTRATOR_WIDTH, viewportWidth - MIN_BOARD_WIDTH));
  return Math.round(Math.min(max, Math.max(MIN_ORCHESTRATOR_WIDTH, width)));
}

/** The width the master dragged the panel to, or null while the layout's default holds; storage may be blocked. */
export function readOrchestratorWidth(): number | null {
  try {
    const stored = Number.parseInt(window.localStorage.getItem(ORCHESTRATOR_WIDTH_STORAGE_KEY) ?? '', 10);
    return Number.isNaN(stored) ? null : clampOrchestratorWidth(stored, window.innerWidth);
  } catch {
    return null;
  }
}

/** Remembers the width, or forgets it with null so the layout's default comes back. */
export function storeOrchestratorWidth(width: number | null): void {
  try {
    if (width === null) window.localStorage.removeItem(ORCHESTRATOR_WIDTH_STORAGE_KEY);
    else window.localStorage.setItem(ORCHESTRATOR_WIDTH_STORAGE_KEY, String(width));
  } catch {
    // Storage blocked: the width holds until the page reloads.
  }
}
