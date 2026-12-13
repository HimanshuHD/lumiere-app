import { IntegrationContext } from '@/shared/integrations';
import { applySessionAccount } from '@/app/session-navigation';
import { integrations } from '@/app/integrations';
import { lazy, useState, useCallback, useEffect, useLayoutEffect } from 'react';
import { SessionNavigationBoundary } from '@/app/SessionNavigationBoundary';
import { OAuthCallback } from '@/app/OAuthCallback';
import { BookMarked, Compass, Library as LibraryIcon, Loader2, ListTodo, Menu } from 'lucide-react';
import { AuthProvider } from '@/context/AuthContext';
import { useAuth } from '@/features/auth';
import { ToastProvider, useDisclosure, useToast } from '@/shared/ui';
import { AuthScreen } from '@/components/AuthScreen';
import { Library } from '@/components/Library';
import { BookmarksView } from '@/components/BookmarksView';
import { QueryNotice } from '@/shared/ui';
import type {  DocumentSummary  } from '@/domain/document-summary';
import { UserMenu } from '@/components/UserMenu';
import { AllDocuments } from '@/components/AllDocuments';
import { ImportMenu } from '@/components/ImportMenu';
import { useCatalogImportAllowance } from '@/features/catalog';
import { useDocuments } from '@/hooks/useData';
import type { Document } from '@/domain/documents';

import type { LibraryFilters, View } from '@/domain/navigation';
import { emptyDiscoverFilters } from '@/domain/discover';
import { navigate, readerReturnDestination, returnFromReader, useAppRoute } from '@/app/navigation';
import { DeferredContent } from '@/app/DeferredContent';
import { AdminRoute } from '@/components/admin/AdminRoute';
import { PageArrival } from '@/app/transitions/PageArrival';
import { pageReady } from '@/shared/transitions';
import { BrandLogo, HeaderBrand } from '@/shared/ui/brand-logo';
import { ThemeToggle } from '@/shared/ui/theme-toggle';

const ReaderLoader = lazy(() => import('@/components/ReaderLoader').then(module => ({ default: module.ReaderLoader })));
const UploadPanel = lazy(() => import('@/components/UploadPanel').then(module => ({ default: module.UploadPanel })));
const Profile = lazy(() => import('@/components/Profile').then(module => ({ default: module.Profile })));
const MyUploads = lazy(() => import('@/components/MyUploads').then(module => ({ default: module.MyUploads })));
const OnlineLibraryModal = lazy(() => import('@/components/OnlineLibraryModal').then(module => ({ default: module.OnlineLibraryModal })));
const DiscoverPage = lazy(() => import('@/components/discover/DiscoverPage').then(module => ({ default: module.DiscoverPage })));
const CatalogImportControls = lazy(() => import('@/components/admin/CatalogImportControls').then(module => ({ default: module.CatalogImportControls })));
const CatalogAdmin = lazy(() => import('@/components/CatalogAdmin').then(module => ({ default: module.CatalogAdmin })));
const AdminDashboard = lazy(() => import('@/components/admin/AdminDashboard').then(module => ({ default: module.AdminDashboard })));
const AdminUsers = lazy(() => import('@/components/admin/AdminUsers').then(module => ({ default: module.AdminUsers })));
const BookCategoriesAdmin = lazy(() => import('@/components/BookCategoriesAdmin').then(module => ({ default: module.BookCategoriesAdmin })));
const FeaturedPicksAdmin = lazy(() => import('@/components/FeaturedPicksAdmin').then(module => ({ default: module.FeaturedPicksAdmin })));
const CatalogImpact = lazy(() => import('@/components/admin/CatalogImpact').then(module => ({ default: module.CatalogImpact })));

function AppContent() {
  const { catalogRole, user, loading, signOut } = useAuth();
  const { showToast } = useToast();
  const handleSignOut = async () => { const result = await signOut(); if (!result.ok) showToast(result.error.message, 'error'); };
  const route = useAppRoute();
  const view = route.kind === 'view' ? route.view : null;
  const libraryFilters: LibraryFilters = route.kind === 'view' && route.view === 'library' ? route
    : view === 'reading-list' ? { status: 'to_read' } : {};
  const updateLibraryFilters = (change: LibraryFilters, replace = false) => {
    navigate({ ...libraryFilters, ...change, kind: 'view', view: 'library' }, { replace, transition: false });
  };
  const isLibraryView = view === 'library' || view === 'reading-list';
  const { documents, loading: docsLoading, error: docsError, refetch } = useDocuments(view !== 'discover');
  const mobileNav = useDisclosure();
  const [readerHeader, setReaderHeader] = useState<HTMLDivElement | null>(null);
  const activeDoc = route.kind === 'reader' ? route.documentId : null;
  const activeBookmark = route.kind === 'reader' ? route.bookmarkId : undefined;
  const readerDestination = activeDoc ? readerReturnDestination(!!activeBookmark) : 'library';
  const { allowanceText, allowanceUnavailable, allowanceRetryAt, quotaExhausted, refreshAllowance } = useCatalogImportAllowance();
  const [showOnlineLibrary, setShowOnlineLibrary] = useState(false);
  const [hasOpenedOnlineLibrary, setHasOpenedOnlineLibrary] = useState(false);
  const routeIdentity = route.kind === 'view' ? route.view : route.kind === 'reader' ? route.documentId : route.kind;
  useEffect(() => { setShowOnlineLibrary(false); }, [routeIdentity]);
  const openDocument = useCallback((doc: DocumentSummary | Document) => navigate({kind: 'reader', documentId: doc.id}), []);

  const navigateToView = useCallback((view: View) => {
    setShowOnlineLibrary(false);
    navigate({kind: 'view', view});
  }, []);

  const handleUploaded = useCallback(() => {
    refetch();
    navigateToView('library');
  }, [navigateToView, refetch]);



  useLayoutEffect(() => {
    if (loading) return;
    // If code/data is slow, reveal the route's own loading or recovery UI.
    const limit = setTimeout(pageReady, 2000);
    return () => clearTimeout(limit);
  }, [loading, routeIdentity]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-900">
        <Loader2 className="w-8 h-8 text-amber-500 animate-spin" />
      </div>
    );
  }

  if (route.kind === 'callback') return <div className="theme-scope"><ThemeToggle className="auth-theme-toggle" /><OAuthCallback /><PageArrival /></div>;

  if (!user) {
    return <><AuthScreen /><PageArrival /></>;
  }

  const navItems: { key: View; label: string; icon: typeof LibraryIcon }[] = [
    { key: 'discover', label: 'Discover', icon: Compass },
    { key: 'library', label: 'Library', icon: LibraryIcon },
    { key: 'bookmarks', label: 'Bookmarks', icon: BookMarked },
    { key: 'reading-list', label: 'Reading List', icon: ListTodo },
  ];

  return (
    <div className={`app-frame flex flex-col ${activeDoc ? 'h-dvh overflow-hidden' : 'min-h-dvh'}`}>
      <a href="#main-content" className="skip-link">Skip to content</a>
      {/* Navigation */}
      {!activeDoc && <nav aria-label="Main navigation" className="app-header theme-scope sticky top-0 z-40 border-b border-stone-200">
        <div className="app-header-layout gap-4 justify-between">
          <div ref={mobileNav.rootRef} onKeyDown={mobileNav.onKeyDown} onBlur={mobileNav.onBlur} className="flex min-w-0 items-center gap-1 sm:gap-4 lg:gap-8">
            <button type="button" onClick={() => navigateToView('library')} aria-label="Lumiere" className="shrink-0">
              <HeaderBrand />
            </button>
            <button type="button" ref={mobileNav.triggerRef} aria-label="Navigation menu"
              aria-expanded={mobileNav.open} aria-controls={mobileNav.id} onClick={() => mobileNav.setOpen(!mobileNav.open)}
              className="app-nav-link xl:hidden grid h-10 w-10 shrink-0 place-items-center rounded-lg">
              <Menu aria-hidden="true" className="h-5 w-5" />
            </button>

            <div id={mobileNav.id}
              className={`app-header-navigation ${mobileNav.open ? 'flex' : 'hidden'} xl:flex gap-1`}>
              {navItems.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => {
                    if (mobileNav.open) {
                      mobileNav.setOpen(false);
                      mobileNav.triggerRef.current?.focus();
                    }
                    navigateToView(key);
                  }}
                  aria-current={view === key && !activeDoc ? 'page' : undefined}
                  className="app-nav-link flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap"
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-3">
            <ThemeToggle />
            <ImportMenu
              allowanceText={allowanceText}
              allowanceRetryAt={allowanceRetryAt}
              refreshAllowance={refreshAllowance}
              onUpload={() => navigateToView('upload')}
              onOnlineLibrary={() => {
                refreshAllowance();
                setHasOpenedOnlineLibrary(true);
                setShowOnlineLibrary(true);
              }}
            />
            <UserMenu
              onProfile={() => navigateToView('profile')}
              onMyUploads={() => navigateToView('my-uploads')}
              onAdministration={() => navigateToView('admin')}
              onAdminCatalog={() => navigateToView('admin-catalog')}
              onSignOut={handleSignOut}
            />
          </div>
        </div>
      </nav>}
      {activeDoc && <div className="h-[var(--app-header-height)] shrink-0" ref={setReaderHeader} />}

      {/* Main content */}
      {!activeDoc && (isLibraryView || view === 'all-documents') && <QueryNotice error={docsError} retry={refetch} label="library" />}
      <main id="main-content" tabIndex={-1} className={activeDoc ? "min-h-0 grow" : "theme-scope grow"}>
        <DeferredContent key={routeIdentity}>
          <PageArrival ready={!activeDoc && view !== 'profile' && (!(isLibraryView || view === 'all-documents') || !docsLoading)} />
          {route.kind === 'not-found' ? (
            <div className="max-w-3xl mx-auto px-4 py-24 text-center">
              <h1 className="text-2xl font-serif font-bold">Page unavailable</h1>
              <button className="mt-6 underline" onClick={() => navigate({kind:'view',view:'library'},{replace:true})}>Return to library</button>
            </div>
          ) : view === 'admin' ? (
            <AdminRoute><AdminDashboard /></AdminRoute>
          ) : view === 'admin-users' ? (
            <AdminRoute><AdminUsers /></AdminRoute>
          ) : view === 'admin-featured-picks' ? (
            <AdminRoute><FeaturedPicksAdmin /></AdminRoute>
          ) : view === 'admin-categories' ? (
            <AdminRoute><BookCategoriesAdmin /></AdminRoute>
          ) : view === 'admin-import-controls' ? (
            <AdminRoute><CatalogImportControls /></AdminRoute>
          ) : view === 'admin-catalog' ? (
            <AdminRoute allowModerator>
              {catalogRole === 'admin' ? (
                <CatalogAdmin />
              ) : <CatalogImpact />}
            </AdminRoute>
          ) : activeDoc ? (
            <ReaderLoader key={activeBookmark ?? activeDoc} documentId={activeDoc} bookmarkId={activeBookmark} backDestination={readerDestination} headerTarget={readerHeader}
              onBack={() => returnFromReader(!!activeBookmark)}
              onResume={() => navigate({ kind: 'reader', documentId: activeDoc }, { replace: true, transition: false })} />
          ) : (
            <>
              {isLibraryView && !(docsError && documents.length === 0) && (
                <Library
                  statusFilter={libraryFilters.status ?? 'all'}
                  onStatusFilter={status => updateLibraryFilters({ status })}
                  search={libraryFilters.search ?? ''}
                  onSearch={search => updateLibraryFilters({ search }, true)}
                  activeCategory={libraryFilters.category ?? 'All'}
                  onCategory={category => updateLibraryFilters({ category }, true)}
                  documents={documents}
                  loading={docsLoading && documents.length === 0}
                  onOpenDoc={openDocument}
                  onViewAll={() => navigateToView('all-documents')}
                />
              )}
              {route.kind === 'view' && route.view === 'discover' && (
                <DiscoverPage
                  filters={route.filters ?? emptyDiscoverFilters}
                  onChange={filters => navigate({ kind: 'view', view: 'discover', filters }, { transition: false })}
                  onRead={documentId => navigate({ kind: 'reader', documentId })}
                />
              )}
              {view === 'bookmarks' && <BookmarksView onOpenBookmark={(documentId, bookmarkId) => navigate({ kind: 'reader', documentId, bookmarkId })} />}
              {view === 'upload' && <UploadPanel onUploaded={handleUploaded} />}
              {view === 'profile' && <Profile />}
              {view === 'my-uploads' && <MyUploads />}
              {view === 'all-documents' && !(docsError && documents.length === 0) && (
                <AllDocuments
                  documents={documents}
                  loading={docsLoading && documents.length === 0}
                  onOpenDoc={openDocument}
                  onBack={() => navigateToView('library')}
                />
              )}
            </>
          )}
        </DeferredContent>
      </main>

      {/* Footer (hidden in reader view) */}
      {!activeDoc && (
        <footer className="app-footer theme-scope border-t border-stone-200 mt-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex items-center justify-between">
            <div className="flex items-center gap-2 text-stone-600 text-xs">
              <BrandLogo className="w-6 h-5" />
              <span>Lumiere · A quiet space for great stories</span>
            </div>
          </div>
        </footer>
      )}

      {hasOpenedOnlineLibrary && (
        <DeferredContent>
          <OnlineLibraryModal
            open={showOnlineLibrary}
            allowanceText={allowanceText}
            allowanceUnavailable={allowanceUnavailable}
            allowanceRetryAt={allowanceRetryAt}
            quotaExhausted={quotaExhausted}
            refreshAllowance={refreshAllowance}
            onClose={() => setShowOnlineLibrary(false)}
            onBookAdded={(doc) => {
              refetch();
              setShowOnlineLibrary(false);
              openDocument(doc);
            }}
          />
        </DeferredContent>
      )}
    </div>
  );
}

function AccountContent() {
  const { user } = useAuth();
  return <SessionNavigationBoundary><ToastProvider key={user?.id ?? 'signed-out'}><AppContent /></ToastProvider></SessionNavigationBoundary>;
}

export default function App() {
  return (
    <IntegrationContext.Provider value={integrations}><AuthProvider onAccountChange={applySessionAccount}>
      <AccountContent />
    </AuthProvider></IntegrationContext.Provider>
  );
}
