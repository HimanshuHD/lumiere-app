import { supabase } from './client';

const states = ['active', 'unlisted', 'blocked'] as const;
export type CatalogEditionState = typeof states[number];

export async function listCatalogEditionStates() {
  const { data, error } = await supabase.rpc('list_catalog_edition_states');
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap(row => {
    const state = states.find(value => value === row.state);
    return row.source_identity && state ? [{ identity: row.source_identity, state, reason: row.reason }] : [];
  });
}

export async function setCatalogEditionState(identity: string, previous: CatalogEditionState, state: CatalogEditionState, reason: string) {
  const { error } = await supabase.rpc('set_catalog_edition_state', {
    p_identity: identity, p_expected_state: previous, p_state: state, p_reason: reason,
  });
  if (error) throw new Error(error.message);
}
