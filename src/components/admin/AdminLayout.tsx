import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { navigate, viewHref } from '@/app/navigation';
import type { View } from '@/domain/navigation';

export function AdminLink({ to, className, children }: { to: View; className: string; children: ReactNode }) {
  return <a href={viewHref(to)} className={className} onClick={event => {
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    navigate({ kind: 'view', view: to });
  }}>{children}</a>;
}

export function AdminLayout({ title, description, children, back = 'admin' }: {
  title: string; description: string; children: ReactNode; back?: 'admin' | 'library';
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <AdminLink to={back} className="mb-5 inline-flex min-h-10 items-center gap-2 rounded-lg text-sm text-stone-600 hover:underline">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {back === 'admin' ? 'Back to administration' : 'Back to library'}
      </AdminLink>
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-serif font-bold text-stone-800 sm:text-3xl">{title}</h1>
      <p className="mt-2 text-sm text-stone-600">{description}</p>
      <div className="mt-6">{children}</div>
    </div>
  );
}
