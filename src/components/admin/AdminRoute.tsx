import type { ReactNode } from 'react';
import { useAuth } from '@/features/auth';
import { QueryNotice } from '@/shared/ui';
import { AdminLayout } from './AdminLayout';

export function AdminRoute({ children, allowModerator = false }: { children: ReactNode; allowModerator?: boolean }) {
  const { catalogRole, refreshCatalogRole } = useAuth();
  if (catalogRole === 'checking') return <p role="status" className="px-4 py-24 text-center">Checking administrator access…</p>;
  if (catalogRole === 'unavailable') {
    return <QueryNotice error="The permission check failed." retry={refreshCatalogRole}
      label={allowModerator ? 'catalog access' : 'administrator access'} />;
  }
  if (catalogRole === 'admin' || (allowModerator && catalogRole === 'catalog_moderator')) return children;
  return <AdminLayout title={allowModerator ? 'Catalog access required' : 'Administrator access required'}
    description={allowModerator ? 'This page is available to administrators and catalog moderators.'
      : 'This page is available to administrators.'} back="library">{null}</AdminLayout>;
}
