import { useEffect, useState } from 'react';
import { listBookCategories, saveBookCategory, type BookCategory } from '@/app/document-operations';
import { QueryNotice } from '@/shared/ui';
import { AdminLayout } from './admin/AdminLayout';
import { BookCategoryRequests } from './BookCategoryRequests';

const field = 'rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800';
const button = 'rounded-lg border border-stone-200 px-3 py-2 text-sm hover:bg-stone-100 disabled:opacity-50';
const empty = { label: '', sortOrder: 100, active: true };

export function BookCategoriesAdmin() {
  const [categories, setCategories] = useState<BookCategory[] | null>(null);
  const [form, setForm] = useState<{ id?: string; label: string; sortOrder: number; active: boolean }>(empty);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let current = true;
    void listBookCategories(true).then(rows => {
      if (current) setCategories(rows);
    }, failure => {
      if (current) setLoadError(failure instanceof Error ? failure.message : 'Try again.');
    });
    return () => { current = false; };
  }, [version]);

  function reload() {
    setLoadError('');
    setCategories(null);
    setVersion(n => n + 1);
  }

  async function save() {
    setError('');
    setFeedback('');
    setSaving(true);
    try {
      await saveBookCategory(form);
      setForm(empty);
      reload();
      setFeedback('Category saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the category.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminLayout title="Book Categories" description="Manage the category list and review reader requests.">
      <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-4" aria-labelledby="book-categories-heading">
        <h2 id="book-categories-heading" className="text-lg font-semibold text-stone-800">Category maintenance</h2>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {feedback && <p role="status" className="text-sm">{feedback}</p>}
        <QueryNotice error={loadError} loading={!categories} retry={reload} label="categories" />
        {categories?.length === 0 && <p className="text-sm text-stone-600">No categories found.</p>}
        {!!categories?.length && (
          <ul className="max-h-60 divide-y divide-stone-200 overflow-y-auto">
            {categories.map(category => (
              <li key={category.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 break-words">{category.label}{category.slug === 'others' ? ' · Fallback' : category.active ? '' : ' · Inactive'}</span>
                {category.slug !== 'others' && (
                  <button type="button" className={button} disabled={saving} aria-label={`Edit ${category.label}`}
                    onClick={() => { setForm(category); setFeedback(''); }}>Edit</button>
                )}
              </li>
            ))}
          </ul>
        )}
        <form className="flex flex-wrap items-end gap-2 border-t border-stone-200 pt-3" onSubmit={event => {
          event.preventDefault();
          void save();
        }}>
          <label className="flex min-w-0 max-w-full flex-col text-sm">Category name
            <input className={`${field} w-full`} required maxLength={60} value={form.label}
              onChange={event => setForm(value => ({ ...value, label: event.target.value }))} />
          </label>
          <label className="flex flex-col text-sm">Display order
            <input className={`${field} w-24`} type="number" min={0} max={10000} required value={form.sortOrder}
              onChange={event => setForm(value => ({ ...value, sortOrder: event.target.valueAsNumber }))} />
          </label>
          {form.id && (
            <label className="flex items-center gap-2 py-2 text-sm">
              <input type="checkbox" checked={form.active} onChange={event => setForm(value => ({ ...value, active: event.target.checked }))} />
              Active
            </label>
          )}
          <button className={button} disabled={saving || !form.label.trim() || !Number.isInteger(form.sortOrder)}>
            {form.id ? 'Save category' : 'Add category'}
          </button>
          {form.id && <button className={button} type="button" disabled={saving} onClick={() => setForm(empty)}>Cancel edit</button>}
        </form>
        {form.id && !form.active && <p className="text-sm text-stone-600">Books in this category will move to Others.</p>}
        <BookCategoryRequests admin onReviewed={reload} />
      </section>
    </AdminLayout>
  );
}
