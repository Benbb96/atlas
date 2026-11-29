// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MergeRequestView } from '@/lib/contract';

/** Last part of the project path: the name a developer calls the repository by. */
export function projectName(mergeRequest: MergeRequestView): string {
  return mergeRequest.project.split('/').pop() ?? mergeRequest.project;
}

/** How each forge writes the number of a merge request: `#12` on GitHub, `!12` on GitLab. */
export function mergeRequestNumber(mergeRequest: MergeRequestView): string | null {
  if (mergeRequest.number === null) {
    return null;
  }
  return `${mergeRequest.forge === 'gitlab' ? '!' : '#'}${mergeRequest.number}`;
}

/** The repository and the number, such as `shop !12`; the host alone for a forge Atlas does not read. */
export function mergeRequestReference(mergeRequest: MergeRequestView): string {
  const number = mergeRequestNumber(mergeRequest);
  return number === null ? projectName(mergeRequest) : `${projectName(mergeRequest)} ${number}`;
}
