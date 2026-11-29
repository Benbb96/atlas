// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createContext, useContext } from 'react';
import type { BrickSummary } from '@/lib/contract';

/** The catalogue of the last snapshot, for the views that need more of a brick than its name. */
export const BricksContext = createContext<readonly BrickSummary[]>([]);

export function useBricks(): readonly BrickSummary[] {
  return useContext(BricksContext);
}
