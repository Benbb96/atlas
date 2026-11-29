// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Component, type ErrorInfo, type ReactElement, type ReactNode } from 'react';
import { useMessages } from '@/hooks/use-messages';
import { Button } from '@/components/ui/button';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasFailed: boolean;
}

/** Without it, a single render that throws unmounts the whole tree and leaves the window blank. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasFailed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasFailed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.hasFailed ? <RenderFailure /> : this.props.children;
  }
}

/** A function component so the notice follows the language through `useMessages`. */
function RenderFailure(): ReactElement {
  const messages = useMessages();
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="grid max-w-md justify-items-center gap-3 text-center">
        <p role="alert" className="text-sm text-destructive">
          {messages.crash.message}
        </p>
        <Button onClick={() => window.location.reload()}>{messages.crash.reload}</Button>
      </div>
    </main>
  );
}
