import './reader-workspace.css';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from 'lucide-react';
import { HeaderBrand } from '@/shared/ui/brand-logo';

export function ReaderHeader({ title, author, backDestination, onBack, target, theme, hideControls = false, positionStatus, positionDetail, onShowPositionDetail, children }: {
  title?: string;
  author?: string | null;
  backDestination: string;
  onBack: () => void;
  target: HTMLElement | null;
  hideControls?: boolean;
  theme?: 'light' | 'dark' | 'sepia';
  positionStatus?: string;
  positionDetail?: string;
  onShowPositionDetail?: () => void;
  children?: ReactNode;
}) {
  if (!target) return null;
  const statusTitle = positionDetail ? `${positionStatus} · ${positionDetail}` : positionStatus;
  return createPortal(
    <header className="app-header reader-header" data-reader-theme={theme}>
      <div className="app-header-layout reader-header-layout">
        <HeaderBrand />
        <button type="button" onClick={onBack} aria-label={`Back to ${backDestination}`}
          title={`Back to ${backDestination}`} className="reader-icon-button">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        {title && (
          <div className="reader-title">
            <p title={title}>{title}</p>
            {(author || positionStatus) && <div className="reader-title-details">
              {author && <span className="reader-author" title={author}>{author}</span>}
              {positionStatus && (onShowPositionDetail
                ? <button type="button" className="reader-position-status" title={statusTitle}
                    aria-label={`${positionStatus}. Show recovery options`} onClick={onShowPositionDetail}>{positionStatus}</button>
                : <span className="reader-position-status" role="status" title={statusTitle}>{positionStatus}</span>)}
            </div>}
          </div>
        )}
        {!hideControls && children && <div className="reader-header-controls" role="group" aria-label="Reader controls">{children}</div>}
      </div>
    </header>, target,
  );
}
