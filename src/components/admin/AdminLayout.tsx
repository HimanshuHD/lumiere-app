import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { navigate, viewHref } from '@/app/navigation';
import type { View } from '@/domain/navigation';

export function AdminLink({ to, className, children, label }: { to: View; className: string; children: ReactNode; label?: string }) {
  return <a href={viewHref(to)} className={className} aria-label={label} title={label} onClick={event => {
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    navigate({ kind: 'view', view: to });
  }}>{children}</a>;
}

export function AdminLayout({ title, description, children, back = 'admin', headerAction }: {
  title: string; description: string; children: ReactNode; back?: 'admin' | 'admin-catalog' | 'library'; headerAction?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const backLabel = back === 'admin' ? 'Back to administration' : back === 'admin-catalog' ? 'Back to catalog maintenance' : 'Back to library';
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="collection-shell py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
          <AdminLink to={back} label={backLabel}
            className="app-action-secondary inline-flex size-10 shrink-0 items-center justify-center rounded-lg border">
            <ArrowLeft aria-hidden="true" className="size-5" />
          </AdminLink>
          <div className="min-w-0">
            <h1 ref={heading} tabIndex={-1} className="text-2xl font-serif font-bold text-stone-800 sm:text-3xl">{title}</h1>
            <p className="mt-1 text-sm text-stone-600">{description}</p>
          </div>
        </div>
        {headerAction && <div className="ml-auto">{headerAction}</div>}
      </div>
      <div className="mt-6">{children}</div>
    </div>
  );
}
