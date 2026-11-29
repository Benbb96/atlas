// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Text the DOM selection does not see, such as the terminal's, offered to the context menu. */
export interface TextSurface {
  selectedText: () => string;
  paste: (text: string) => void;
  selectAll: () => void;
}

const surfaces = new WeakMap<Element, TextSurface>();

/** Makes `element` and what it holds a text surface for the context menu; returns what removes it. */
export function registerTextSurface(element: Element, surface: TextSurface): () => void {
  surfaces.set(element, surface);
  return () => {
    surfaces.delete(element);
  };
}

/** The input types that hold free text; a checkbox or a date has nothing to cut or paste. */
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'password', 'number']);

type TextControl = HTMLInputElement | HTMLTextAreaElement;

interface FieldState {
  selectedText: string;
  isEditable: boolean;
  isSecret: boolean;
}

/** A text field right-clicked, with the selection it held then, so an action can put it back. */
export type ContextMenuField =
  | (FieldState & { kind: 'control'; element: TextControl; start: number; end: number })
  | (FieldState & { kind: 'editable'; element: HTMLElement; range: Range | null });

/** What was right-clicked, read at that moment: the menu takes the focus, and the selection may go with it. */
export interface ContextMenuTarget {
  field: ContextMenuField | null;
  surface: TextSurface | null;
  selectedText: string;
  link: HTMLAnchorElement | null;
}

export type ContextMenuAction = 'cut' | 'copy' | 'paste' | 'selectAll' | 'openLink' | 'copyLink';

function isTextControl(element: Element): element is TextControl {
  if (element instanceof HTMLTextAreaElement) return true;
  return element instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(element.type);
}

function closestSurface(element: Element): TextSurface | null {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    const surface = surfaces.get(current);
    if (surface !== undefined) return surface;
  }
  return null;
}

function readField(element: Element): ContextMenuField | null {
  if (isTextControl(element)) {
    const start = element.selectionStart ?? 0;
    const end = element.selectionEnd ?? start;
    return {
      kind: 'control',
      element,
      start,
      end,
      selectedText: element.value.slice(start, end),
      isEditable: !element.readOnly && !element.disabled,
      isSecret: element instanceof HTMLInputElement && element.type === 'password',
    };
  }
  const editable = element.closest('[contenteditable]:not([contenteditable="false"])');
  if (!(editable instanceof HTMLElement) || !editable.isContentEditable) return null;
  const selection = window.getSelection();
  const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
  return { kind: 'editable', element: editable, range, selectedText: range?.toString() ?? '', isEditable: true, isSecret: false };
}

export function readContextMenuTarget(target: EventTarget | null): ContextMenuTarget {
  const element = target instanceof Element ? target : null;
  // Before the fields: the terminal answers a right click with a hidden textarea of its own under the pointer.
  const surface = element === null ? null : closestSurface(element);
  const field = element === null || surface !== null ? null : readField(element);
  const selectedText = field?.selectedText ?? surface?.selectedText() ?? window.getSelection()?.toString() ?? '';
  const anchor = element?.closest('a[href]');
  return { field, surface, selectedText, link: anchor instanceof HTMLAnchorElement ? anchor : null };
}

/** Gives the focus back to `field` with the selection it had when it was right-clicked. */
export function restoreField(field: ContextMenuField): void {
  field.element.focus();
  if (field.kind === 'control') {
    field.element.setSelectionRange(field.start, field.end);
    return;
  }
  const selection = window.getSelection();
  if (selection === null || field.range === null) return;
  selection.removeAllRanges();
  selection.addRange(field.range);
}

/**
 * Replaces the selection of the focused field with `text`. Through the editing commands, not by
 * setting the value: the change joins the undo history and React hears its `input` event.
 */
export function insertIntoField(text: string): void {
  // `insertText` with an empty text inserts nothing in WebKit; `delete` removes the selection.
  document.execCommand(text === '' ? 'delete' : 'insertText', false, text);
}

export function selectAllOfField(field: ContextMenuField): void {
  field.element.focus();
  if (field.kind === 'control') {
    field.element.select();
    return;
  }
  window.getSelection()?.selectAllChildren(field.element);
}

/** The actions the menu offers on `target`, in groups a separator splits; empty when there is nothing to offer. */
export function contextMenuActions(target: ContextMenuTarget): ContextMenuAction[][] {
  const hasSelection = target.selectedText !== '';
  const groups: ContextMenuAction[][] = [];
  if (target.link !== null) groups.push(['openLink', 'copyLink']);
  const { field, surface } = target;
  if (field !== null) {
    const canCopy = hasSelection && !field.isSecret;
    const edit: ContextMenuAction[] = [];
    if (canCopy && field.isEditable) edit.push('cut');
    if (canCopy) edit.push('copy');
    if (field.isEditable) edit.push('paste');
    if (edit.length > 0) groups.push(edit);
    groups.push(['selectAll']);
  } else if (surface !== null) {
    groups.push(hasSelection ? ['copy', 'paste'] : ['paste'], ['selectAll']);
  } else if (hasSelection) {
    groups.push(['copy']);
  }
  return groups;
}
