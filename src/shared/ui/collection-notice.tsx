export function CollectionNotice({ children, retry }: {
  children: string;
  retry?: () => void;
}) {
  return (
    <div className="collection-notice" role={retry ? 'alert' : 'status'}>
      <span>{children}</span>
      {retry && <button type="button" className="collection-filter-button app-action-secondary" onClick={retry}>Try again</button>}
    </div>
  );
}
