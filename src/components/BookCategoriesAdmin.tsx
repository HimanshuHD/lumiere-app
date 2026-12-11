import { useEffect, useState } from 'react';
import { listBookCategories, saveBookCategory, type BookCategory } from '@/app/document-operations';
import { Modal, QueryNotice, useToast } from '@/shared/ui';
import { AdminLayout } from './admin/AdminLayout';
import { BookCategoryRequests } from './BookCategoryRequests';

const field = 'rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800';
const button = 'rounded-lg border border-stone-200 px-3 py-2 text-sm hover:bg-stone-100 disabled:opacity-50';
const empty = { label: '', sortOrder: 100, active: true };
const views = [
  { id: 'maintenance', label: 'Category maintenance' },
  { id: 'requests', label: 'Request review' },
] as const;

type CategoryView = (typeof views)[number]['id'];

export function BookCategoriesAdmin() {
  const { showToast } = useToast();
  const [view, setView] = useState<CategoryView>('maintenance');
  const [categories, setCategories] = useState<BookCategory[] | null>(null);
  const [form, setForm] = useState<{ id?: string; label: string; sortOrder: number; active: boolean }>(empty);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [confirmDeactivation, setConfirmDeactivation] = useState(false);
  const [loadError, setLoadError] = useState('');
  const editingCategory = categories?.find(category => category.id === form.id);
  const deactivating = editingCategory?.active === true && !form.active;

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
    setSaving(true);
    try {
      await saveBookCategory(form);
      setConfirmDeactivation(false);
      setForm(empty);
      reload();
      showToast(deactivating ? 'Category deactivated.' : 'Category saved.');
    } catch (failure) {
      showToast(failure instanceof Error ? failure.message : 'Could not save the category.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminLayout title="Book Categories" description="Manage the category list and review reader requests.">
      <div role="tablist" aria-label="Book Categories views" className="mb-4 flex flex-wrap gap-2"
        onKeyDown={event => {
          const key = event.key;
          if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
          event.preventDefault();
          const next = key === 'Home' ? 'maintenance' : key === 'End' ? 'requests'
            : view === 'maintenance' ? 'requests' : 'maintenance';
          setView(next);
          event.currentTarget.querySelector<HTMLButtonElement>(`#category-tab-${next}`)?.focus();
        }}>
        {views.map(item => (
          <button key={item.id} type="button" role="tab" id={`category-tab-${item.id}`}
            aria-controls={`category-panel-${item.id}`} aria-selected={view === item.id}
            tabIndex={view === item.id ? 0 : -1} onClick={() => setView(item.id)}
            className={`min-h-10 rounded-lg border border-stone-200 px-4 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700 ${view === item.id ? 'bg-stone-100 font-semibold text-stone-800' : 'text-stone-700 hover:bg-stone-50'}`}>
            {item.label}
          </button>
        ))}
      </div>
      <section role="tabpanel" id="category-panel-maintenance" aria-labelledby="category-tab-maintenance"
        hidden={view !== 'maintenance'} tabIndex={0} className="space-y-3 rounded-xl border border-stone-200 bg-white p-4">
        <QueryNotice error={loadError} loading={!categories} retry={reload} label="categories" />
        {categories?.length === 0 && <p className="text-sm text-stone-600">No categories found.</p>}
        {!!categories?.length && (
          <ul className="max-h-60 divide-y divide-stone-200 overflow-y-auto">
            {categories.map(category => (
              <li key={category.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 break-words">{category.label}{category.slug === 'others' ? ' · Fallback' : category.active ? ' · Active' : ' · Inactive'}</span>
                {category.slug !== 'others' && (
                  <button type="button" className={button} disabled={saving} aria-label={`Edit ${category.label}`}
                    onClick={() => setForm(category)}>Edit</button>
                )}
              </li>
            ))}
          </ul>
        )}
        <form className="flex flex-wrap items-end gap-2 border-t border-stone-200 pt-3" onSubmit={event => {
          event.preventDefault();
          if (deactivating) setConfirmDeactivation(true);
          else void save();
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
          <button className={button} disabled={saving || !categories || !form.label.trim() || !Number.isInteger(form.sortOrder)}>
            {form.id ? 'Save category' : 'Add category'}
          </button>
          {form.id && <button className={button} type="button" disabled={saving} onClick={() => setForm(empty)}>Cancel edit</button>}
        </form>
        {deactivating && <p className="text-sm text-stone-600">Saving moves assigned books to Others.</p>}
      </section>
      <section role="tabpanel" id="category-panel-requests" aria-labelledby="category-tab-requests"
        hidden={view !== 'requests'} tabIndex={0} className="rounded-xl border border-stone-200 bg-white p-4">
        <BookCategoryRequests admin onReviewed={reload} />
      </section>
      {confirmDeactivation && <Modal label={`Deactivate ${editingCategory?.label ?? form.label}`}
        onClose={() => { if (!saving) setConfirmDeactivation(false); }}
        className="theme-scope flex items-center justify-center">
        <div className="mx-4 max-h-[calc(100dvh-2rem)] w-full min-w-0 max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-5" onClick={event => event.stopPropagation()}>
          <h2 className="text-lg font-semibold">Deactivate {editingCategory?.label ?? form.label}?</h2>
          <p className="text-sm text-stone-700">Assigned books will move to Others. Reactivating this category makes it selectable again. Moving books back requires reassignment.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={saving}
              onClick={() => setConfirmDeactivation(false)}>Cancel</button>
            <button type="button" className={button} disabled={saving} onClick={() => void save()}>Deactivate category</button>
          </div>
        </div>
      </Modal>}
    </AdminLayout>
  );
}
