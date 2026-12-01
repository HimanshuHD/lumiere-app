import { supabase } from './client';
import { publicConfig } from '@/shared/config';
import { parseCatalogFeed, parseCatalogSourceStatuses } from '@/domain/catalog';

async function requestCatalog(
  params: Record<string, string>,
  challenge: () => Promise<string>,
  signal?: AbortSignal,
): Promise<unknown> {
  const endpoint = new URL('/functions/v1/opds-fetch', publicConfig.supabaseUrl);
  endpoint.search = new URLSearchParams(params).toString();
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error('Could not verify the sign-in session.');

  const headers: Record<string, string> = { apikey: publicConfig.supabaseAnonKey };
  if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  else headers['X-Turnstile-Token'] = await challenge();

  const response = await fetch(endpoint, { headers, signal });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || body.message || `Failed to load catalog (${response.status})`);
  }
  return response.json();
}

export async function fetchCatalogFeed(url: string, challenge: () => Promise<string>, signal?: AbortSignal) {
  return parseCatalogFeed(await requestCatalog({ url }, challenge, signal));
}

export async function fetchCatalogSources(challenge: () => Promise<string>, signal?: AbortSignal) {
  return parseCatalogSourceStatuses(await requestCatalog({ sources: '1' }, challenge, signal));
}
