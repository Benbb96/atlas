// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactElement } from 'react';
import type { AgentView, FeatureView } from '@/lib/contract';
import { cn } from 'cn';
import { featureProgress } from '@/lib/board';
import { useMessages } from '@/hooks/use-messages';
import { STATUS_TONE } from './status-tone';
import { StrokeIcon } from './StrokeIcon';

interface FeatureHeaderProps {
  feature: FeatureView;
  agents: readonly AgentView[];
  isCollapsed: boolean;
  onToggle: (featureId: string) => void;
}

/** Head of a feature's frame: its name folds the frame, its summary says how far it is and who needs the master. */
export function FeatureHeader({ feature, agents, isCollapsed, onToggle }: FeatureHeaderProps): ReactElement {
  const messages = useMessages();
  const progress = featureProgress(agents);
  return (
    // The summary follows the title rather than the far edge: a wide frame would push it out of sight.
    // On a small screen it wraps under the title instead of squeezing it; the canvas keeps one line of fixed height.
    <div className="flex min-h-[52px] min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 md:h-[52px] md:flex-nowrap md:py-0">
      <button
        type="button"
        aria-expanded={!isCollapsed}
        onClick={() => onToggle(feature.id)}
        className="flex min-h-10 min-w-0 max-w-full items-center gap-2 rounded-[10px] px-2 text-left transition-colors hover:bg-secondary"
      >
        <span className={cn('flex-none text-subtle transition-transform', isCollapsed && '-rotate-90')}>
          <StrokeIcon size={14} strokeWidth={1.4}>
            <path d="M3.5 5.5 7 9l3.5-3.5" />
          </StrokeIcon>
        </span>
        <span className="min-w-0 break-words text-sm font-semibold md:truncate">{feature.title}</span>
        {feature.epicRef !== null && <span className="flex-none font-mono text-xs text-subtle">{feature.epicRef}</span>}
      </button>
      <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 px-2 text-xs md:px-0">
        <span aria-hidden="true" className="flex items-center gap-1">
          {agents.map((agent) => (
            <span key={agent.id} className={cn('size-[7px] rounded-full', STATUS_TONE[agent.status].dot)} />
          ))}
        </span>
        <span className="text-muted-foreground">{messages.feature.progress(progress.done, progress.total)}</span>
        {progress.waiting > 0 && <span className={STATUS_TONE.waiting.text}>{messages.feature.waiting(progress.waiting)}</span>}
        {progress.blocked > 0 && <span className={STATUS_TONE.blocked.text}>{messages.feature.blocked(progress.blocked)}</span>}
      </div>
    </div>
  );
}
