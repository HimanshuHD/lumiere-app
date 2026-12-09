import { useEffect, useState } from 'react';
import { BrandLogo } from '@/shared/ui/brand-logo';

type ReaderFormat = 'pdf' | 'epub' | 'txt';

const openingCopy: Record<ReaderFormat, string> = {
  pdf: 'Loading your PDF…',
  epub: 'Opening your EPUB…',
  txt: 'Preparing the chapters…',
};
const readingCopy = ['Preparing your bookmarks…', 'Getting your reading position ready…', 'Setting up the reader…'];

export function ReaderLoading({ format, overlay = false }: { format?: ReaderFormat; overlay?: boolean }) {
  const [message, setMessage] = useState('');
  useEffect(() => {
    const timer = window.setInterval(() => {
      setMessage(previous => {
        const choices = readingCopy.filter(copy => copy !== previous);
        return choices[Math.floor(Math.random() * choices.length)];
      });
    }, 1600);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className={`reader-loading${overlay ? ' reader-loading-overlay' : ''}`}>
      <div className="startup-circle" aria-hidden="true" />
      <div className="startup-circle outer" aria-hidden="true" />
      <div className="startup-center">
        <BrandLogo className="startup-logo reader-loading-logo" />
        <h1 className="sr-only">Loading document…</h1>
        <div className="reader-loading-message" aria-hidden="true">{message || (format ? openingCopy[format] : 'Loading document…')}</div>
        <div className="startup-dots" aria-hidden="true"><i /><i /><i /></div>
      </div>
    </div>
  );
}
