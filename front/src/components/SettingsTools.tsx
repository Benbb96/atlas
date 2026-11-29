// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactElement } from 'react';
import { cn } from 'cn';
import type { ToolId, ToolState, ToolView } from '@/lib/contract';
import { useMessages } from '@/hooks/use-messages';
import { Button } from '@/components/ui/button';

/** Where the check of the machine stands; the last answer stays shown while a new check runs. */
export interface ToolsCheck {
  state: 'checking' | 'done' | 'failed';
  tools: ToolView[] | null;
}

const STATE_DOT: Record<ToolState, string> = {
  ready: 'bg-pipeline-success',
  'signed-out': 'bg-waiting',
  unavailable: 'bg-blocked',
  unsupported: 'border border-muted-foreground bg-transparent',
};

const LOGIN_COMMAND: Partial<Record<ToolId, string>> = { gh: 'gh auth login', glab: 'glab auth login' };

function ToolRow({ tool }: { tool: ToolView }): ReactElement {
  const text = useMessages().settings.tools;
  const stateLabel = tool.state === 'ready' ? text.ready[tool.id] : text.state[tool.state];
  const login = LOGIN_COMMAND[tool.id];
  const hint =
    tool.state === 'ready' ? null : tool.state === 'signed-out' && login !== undefined ? text.login(login) : text.install[tool.id];
  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-[13px] font-medium">{text.name[tool.id]}</span>
        <span className="flex flex-none items-center gap-1.5 text-xs font-medium text-subtle">
          <span aria-hidden className={cn('size-2 flex-none rounded-full', STATE_DOT[tool.state])} />
          {stateLabel}
        </span>
      </div>
      <p className="m-0 text-xs text-muted-foreground">{text.purpose[tool.id]}</p>
      {tool.detail !== null && (
        <p title={tool.detail} className="m-0 truncate font-mono text-[11px] text-muted-foreground">
          {tool.detail}
        </p>
      )}
      {hint !== null && <p className="m-0 text-xs text-subtle">{hint}</p>}
    </li>
  );
}

interface SettingsToolsProps {
  check: ToolsCheck;
  onCheck: () => void;
}

/** The tools of the machine Atlas relies on, as the daemon found them. */
export function SettingsTools({ check, onCheck }: SettingsToolsProps): ReactElement {
  const text = useMessages().settings.tools;
  const isChecking = check.state === 'checking';
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-4 border-b border-line px-6 py-3">
        <p className="m-0 text-xs text-muted-foreground">{text.hint}</p>
        <Button variant="outline" size="sm" onClick={() => !isChecking && onCheck()} aria-disabled={isChecking || undefined} className="flex-none text-xs">
          {isChecking ? text.checking : text.check}
        </Button>
      </div>
      {check.state === 'failed' && (
        <p role="alert" className="m-0 px-6 pt-3 text-xs text-blocked-text">
          {text.failed}
        </p>
      )}
      {check.tools === null && isChecking && <p className="m-0 px-6 py-3 text-xs text-muted-foreground">{text.checking}</p>}
      <ul aria-busy={isChecking || undefined} className={cn('m-0 list-none divide-y divide-line px-6 pb-4', isChecking && 'opacity-60')}>
        {(check.tools ?? []).map((tool) => (
          <ToolRow key={tool.id} tool={tool} />
        ))}
      </ul>
    </div>
  );
}
