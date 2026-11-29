// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, type ReactElement, type ReactNode } from 'react';
import type { Language } from '@/lib/contract';
import { setLanguage } from '@/lib/api-client';
import { currentLanguage, messagesFor, showLanguage } from '@/lib/i18n';
import { applyTheme, type Theme } from '@/lib/theme';
import { useLanguage, useMessages } from '@/hooks/use-messages';
import { useTheme } from '@/hooks/use-theme';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

const LANGUAGES: readonly Language[] = ['fr', 'en'];
const THEMES: readonly Theme[] = ['light', 'dark'];

const SEGMENTS = 'rounded-lg bg-secondary p-0.5';
const SEGMENT =
  'h-7 rounded-md px-3 text-[13px] font-medium text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm dark:data-[state=on]:bg-input/60';

function chooseLanguage(language: Language): void {
  const previous = currentLanguage();
  showLanguage(language);
  // The daemon pushes its snapshot once it has the new language; if it refuses, the old one comes back.
  setLanguage(language).catch(() => showLanguage(previous));
}

interface SettingRowProps {
  label: string;
  hint: string;
  children: (labelId: string) => ReactNode;
}

/** A setting: its name and what it changes on the left, its control on the right. */
function SettingRow({ label, hint, children }: SettingRowProps): ReactElement {
  const labelId = useId();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span id={labelId} className="text-[13px] font-medium">
          {label}
        </span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </div>
      {children(labelId)}
    </div>
  );
}

interface SettingsGeneralProps {
  /** The version the daemon gave: null until it answers, undefined when it could not. */
  version: string | null | undefined;
}

export function SettingsGeneral({ version }: SettingsGeneralProps): ReactElement {
  const text = useMessages().settings.general;
  const language = useLanguage();
  const theme = useTheme();
  return (
    <div className="flex flex-col divide-y divide-line px-6 py-2">
      <SettingRow label={text.language} hint={text.languageHint}>
        {(labelId) => (
          <ToggleGroup
            type="single"
            value={language}
            onValueChange={(value) => {
              // A click on the language in use would leave none picked: nothing changes.
              if (value === 'fr' || value === 'en') chooseLanguage(value);
            }}
            aria-labelledby={labelId}
            className={SEGMENTS}
          >
            {LANGUAGES.map((option) => (
              // Each language is named in its own words, so that the master finds his own.
              <ToggleGroupItem key={option} value={option} lang={option} className={SEGMENT}>
                {messagesFor(option).language.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </SettingRow>
      <SettingRow label={text.theme} hint={text.themeHint}>
        {(labelId) => (
          <ToggleGroup
            type="single"
            value={theme}
            onValueChange={(value) => {
              if (value === 'light' || value === 'dark') applyTheme(value);
            }}
            aria-labelledby={labelId}
            className={SEGMENTS}
          >
            {THEMES.map((option) => (
              <ToggleGroupItem key={option} value={option} className={SEGMENT}>
                {text[option]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </SettingRow>
      <SettingRow label={text.version} hint={text.versionHint}>
        {() => (
          <span className="font-mono text-[13px] text-subtle">
            {version === undefined ? text.unknownVersion : version === null ? '...' : `Atlas ${version}`}
          </span>
        )}
      </SettingRow>
    </div>
  );
}
