import { CatalogImportCountdown } from './CatalogImportCountdown';
import { useDisclosure } from '@/shared/ui';
import { Import, Upload, Globe, ChevronDown } from 'lucide-react';

interface ImportMenuProps {
  allowanceText: string;
  allowanceRetryAt: number | null;
  refreshAllowance: () => void;
  onUpload: () => void;
  onOnlineLibrary: () => void;
}

export function ImportMenu({ allowanceText, allowanceRetryAt, refreshAllowance, onUpload, onOnlineLibrary }: ImportMenuProps) {
  const {open, setOpen, rootRef, triggerRef, id, onKeyDown, onBlur} = useDisclosure();

  return (
    <div className="relative" ref={rootRef} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button type="button" ref={triggerRef} aria-label="Import Books" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => {
          if (!open) refreshAllowance();
          setOpen(!open);
        }}
        className="app-header-trigger flex items-center gap-2 p-1 pr-2 rounded-full text-sm font-medium"
      >
        <span className="app-header-trigger-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
          <Import aria-hidden="true" className="w-4 h-4" />
        </span>
        <span className="hidden sm:inline">Import Books</span>
        <ChevronDown aria-hidden="true" className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div id={id} className="absolute top-full right-0 mt-1.5 w-56 bg-white rounded-xl shadow-2xl border border-stone-200 overflow-hidden z-50 animate-in fade-in slide-in-from-top-1 duration-150">
          <button
            onClick={() => {
              setOpen(false);
              onUpload();
            }}
            className="w-full flex items-start gap-3 px-4 py-3 hover:bg-stone-50 transition-colors text-left group"
          >
            <div className="w-9 h-9 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0 group-hover:bg-amber-200 transition-colors">
              <Upload aria-hidden="true" className="w-4 h-4 text-amber-700" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-stone-800">Upload a book</p>
              <p className="text-xs text-stone-600 mt-0.5">Add a PDF, EPUB, or TXT file</p>
            </div>
          </button>

          <div className="border-t border-stone-100" />

          <button
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus();
              onOnlineLibrary();
            }}
            className="w-full flex items-start gap-3 px-4 py-3 hover:bg-stone-50 transition-colors text-left group"
          >
            <div className="w-9 h-9 rounded-lg bg-blue-100 flex items-center justify-center flex-shrink-0 group-hover:bg-blue-200 transition-colors">
              <Globe aria-hidden="true" className="w-4 h-4 text-blue-700" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-stone-800">Online Library</p>
              <p className="text-xs text-stone-600 mt-0.5">Browse free public domain catalogs</p>
              <p className="mt-1 text-xs text-stone-700" role="status">{allowanceText}</p>
              {allowanceRetryAt !== null && (
                <CatalogImportCountdown key={allowanceRetryAt} retryAt={allowanceRetryAt} onExpire={refreshAllowance}
                  className="block text-xs text-stone-600" />
              )}
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
