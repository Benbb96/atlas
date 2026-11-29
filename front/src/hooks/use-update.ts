// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useSyncExternalStore } from 'react';
import { currentUpdate, subscribeUpdate, type UpdateState } from '@/lib/update';

/** Where the update of the application stands; the header and the settings both show it. */
export function useUpdate(): UpdateState {
  return useSyncExternalStore(subscribeUpdate, currentUpdate);
}
