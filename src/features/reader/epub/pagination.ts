import type { Location, RenditionOptions } from 'epubjs/types/rendition';
import type EpubRendition from 'epubjs/types/rendition';
import type EpubContents from 'epubjs/types/contents';
import type Section from 'epubjs/types/section';
import { readerTypefaces, type ReaderSettings } from '@/domain/reader-preferences';

type Typography = Pick<ReaderSettings, 'fontSize' | 'lineSpacing' | 'typeface'>;

export function applyEpubTypography(rendition: EpubRendition, { fontSize, lineSpacing, typeface }: Typography) {
  rendition.themes.fontSize({ small: '90%', medium: '', large: '125%' }[fontSize]);
  rendition.themes.override('line-height', { compact: '1.35', comfortable: '', spacious: '2' }[lineSpacing], true);
  rendition.themes.override('font-family', readerTypefaces[typeface].family, true);
}

export async function measureEpubPages(
  data: ArrayBuffer,
  options: RenditionOptions & { width: number; height: number },
  settings: Typography,
  fixedLayout: boolean,
  signal: AbortSignal,
) {
  const { default: epub } = await import('epubjs');
  signal.throwIfAborted();
  const book = epub(data);
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.inert = true;
  Object.assign(host.style, { position: 'fixed', left: '0', top: '0', visibility: 'hidden',
    pointerEvents: 'none', overflow: 'hidden', width: `${options.width}px`, height: `${options.height}px` });
  document.body.append(host);

  try {
    await book.ready;
    signal.throwIfAborted();
    const sections: Section[] = [];
    book.spine.each((section: Section) => sections.push(section));
    const pages = new Map<number, { offset: number; count: number }>();
    let total = 0;
    if (fixedLayout) {
      for (const section of sections) pages.set(section.index, { offset: total++, count: 1 });
      return { pages, total };
    }

    const rendition = book.renderTo(host, options);
    await rendition.started;
    signal.throwIfAborted();
    rendition.spread(options.spread ?? 'none', options.minSpreadWidth);
    applyEpubTypography(rendition, settings);
    for (const section of sections) {
      signal.throwIfAborted();
      await rendition.display(section.index);
      await Promise.all(rendition.getContents().map((contents: EpubContents) => contents.document.fonts.ready));
      signal.throwIfAborted();
      // Paginated manager reports a Location synchronously. The dependency types describe an individual location endpoint.
      const location = rendition.currentLocation() as unknown as Location | undefined;
      const measured = location?.start?.index === section.index ? location.start : location?.end;
      if (measured?.index !== section.index || !measured.displayed.total) throw new Error('EPUB page count unavailable');
      const count = measured.displayed.total;
      pages.set(section.index, { offset: total, count });
      total += count;
    }
    return { pages, total };
  } finally {
    book.destroy();
    host.remove();
  }
}
