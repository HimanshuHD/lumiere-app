import { supabase } from './client';

export async function listFeaturedPickOptions(search: string) {
  const { data, error } = await supabase.rpc('list_discover_featured_pick_options', { p_search: search });
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap(row => row.id ? [{
    id: row.id,
    title: row.title ?? 'Unavailable pick',
    author: row.author,
    coverUrl: row.cover_url,
    coverStoragePath: row.cover_storage_path,
    position: row.pick_position,
    eligible: row.eligible === true,
  }] : []);
}

export class FeaturedPicksPublishError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export async function saveFeaturedPicks(before: string[], picks: string[]) {
  const { error } = await supabase.rpc('set_discover_featured_picks', { p_expected_ids: before, p_document_ids: picks });
  if (error) throw new FeaturedPicksPublishError(error.message, error.code);
}
