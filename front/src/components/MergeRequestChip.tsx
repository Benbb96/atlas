// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactElement } from 'react';
import type { MergeRequestView } from '@/lib/contract';
import type { Messages } from '@/lib/messages/fr';
import { mergeRequestNumber, mergeRequestReference, worstPipeline } from '@/lib/merge-requests';
import { PipelineDot } from './MergeRequestSummary';

/** The merge requests of a card in words, for its label: the chip itself is only seen. */
export function mergeRequestChipLabel(mergeRequests: readonly MergeRequestView[], messages: Messages): string | null {
  const pipeline = worstPipeline(mergeRequests);
  if (mergeRequests.length === 0 || pipeline === null) {
    return null;
  }
  const pending = mergeRequests.reduce((total, mergeRequest) => total + mergeRequest.pendingThreads, 0);
  const [only] = mergeRequests;
  const reference = mergeRequests.length === 1 && only !== undefined ? mergeRequestReference(only) : `${mergeRequests.length} MR`;
  return messages.mergeRequest.chipLabel(reference, messages.mergeRequest.pipeline[pipeline], pending);
}

/** At a glance on the board: the pipeline that needs the eye most, and the threads waiting. */
export function MergeRequestChip({ mergeRequests }: { mergeRequests: readonly MergeRequestView[] }): ReactElement | null {
  const pipeline = worstPipeline(mergeRequests);
  if (mergeRequests.length === 0 || pipeline === null) {
    return null;
  }
  const pending = mergeRequests.reduce((total, mergeRequest) => total + mergeRequest.pendingThreads, 0);
  const [only] = mergeRequests;
  const reference = mergeRequests.length === 1 && only !== undefined ? (mergeRequestNumber(only) ?? 'MR') : `${mergeRequests.length} MR`;
  return (
    <span data-merge-requests aria-hidden="true" className="flex flex-none items-center gap-1 self-center rounded-[5px] border px-1.5 py-px text-[11px] leading-4 text-subtle">
      <PipelineDot pipeline={pipeline} />
      <span className="font-mono">{reference}</span>
      {pending > 0 && (
        <span className="flex items-center gap-0.5 font-medium text-foreground">
          <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinejoin="round">
            <path d="M2 2.5h8v5.5H5.5L3 10V8H2z" />
          </svg>
          {pending}
        </span>
      )}
    </span>
  );
}
