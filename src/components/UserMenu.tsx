import { useDisclosure } from '@/shared/ui';
import { User, FileEdit, LogOut, ChevronDown, Shield } from 'lucide-react';
import { useAuth } from '@/features/auth';

interface UserMenuProps {
  onProfile: () => void;
  onMyUploads: () => void;
  onAdministration: () => void;
  onAdminCatalog: () => void;
  onSignOut: () => void;
}

export function UserMenu({ onProfile, onMyUploads, onAdministration, onAdminCatalog, onSignOut }: UserMenuProps) {
  const { catalogRole, user, profile } = useAuth();
  const {open, setOpen, rootRef, triggerRef, id, onKeyDown, onBlur} = useDisclosure();

  const displayName = profile.fullName || user?.email?.split('@')[0] || 'User';

  return (
    <div className="relative" ref={rootRef} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button type="button" ref={triggerRef} aria-label={displayName} aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="app-header-trigger flex items-center gap-2 p-1 pr-2 rounded-full"
      >
        <div className="app-header-trigger-icon w-8 h-8 rounded-full overflow-hidden flex items-center justify-center flex-shrink-0">
          {profile.avatarUrl ? (
            <img src={profile.avatarUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            <User aria-hidden="true" className="w-4 h-4" />
          )}
        </div>
        <span className="hidden sm:block text-sm font-medium max-w-[120px] truncate">{displayName}</span>
        <ChevronDown aria-hidden="true" className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div id={id} className="absolute right-0 top-full mt-2 w-52 bg-white rounded-xl shadow-2xl border border-stone-200 py-1.5 z-50 animate-[slideIn_0.15s_ease-out]">
          <div className="px-4 py-2.5 border-b border-stone-100">
            <p className="text-xs text-stone-600">Signed in as</p>
            <p className="text-sm font-medium text-stone-700 truncate">{user?.email}</p>
          </div>
          <button
            onClick={() => { onProfile(); setOpen(false); }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-stone-700 hover:bg-stone-50 transition-colors"
          >
            <User aria-hidden="true" className="w-4 h-4 text-stone-600" />
            Profile
          </button>
          <button
            onClick={() => { onMyUploads(); setOpen(false); }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-stone-700 hover:bg-stone-50 transition-colors"
          >
            <FileEdit aria-hidden="true" className="w-4 h-4 text-stone-600" />
            My Uploads
          </button>
          {(catalogRole === 'admin' || catalogRole === 'catalog_moderator') && (
            <button
              onClick={() => { (catalogRole === 'admin' ? onAdministration : onAdminCatalog)(); setOpen(false); }}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-stone-700 hover:bg-stone-50 transition-colors"
            >
              <Shield aria-hidden="true" className="w-4 h-4 text-stone-600" />
              {catalogRole === 'admin' ? 'Administration' : 'Catalog management'}
            </button>
          )}
          <div className="border-t border-stone-100 my-1" />
          <button
            onClick={() => { onSignOut(); setOpen(false); }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors"
          >
            <LogOut aria-hidden="true" className="w-4 h-4 text-red-400" />
            Log Out
          </button>
        </div>
      )}
    </div>
  );
}
