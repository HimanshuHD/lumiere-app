export type FontSize = 'small' | 'medium' | 'large';
export type ReadingTheme = 'light' | 'sepia' | 'dark';
export type LineSpacing = 'comfortable' | 'compact' | 'spacious';
export const readerTypefaces = {
  original: { label: 'Original', family: '' },
  serif: { label: 'Georgia', family: 'Georgia, serif' },
  sans: { label: 'System sans', family: 'system-ui, sans-serif' },
  palatino: { label: 'Palatino', family: '"Palatino Linotype", Palatino, "Book Antiqua", serif' },
  times: { label: 'Times New Roman', family: '"Times New Roman", Times, serif' },
  verdana: { label: 'Verdana', family: 'Verdana, Geneva, sans-serif' },
  mono: { label: 'Monospace', family: '"Courier New", Courier, monospace' },
} as const;

export type Typeface = keyof typeof readerTypefaces;
export type ReadingWidth = 'narrow' | 'wide' | 'full';

export interface ReaderSettings {
  fontSize: FontSize;
  theme: ReadingTheme;
  lineSpacing: LineSpacing;
  typeface: Typeface;
  readingWidth: ReadingWidth;
}

export const defaultSettings: ReaderSettings = {
  fontSize: 'medium',
  theme: 'light',
  lineSpacing: 'comfortable',
  typeface: 'original',
  readingWidth: 'wide',
};

export function parseReaderSettings(input: unknown): ReaderSettings {
  const preferences = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return {
    fontSize: preferences.fontSize === 'small' || preferences.fontSize === 'large' ? preferences.fontSize : defaultSettings.fontSize,
    theme: preferences.theme === 'dark' || preferences.theme === 'sepia' ? preferences.theme : defaultSettings.theme,
    lineSpacing: preferences.lineSpacing === 'compact' || preferences.lineSpacing === 'spacious' ? preferences.lineSpacing : defaultSettings.lineSpacing,
    typeface: typeof preferences.typeface === 'string' && Object.prototype.hasOwnProperty.call(readerTypefaces, preferences.typeface) ? preferences.typeface as Typeface : defaultSettings.typeface,
    readingWidth: preferences.readingWidth === 'narrow' || preferences.readingWidth === 'full' ? preferences.readingWidth : defaultSettings.readingWidth,
  };
}
