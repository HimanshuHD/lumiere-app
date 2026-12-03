import { DOCUMENT_CATEGORIES } from '@/domain/documents';
import { supabase } from './client';

export interface BookCategory {
  id: string;
  label: string;
  slug: string;
  sortOrder: number;
  active: boolean;
}

export async function listBookCategories(includeInactive = false, signal?: AbortSignal): Promise<BookCategory[]> {
  const request = supabase.rpc('list_book_categories', { p_include_inactive: includeInactive });
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error?.code === 'PGRST202' && !includeInactive) {
    return [...DOCUMENT_CATEGORIES, 'Others'].map((label, index) => ({
      id: label, label, slug: label.toLowerCase(), sortOrder: index, active: true,
    }));
  }
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap(row => row.id && row.label && row.slug ? [{
    id: row.id, label: row.label, slug: row.slug, sortOrder: row.sort_order ?? 0, active: row.active === true,
  }] : []);
}

export async function saveBookCategory(category: { id?: string; label: string; sortOrder: number; active: boolean }) {
  const { error } = await supabase.rpc('manage_book_category', {
    p_label: category.label, p_sort_order: category.sortOrder, p_active: category.active,
    ...(category.id ? { p_id: category.id } : {}),
  });
  if (error) throw new Error(error.message);
}

export async function listBookCategoryRequests(admin = false) {
  const { data, error } = await supabase.rpc('list_book_category_requests', { p_admin: admin });
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap(row => row.id && row.label && row.status ? [{
    id: row.id, label: row.label, reason: row.reason, status: row.status, note: row.decision_note,
  }] : []);
}

export async function requestBookCategory(label: string, reason: string) {
  const { error } = await supabase.rpc('request_book_category', { p_label: label, p_reason: reason });
  if (error) throw new Error(error.message);
}

export async function reviewBookCategoryRequest(id: string, approve: boolean, note: string) {
  const { error } = await supabase.rpc('review_book_category_request', { p_id: id, p_approve: approve, p_note: note });
  if (error) throw new Error(error.message);
}
