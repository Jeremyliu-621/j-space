import { useEffect, useState } from 'react';

/**
 * Result of a promise, or null until it settles; rejections throw during
 * render so an ErrorBoundary catches them. `load` must be a stable function.
 *
 * For things that are nearly ready when the component mounts. Suspense delays
 * showing late content by up to 300 ms to avoid flicker, which here would be
 * most of the wait.
 */
export function useLoaded<T>(load: () => Promise<T>): T | null {
  const [state, setState] = useState<{ value: T } | { error: unknown } | null>(null);
  useEffect(() => {
    let live = true;
    load().then(
      (value) => live && setState({ value }),
      (error: unknown) => live && setState({ error }),
    );
    return () => {
      live = false;
    };
  }, [load]);
  if (state && 'error' in state) throw state.error;
  return state?.value ?? null;
}
