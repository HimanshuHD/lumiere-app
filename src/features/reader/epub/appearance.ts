import type EpubRendition from 'epubjs/types/rendition';
import { readerTypefaces, type ReaderSettings } from '@/domain/reader-preferences';

type Appearance = Pick<ReaderSettings, 'fontSize' | 'lineSpacing' | 'typeface' | 'readingWidth'>;

export function applyEpubAppearance(rendition: EpubRendition, { fontSize, lineSpacing, typeface, readingWidth }: Appearance, scrolling: boolean) {
  rendition.themes.fontSize({ small: '90%', medium: '', large: '125%' }[fontSize]);
  rendition.themes.override('--lumiere-epub-leading', { compact: '1.3', comfortable: '1.6', spacious: '2' }[lineSpacing]);
  rendition.themes.override('font-family', readerTypefaces[typeface].family, true);
  if (scrolling) {
    const measure = { narrow: 'min(42rem, 76%)', wide: 'min(66rem, 88%)', full: '100%' }[readingWidth];
    rendition.themes.override('padding-inline', `max(3.5rem, (100% - ${measure}) / 2)`, true);
  }
}
