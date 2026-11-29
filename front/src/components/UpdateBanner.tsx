// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentProps, ReactElement } from 'react';
import { installPercent, type AvailableUpdate, type UpdateState } from '@/lib/update';
import { useMessages } from '@/hooks/use-messages';

interface UpdateBannerProps extends ComponentProps<'button'> {
  update: UpdateState;
  available: AvailableUpdate;
}

/** The new version in the header; a click opens the settings, where it is installed. */
export function UpdateBanner({ update, available, ...trigger }: UpdateBannerProps): ReactElement {
  const text = useMessages().update;
  const isInstalling = update.phase === 'installing';
  const percent = installPercent(update.progress);
  return (
    <button
      type="button"
      data-update-banner
      title={text.banner(`Atlas ${available.version}`)}
      {...trigger}
      className={`flex h-8 min-w-0 items-center gap-2 rounded-full border border-working/25 bg-working/8 pl-3 text-[13px] text-foreground transition-colors hover:bg-working/14 ${isInstalling ? 'pr-3' : 'pr-1'}`}
    >
      <span aria-hidden className={`size-1.5 flex-none rounded-full bg-working ${isInstalling ? 'animate-pulse motion-reduce:animate-none' : ''}`} />
      <span className="truncate">
        {!isInstalling ? text.banner(available.version) : percent === 100 ? text.restarting : text.downloading(percent)}
      </span>
      {!isInstalling && (
        <span className="flex-none rounded-full bg-working px-2.5 py-0.5 text-xs font-medium text-primary-foreground">{text.bannerAction}</span>
      )}
    </button>
  );
}
