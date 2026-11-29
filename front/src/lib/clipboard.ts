// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke, isTauri } from '@tauri-apps/api/core';

/** Copies `text`; rejects when the clipboard is out of reach (no secure context, old webview). */
export function writeClipboardText(text: string): Promise<void> {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  return clipboard === undefined ? Promise.reject(new Error('No clipboard')) : clipboard.writeText(text);
}

/**
 * The text on the clipboard. In the shell it is read natively: WebKit answers `readText` with a
 * "Paste" bubble of its own the master would have to click a second time.
 */
export function readClipboardText(): Promise<string> {
  if (isTauri()) return invoke<string>('plugin:clipboard-manager|read_text');
  const clipboard = navigator.clipboard as Clipboard | undefined;
  return clipboard === undefined ? Promise.reject(new Error('No clipboard')) : clipboard.readText();
}
