// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AgentView, FeatureView } from '@/lib/contract';

/** The board has one row per agent, oldest first. */
export function orderRows(agents: readonly AgentView[]): AgentView[] {
  return agents.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Rows drawn together: the agents of one feature, or the agents of none. */
export interface BoardGroup {
  feature: FeatureView | null;
  agents: AgentView[];
}

/**
 * Features first, in the order of their oldest agent, each with its agents oldest first; the
 * agents of no feature come after them, so a large piece of work never splits the loose ones.
 */
export function groupRows(agents: readonly AgentView[]): BoardGroup[] {
  const features = new Map<string, BoardGroup>();
  const loose: AgentView[] = [];
  for (const agent of orderRows(agents)) {
    if (agent.feature === null) {
      loose.push(agent);
      continue;
    }
    const group = features.get(agent.feature.id);
    if (group === undefined) {
      features.set(agent.feature.id, { feature: agent.feature, agents: [agent] });
    } else {
      group.agents.push(agent);
    }
  }
  const groups = [...features.values()];
  if (loose.length > 0) groups.push({ feature: null, agents: loose });
  return groups;
}

export interface FeatureProgress {
  done: number;
  total: number;
  waiting: number;
  blocked: number;
}

/** What a feature's header sums up: how far it is, and who needs the master. */
export function featureProgress(agents: readonly AgentView[]): FeatureProgress {
  const count = (status: AgentView['status']): number => agents.filter((agent) => agent.status === status).length;
  return { done: count('done'), total: agents.length, waiting: count('waiting'), blocked: count('blocked') };
}
