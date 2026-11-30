import type { CatalogRole } from '../domain/auth.ts';

export function parseCatalogRole(value: unknown): CatalogRole {
  return value === 'admin' || value === 'catalog_moderator' ? value : 'user';
}
