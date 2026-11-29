// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, useEffect, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { readClipboardText, writeClipboardText } from '@/lib/clipboard';
import {
  contextMenuActions,
  insertIntoField,
  readContextMenuTarget,
  restoreField,
  selectAllOfField,
  type ContextMenuAction,
  type ContextMenuTarget,
} from '@/lib/context-menu';
import { useMessages } from '@/hooks/use-messages';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);

const SHORTCUT_KEYS: Partial<Record<ContextMenuAction, string>> = { cut: 'X', copy: 'C', paste: 'V', selectAll: 'A' };

function shortcutOf(action: ContextMenuAction): string | null {
  const key = SHORTCUT_KEYS[action];
  if (key === undefined) return null;
  return IS_MAC ? `⌘${key}` : `Ctrl+${key}`;
}

/** A failed copy or paste leaves things as they were, as the keyboard shortcut would. */
function ignore(): void {}

/**
 * The context menu of the whole window, in place of the webview's (reload, inspect, back): the
 * text actions where there is text, the link actions on a link, nothing anywhere else.
 */
export function AppContextMenu({ children }: { children: ReactNode }): ReactElement {
  const messages = useMessages();
  const [target, setTarget] = useState<ContextMenuTarget | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  /** Run once the menu has closed: selecting needs the focus back where it was. */
  const afterClose = useRef<(() => void) | null>(null);

  // A shift right-click still opens the webview's menu while developing, for its inspector.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const letThrough = (event: globalThis.MouseEvent): void => {
      if (event.shiftKey) event.stopPropagation();
    };
    window.addEventListener('contextmenu', letThrough, true);
    return () => window.removeEventListener('contextmenu', letThrough, true);
  }, []);

  const open = (event: MouseEvent): void => {
    const next = readContextMenuTarget(event.target);
    if (contextMenuActions(next).length === 0) {
      // Keeps the webview's menu away, and Radix opens nothing on a prevented event.
      event.preventDefault();
      return;
    }
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTarget(next);
  };

  // The clipboard is reached right away, inside the click: WebKit refuses it once the gesture is over.
  const perform = (action: ContextMenuAction, { field, surface, selectedText, link }: ContextMenuTarget): void => {
    switch (action) {
      case 'copy':
        writeClipboardText(selectedText).catch(ignore);
        return;
      case 'cut':
        if (field === null) return;
        writeClipboardText(selectedText).then(() => {
          restoreField(field);
          insertIntoField('');
        }, ignore);
        return;
      case 'paste':
        readClipboardText().then((text) => {
          if (surface !== null) {
            surface.paste(text);
          } else if (field !== null) {
            restoreField(field);
            insertIntoField(text);
          }
        }, ignore);
        return;
      case 'selectAll':
        afterClose.current = () => {
          if (surface !== null) surface.selectAll();
          else if (field !== null) selectAllOfField(field);
        };
        return;
      case 'openLink':
        // Clicked rather than opened here: the link goes where a left click would take it.
        link?.click();
        return;
      case 'copyLink':
        if (link !== null) writeClipboardText(link.href).catch(ignore);
        return;
    }
  };

  const labels: Record<ContextMenuAction, string> = messages.contextMenu;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild onContextMenu={open}>
        <div className="contents">{children}</div>
      </ContextMenuTrigger>
      {target !== null && (
        <ContextMenuContent
          className="min-w-44"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            previousFocus.current?.focus({ preventScroll: true });
            afterClose.current?.();
            afterClose.current = null;
          }}
        >
          {contextMenuActions(target).map((group, index) => (
            <Fragment key={group.join()}>
              {index > 0 && <ContextMenuSeparator />}
              {group.map((action) => {
                const shortcut = shortcutOf(action);
                return (
                  <ContextMenuItem key={action} onSelect={() => perform(action, target)}>
                    {labels[action]}
                    {shortcut !== null && <ContextMenuShortcut>{shortcut}</ContextMenuShortcut>}
                  </ContextMenuItem>
                );
              })}
            </Fragment>
          ))}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}
