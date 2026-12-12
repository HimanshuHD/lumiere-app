import { useCallback, useEffect, useRef, useState } from 'react';
import { readCatalogImportAllowance } from '@/app/document-operations';

type Allowance = Awaited<ReturnType<typeof readCatalogImportAllowance>>;

export function useCatalogImportAllowance() {
  const [allowance, setAllowance] = useState<Allowance | 'unavailable' | null>(null);
  const [quotaExhausted, setQuotaExhausted] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const refreshAllowance = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setAllowance(null);

    void readCatalogImportAllowance(controller.signal).then(
      value => {
        if (controller.signal.aborted) return;
        setAllowance(value);
        setQuotaExhausted(value.remaining === 0);
      },
      () => { if (!controller.signal.aborted) setAllowance('unavailable'); },
    );
  }, []);

  const allowanceUnavailable = allowance === 'unavailable';
  const allowanceText = allowance === null ? 'Checking import allowance…'
    : allowance === 'unavailable' ? 'Import allowance unavailable'
      : `${allowance.imported} imported · ${allowance.remaining} of ${allowance.limit} left`;

  const allowanceRetryAt = allowance && allowance !== 'unavailable' ? allowance.retryAt : null;
  return { allowanceText, allowanceUnavailable, allowanceRetryAt, quotaExhausted, refreshAllowance };
}
