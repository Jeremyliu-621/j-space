import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** Names the part of the page in the console message. */
  name: string;
}

/**
 * Contains a crash to one decorative part of the page. Without it, a single
 * failed model download or a missing WebGL context unmounts the whole site.
 */
export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(`[${this.props.name}] failed to render, skipping it`, error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
