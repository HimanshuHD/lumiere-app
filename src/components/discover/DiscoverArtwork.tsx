import { BookCoverImage } from '@/components/DocumentCover';
import type { DiscoverBook } from '@/domain/discover';

const demoArt: Record<string, number> = {
  '4350bfc7-cd8c-4725-9d1b-9051c7a32866': 0,
  'e488bba3-8393-4b5b-8070-be2ac30da5ae': 1,
  '5f85fae3-360a-45d9-a9cb-513c302e079e': 2,
  '77123519-4519-4883-9e24-b728caec341a': 3,
  '666d33ce-a9a8-4d2c-9d63-483188180020': 4,
};

export function Artwork({ panel }: { panel: number }) {
  return <span className={`discover-art discover-art-${panel}`} aria-hidden="true" />;
}

export function DiscoverCover({ book, eager = false }: { book: DiscoverBook; eager?: boolean }) {
  const panel = book.origin === 'demo' ? demoArt[book.id] : undefined;
  return (
    <span className="discover-cover">
      {!book.coverUrl && panel !== undefined
        ? <Artwork panel={panel} />
        : <BookCoverImage url={book.coverUrl} title={book.title} alt="" loading={eager ? 'eager' : 'lazy'} />}
    </span>
  );
}
