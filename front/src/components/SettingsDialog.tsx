// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState, type ReactElement } from 'react';
import { cn } from 'cn';
import { refusalOf, setBrickEnabled } from '@/lib/api-client';
import { useBricks } from '@/hooks/use-bricks';
import { useMessages } from '@/hooks/use-messages';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { StrokeIcon } from './StrokeIcon';

/** The settings of the factory, opened from the header: for now, the bricks in service. */
export function SettingsDialog(): ReactElement {
  const messages = useMessages();
  const text = messages.settings;
  const bricks = useBricks();
  /** The refusal of the last change, on the row of the brick it was about. */
  const [failure, setFailure] = useState<{ brickId: string; text: string } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const sorted = [...bricks].sort((left, right) => left.name.localeCompare(right.name, messages.locale));

  const toggle = (brickId: string, isEnabled: boolean): void => {
    // A second change while one runs is ignored, not disabled: the switch keeps the focus.
    if (pendingId !== null) return;
    setFailure(null);
    setPendingId(brickId);
    setBrickEnabled(brickId, isEnabled)
      // The snapshot the daemon sends after the change moves the switch.
      .catch((cause: unknown) => setFailure({ brickId, text: refusalOf(cause) ?? text.failed }))
      .finally(() => setPendingId(null));
  };

  return (
    <Dialog onOpenChange={() => setFailure(null)}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={text.open}
          title={text.open}
          className="flex size-10 flex-none items-center justify-center rounded-full text-subtle transition-colors hover:bg-secondary hover:text-foreground"
        >
          <StrokeIcon size={14} strokeWidth={1.4} strokeLinecap="round">
            <path d="M2 4h6M11 4h1M2 10h1M6 10h6" />
            <circle cx="9.5" cy="4" r="1.5" />
            <circle cx="4.5" cy="10" r="1.5" />
          </StrokeIcon>
        </button>
      </DialogTrigger>
      {/* The close button of the dialog is drawn here: the one shadcn ships only speaks English. */}
      <DialogContent showCloseButton={false} className="flex max-h-[min(640px,85dvh)] flex-col gap-0 p-0 sm:max-w-[560px]">
        <DialogHeader className="flex-row items-start justify-between gap-4 border-b border-line px-6 pb-4 pt-6">
          <div className="flex flex-col gap-2">
            <DialogTitle>{text.title}</DialogTitle>
            <DialogDescription>{text.description}</DialogDescription>
          </div>
          <DialogClose
            aria-label={text.close}
            className="-mr-2 -mt-2 flex size-9 flex-none items-center justify-center rounded-full text-subtle transition-colors hover:bg-secondary hover:text-foreground"
          >
            <StrokeIcon size={14} strokeWidth={1.4} strokeLinecap="round">
              <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" />
            </StrokeIcon>
          </DialogClose>
        </DialogHeader>
        <section aria-labelledby="settings-bricks" className="flex min-h-0 flex-col">
          <div className="border-b border-line px-6 pb-3 pt-4">
            <h3 id="settings-bricks" className="m-0 text-sm font-semibold">
              {text.bricks}
            </h3>
            <p className="m-0 mt-1 text-xs text-muted-foreground">{text.bricksHint}</p>
          </div>
          <ul className="m-0 min-h-0 list-none divide-y divide-line overflow-y-auto px-6 pb-4 pt-0">
            {sorted.map((brick) => {
              const switchId = `brick-${brick.id}`;
              const errorId = `${switchId}-error`;
              const isExpanded = expandedId === brick.id;
              const error = failure?.brickId === brick.id ? failure.text : null;
              return (
                <li key={brick.id} className="flex items-start gap-4 py-3">
                  <div className={cn('flex min-w-0 flex-1 flex-col gap-0.5', brick.isDisabled && 'opacity-60')}>
                    <label htmlFor={switchId} className="flex flex-wrap items-baseline gap-x-2 text-[13px] font-medium">
                      {brick.name}
                      <span className="font-mono text-[11px] font-normal text-muted-foreground">{brick.id}</span>
                      {brick.isWatch && (
                        <span className="rounded-[5px] bg-secondary px-1.5 py-px text-[11px] font-normal leading-4 text-subtle">{text.runByAtlas}</span>
                      )}
                    </label>
                    <p className={cn('m-0 text-xs text-muted-foreground', !isExpanded && 'line-clamp-2')}>{brick.description}</p>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : brick.id)}
                      className="self-start text-xs font-medium text-subtle underline-offset-2 hover:text-foreground hover:underline"
                    >
                      {isExpanded ? text.less : text.more}
                    </button>
                    {error !== null && (
                      <p id={errorId} role="alert" className="m-0 mt-1 text-xs text-blocked-text">
                        {error}
                      </p>
                    )}
                  </div>
                  <Switch
                    id={switchId}
                    checked={!brick.isDisabled}
                    aria-busy={pendingId === brick.id || undefined}
                    aria-describedby={error !== null ? errorId : undefined}
                    onCheckedChange={(isChecked) => toggle(brick.id, isChecked)}
                    className="mt-0.5 data-[state=unchecked]:bg-muted-foreground/45"
                  />
                </li>
              );
            })}
          </ul>
        </section>
      </DialogContent>
    </Dialog>
  );
}
