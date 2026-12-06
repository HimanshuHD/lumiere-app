import './reader-workspace.css';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from '@/shared/ui/brand-logo';

export function ReaderHeader({ title, author, backDestination, onBack, target, theme, children }: {
  title?: string;
  author?: string | null;
  backDestination: string;
  onBack: () => void;
  target: HTMLElement | null;
  theme?: 'light' | 'dark' | 'sepia';
  children?: ReactNode;
}) {
  if (!target) return null;
  return createPortal(
    <header className="app-header reader-header" data-reader-theme={theme}>
      <div className="reader-header-layout">
        <div className="reader-brand">
          <BrandLogo className="h-9 w-10" />
          <span className="reader-brand-name">Lumiere</span>
        </div>
        <button type="button" onClick={onBack} aria-label={`Back to ${backDestination}`}
          title={`Back to ${backDestination}`} className="reader-icon-button">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        {title && (
          <div className="reader-title">
            <p title={title}>{title}</p>
            {author && <p title={author}>{author}</p>}
          </div>
        )}
        {children && <div className="reader-header-controls" role="group" aria-label="Reader controls">{children}</div>}
      </div>
    </header>, target,
  );
}
