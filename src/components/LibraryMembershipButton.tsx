import { BookMinus, BookPlus, Loader2 } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { usePersonalMembership } from '@/hooks/useData';
import { useToast } from '@/shared/ui';
import { isActiveAccount } from '@/app/account-runtime';
import { supportsPersonalMembership, type MembershipDocument } from '@/services/catalogCollection';

type MembershipBook = MembershipDocument & { title: string };

export function LibraryMembershipButton({ document, removeOnly = false, className = '' }: {
  document: MembershipBook;
  removeOnly?: boolean;
  className?: string;
}) {
  const { user } = useAuth();
  if (!user || !supportsPersonalMembership(document, user.id)) return null;
  if (!removeOnly && (document.visibility !== 'shared' || document.catalogBlocked)) return null;
  return <MembershipAction key={user.id} document={document} userId={user.id} removeOnly={removeOnly} className={className} />;
}

function MembershipAction({ document, userId, removeOnly, className }: {
  document: MembershipBook; userId: string; removeOnly: boolean; className: string;
}) {
  const { saved, busy, ready, error, retry, setSaved } = usePersonalMembership(document);
  const { showToast } = useToast();
  if (removeOnly && !saved) return null;
  const label = error ? 'Retry loading My Library' : saved ? `Remove ${document.title} from My Library` : `Save ${document.title} to My Library`;
  const Icon = busy ? Loader2 : saved ? BookMinus : BookPlus;

  async function changeMembership() {
    try {
      await setSaved(!saved);
      if (isActiveAccount(userId)) showToast(saved ? 'Removed from My Library.' : 'Saved to My Library.');
    } catch (error) {
      if (isActiveAccount(userId)) {
        showToast(error instanceof Error ? error.message : 'Could not update My Library.', 'error');
      }
    }
  }

  return (
    <button type="button" aria-label={label} title={label} disabled={busy || (!ready && !error)}
      className={`inline-flex items-center gap-1 rounded-lg p-1.5 disabled:opacity-50 ${className}`}
      onClick={(event) => { event.stopPropagation(); if (error) void retry(); else void changeMembership(); }}
    >
      <Icon aria-hidden="true" className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
      {!removeOnly && <span className="hidden text-xs sm:inline">{error ? 'Retry My Library' : saved ? 'Remove from My Library' : 'Save to My Library'}</span>}
    </button>
  );
}
