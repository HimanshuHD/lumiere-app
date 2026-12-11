const control = 'min-h-11 rounded-lg border border-stone-200 bg-white px-3 text-sm hover:bg-stone-100 disabled:opacity-60';

export function Pagination({ name, page, previous, next }: {
  name: string; page: number; previous: () => void; next?: () => void;
}) {
  return <nav aria-label={name} className="mt-4 flex flex-wrap items-center gap-2">
    <button type="button" className={control} onClick={previous} disabled={page === 1}>Previous</button>
    <span className="px-1 text-sm text-stone-600" role="status">Page {page}</span>
    <button type="button" className={control} onClick={next} disabled={!next}>Next</button>
  </nav>;
}
