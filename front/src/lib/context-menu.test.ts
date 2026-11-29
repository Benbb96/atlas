// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { contextMenuActions, readContextMenuTarget, registerTextSurface } from './context-menu';

afterEach(() => {
  document.body.innerHTML = '';
  window.getSelection()?.removeAllRanges();
});

function mount<T extends HTMLElement>(html: string, selector: string): T {
  document.body.innerHTML = html;
  const element = document.querySelector<T>(selector);
  if (element === null) throw new Error(`No ${selector}`);
  return element;
}

function actionsOn(element: Element): string[][] {
  return contextMenuActions(readContextMenuTarget(element));
}

describe('contextMenuActions', () => {
  it('offers nothing on plain page content without a selection', () => {
    expect(actionsOn(mount('<p>Bonjour</p>', 'p'))).toEqual([]);
  });

  it('offers to copy a selection of the page', () => {
    const paragraph = mount('<p>Bonjour</p>', 'p');
    window.getSelection()?.selectAllChildren(paragraph);
    expect(actionsOn(paragraph)).toEqual([['copy']]);
  });

  it('offers the editing actions on a field, with the text it had selected', () => {
    const textarea = mount<HTMLTextAreaElement>('<textarea>une ligne</textarea>', 'textarea');
    textarea.setSelectionRange(0, 3);
    const target = readContextMenuTarget(textarea);
    expect(target.selectedText).toBe('une');
    expect(contextMenuActions(target)).toEqual([['cut', 'copy', 'paste'], ['selectAll']]);
  });

  it('offers only to paste and select in a field with nothing selected', () => {
    expect(actionsOn(mount('<input type="text" value="x" />', 'input'))).toEqual([['paste'], ['selectAll']]);
  });

  it('never cuts or pastes in a read-only field', () => {
    const input = mount<HTMLInputElement>('<input readonly value="abc" />', 'input');
    input.setSelectionRange(0, 2);
    expect(actionsOn(input)).toEqual([['copy'], ['selectAll']]);
  });

  it('never copies out of a password field', () => {
    const input = mount<HTMLInputElement>('<input type="password" value="secret" />', 'input');
    input.setSelectionRange(0, 6);
    expect(actionsOn(input)).toEqual([['paste'], ['selectAll']]);
  });

  it('leaves a checkbox to the page: it holds no text', () => {
    expect(actionsOn(mount('<input type="checkbox" />', 'input'))).toEqual([]);
  });

  it('offers the link actions on a link, before the text ones', () => {
    const link = mount('<a href="https://example.test/mr/1"><span>MR</span></a>', 'span');
    window.getSelection()?.selectAllChildren(link);
    expect(actionsOn(link)).toEqual([['openLink', 'copyLink'], ['copy']]);
  });

  it('reads a registered surface, even through a textarea of its own', () => {
    const helper = mount('<div id="terminal"><textarea></textarea></div>', 'textarea');
    const container = document.getElementById('terminal');
    if (container === null) throw new Error('No terminal');
    let selection = '';
    const unregister = registerTextSurface(container, { selectedText: () => selection, paste: () => {}, selectAll: () => {} });
    expect(actionsOn(helper)).toEqual([['paste'], ['selectAll']]);
    selection = 'ls -la';
    expect(readContextMenuTarget(helper).selectedText).toBe('ls -la');
    expect(actionsOn(helper)).toEqual([['copy', 'paste'], ['selectAll']]);
    unregister();
    expect(readContextMenuTarget(helper).surface).toBeNull();
  });
});
