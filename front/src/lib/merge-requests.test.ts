// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { makeAgent, makeBrick, makeMergeRequest, makeStep } from '@/test/fixtures';
import { mergeRequestLoop, mergeRequestReference, worstPipeline } from './merge-requests';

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

describe('mergeRequestLoop', () => {
  const bricks = [makeBrick({ id: 'mr-watch', isWatch: true, maxPasses: 5 }), makeBrick({ id: 'ship' })];
  const watch = (pass: number, state: 'current' | 'done' | 'upcoming', findings: number | null = null) =>
    makeStep({ id: `w${pass}`, brickId: 'mr-watch', pass, state, findings });
  const ship = makeStep({ id: 'ship', brickId: 'ship', state: 'done' });

  it('says nothing of a workflow that watches no merge request', () => {
    expect(mergeRequestLoop(makeAgent({ steps: [ship] }), bricks)).toBeNull();
  });

  it('follows a watch with the words of the daemon, and a fix between two passes', () => {
    const watching = makeAgent({ steps: [ship, watch(1, 'current')], statusReason: 'pipeline en cours' });
    expect(mergeRequestLoop(watching, bricks)).toEqual({ phase: 'watching', pass: 1, maxPasses: 5, reason: 'pipeline en cours' });
    const fixing = makeAgent({
      steps: [ship, watch(1, 'done', 2), makeStep({ id: 'fix', brickId: 'address-threads', state: 'current' }), watch(2, 'upcoming')],
    });
    expect(mergeRequestLoop(fixing, bricks)).toMatchObject({ phase: 'fixing', pass: 1 });
  });

  it('tells a held watch, a settled one and one that gave up', () => {
    const held = makeAgent({ status: 'blocked', statusReason: 'les MRs n\'ont pas abouti', steps: [watch(1, 'current')] });
    expect(mergeRequestLoop(held, bricks)?.phase).toBe('held');
    expect(mergeRequestLoop(makeAgent({ status: 'done', steps: [watch(1, 'done', 0)] }), bricks)?.phase).toBe('settled');
    expect(mergeRequestLoop(makeAgent({ status: 'done', steps: [watch(5, 'done', 1)] }), bricks)?.phase).toBe('exhausted');
  });
});

describe('worstPipeline', () => {
  it('puts first the pipeline that needs the eye most', () => {
    const pipelines = ['success', 'running', 'failed'] as const;
    expect(worstPipeline(pipelines.map((pipeline) => makeMergeRequest({ pipeline })))).toBe('failed');
    expect(worstPipeline([makeMergeRequest({ pipeline: null })])).toBeNull();
  });
});
