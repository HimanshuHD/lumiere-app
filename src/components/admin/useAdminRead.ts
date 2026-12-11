import { useEffect, useState } from 'react';
import { AdminWorkspaceReadError } from '@/app/admin-operations';
import { useAuth } from '@/features/auth';

export function useAdminRead<T>(read: () => Promise<T>, refreshOnError = false) {
  const { refreshCatalogRole } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    read: typeof read; attempt: number; data?: T; error?: string;
  }>();

  useEffect(() => {
    let active = true;
    void read().then(
      data => { if (active) setResult({ read, attempt, data }); },
      error => {
        if (!active) return;
        if (refreshOnError || (error instanceof AdminWorkspaceReadError && error.code === '42501')) {
          void refreshCatalogRole();
        }
        setResult({ read, attempt, error: 'Check your access or try again.' });
      },
    );
    return () => { active = false; };
  }, [read, attempt, refreshCatalogRole, refreshOnError]);

  const current = result?.read === read && result.attempt === attempt ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: !current,
    retry: () => setAttempt(value => value + 1),
  };
}
