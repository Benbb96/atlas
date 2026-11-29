// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, useCallback, useMemo, useState, type ReactElement } from 'react';
import type { AgentView, Snapshot } from '@/lib/contract';
import { groupRows } from '@/lib/board';
import type { FilterKey } from '@/lib/filters';
import { useMessages } from '@/hooks/use-messages';
import { useMediaQuery } from '@/hooks/use-media-query';
import { BoardCanvas } from './BoardCanvas';
import { BoardRow } from './BoardRow';
import { FeatureHeader } from './FeatureHeader';

interface BoardProps {
  snapshot: Snapshot;
  filter: FilterKey;
  now: number;
  onOpenAgent: (agentId: string) => void;
}

/** Features folded by the master: opening an agent unmounts the board, coming back keeps them folded. */
let savedCollapsedFeatureIds: ReadonlySet<string> = new Set();

export function Board({ snapshot, filter, now, onOpenAgent }: BoardProps): ReactElement {
  const messages = useMessages();
  const isWide = useMediaQuery('(min-width: 768px)');
  const groups = useMemo(() => groupRows(snapshot.agents), [snapshot.agents]);
  const [collapsedFeatureIds, setCollapsedFeatureIds] = useState(savedCollapsedFeatureIds);
  const toggleFeature = useCallback((featureId: string): void => {
    setCollapsedFeatureIds((current) => {
      const next = new Set(current);
      if (!next.delete(featureId)) next.add(featureId);
      savedCollapsedFeatureIds = next;
      return next;
    });
  }, []);

  if (isWide) {
    return (
      <main className="min-w-0 flex-1 md:h-[calc(100dvh-3.5rem)] md:flex-none lg:h-auto lg:min-h-0 lg:flex-1">
        <BoardCanvas
          groups={groups}
          collapsedFeatureIds={collapsedFeatureIds}
          filter={filter}
          now={now}
          onOpenAgent={onOpenAgent}
          onToggleFeature={toggleFeature}
        />
      </main>
    );
  }

  const rows = (agents: readonly AgentView[]): ReactElement[] =>
    agents.map((agent) => <BoardRow key={agent.id} agent={agent} filter={filter} now={now} onOpenAgent={onOpenAgent} />);
  return (
    <main className="board-dots min-w-0 flex-1 px-4 pb-8 pt-6">
      <div className="flex flex-col gap-6">
        {groups.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{messages.board.empty}</p>
        ) : (
          groups.map((group) => {
            if (group.feature === null) return <Fragment key="loose">{rows(group.agents)}</Fragment>;
            const isCollapsed = collapsedFeatureIds.has(group.feature.id);
            return (
              <section
                key={group.feature.id}
                aria-label={messages.feature.label(group.feature.title)}
                className="-mx-2 flex flex-col gap-6 rounded-[16px] border bg-background/60 pb-2"
              >
                <FeatureHeader feature={group.feature} agents={group.agents} isCollapsed={isCollapsed} onToggle={toggleFeature} />
                {!isCollapsed && <div className="flex flex-col gap-6 px-2">{rows(group.agents)}</div>}
              </section>
            );
          })
        )}
      </div>
    </main>
  );
}
