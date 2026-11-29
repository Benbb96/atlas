// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { makeMergeRequest } from '@/test/fixtures';
import { mergeRequestReference } from './merge-requests';

describe('mergeRequestReference', () => {
  it('writes the number the way its forge does', () => {
    expect(mergeRequestReference(makeMergeRequest({ forge: 'gitlab', project: 'team/sub/shop', number: 12 }))).toBe(
      'shop !12',
    );
    expect(mergeRequestReference(makeMergeRequest({ forge: 'github', project: 'cairn/api', number: 3 }))).toBe('api #3');
  });

  it('falls back on the host for a forge Atlas does not read', () => {
    expect(mergeRequestReference(makeMergeRequest({ forge: null, project: 'forge.test', number: null }))).toBe(
      'forge.test',
    );
  });
});
