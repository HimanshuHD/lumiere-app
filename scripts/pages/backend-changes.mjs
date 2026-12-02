export function hasBackendChanges(paths) {
  return paths.some(path =>
    path === 'supabase/config.toml' ||
    (path.startsWith('supabase/migrations/') && path.endsWith('.sql')) ||
    (path.startsWith('supabase/functions/') && !/\.mdx?$/i.test(path))
  );
}
