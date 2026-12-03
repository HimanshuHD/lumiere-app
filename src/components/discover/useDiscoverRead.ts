import { useEffect, useState } from 'react';

type ReadState<T> =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'success'; data: T };

export function useDiscoverRead<T>(read: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<ReadState<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal).then(
      data => { if (!controller.signal.aborted) setState({ status: 'success', data }); },
      () => { if (!controller.signal.aborted) setState({ status: 'error' }); },
    );
    return () => controller.abort();
  }, [read, attempt]);
  return {
    state,
    retry() {
      setState({ status: 'loading' });
      setAttempt(value => value + 1);
    },
  };
}
