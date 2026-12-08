"use client";

import { Component, type ReactNode } from "react";

/**
 * Keeps a fault in one part of the page from taking down the rest. On the buyer page this
 * matters: if the transcript fails, the app call beside it must carry on.
 */
export class Contained extends Component<{ children: ReactNode; label: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(`${this.props.label} failed:`, error);
  }

  render() {
    if (this.state.failed) {
      return (
        <p role="status" className="rounded-xl border border-line bg-neutral px-4 py-3 text-muted">
          {this.props.label} could not be shown. The call itself is not affected; reload the page after it ends.
        </p>
      );
    }
    return this.props.children;
  }
}
