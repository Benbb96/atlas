// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactElement } from 'react';
import { Tooltip } from 'radix-ui';
import { useMessages } from '@/hooks/use-messages';
import { StrokeIcon } from './StrokeIcon';

/** A cup of coffee while `caffeinate` keeps the machine awake; hovered or focused, it says why. */
export function KeepAwakeIndicator(): ReactElement {
  const messages = useMessages();
  return (
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <span
            role="img"
            tabIndex={0}
            aria-label={`${messages.board.keepingAwake}. ${messages.board.keepingAwakeHint}`}
            data-keeping-awake
            className="flex size-7 flex-none items-center justify-center rounded-md text-subtle outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <StrokeIcon size={16} strokeWidth={1.4} strokeLinecap="round">
              <path d="M3 6.5h8v3.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z" />
              <path d="M11 7.5h0.75a1.75 1.75 0 0 1 0 3.5H10.6" />
              <path d="M5.5 2.25c-.5.6.5 1.15 0 1.75 M8.5 2.25c-.5.6.5 1.15 0 1.75" />
            </StrokeIcon>
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side="bottom"
            sideOffset={6}
            collisionPadding={12}
            className="z-50 max-w-64 rounded-md bg-foreground px-2.5 py-1.5 text-xs leading-[18px] text-background animate-in fade-in duration-100 motion-reduce:animate-none"
          >
            <span className="font-medium">{messages.board.keepingAwake}</span>
            <br />
            {messages.board.keepingAwakeHint}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
