export type FontSize = 'small' | 'medium' | 'large';
export type ReadingTheme = 'light' | 'sepia' | 'dark';
export type LineSpacing = 'comfortable' | 'compact';
export type Typeface = 'original' | 'serif' | 'sans';
export type ReadingWidth = 'narrow' | 'standard' | 'wide';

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
  readingWidth: 'standard',
};

export function parseReaderSettings(input: unknown): ReaderSettings {
  const preferences = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return {
    fontSize: preferences.fontSize === 'small' || preferences.fontSize === 'large' ? preferences.fontSize : defaultSettings.fontSize,
    theme: preferences.theme === 'dark' || preferences.theme === 'sepia' ? preferences.theme : defaultSettings.theme,
    lineSpacing: preferences.lineSpacing === 'compact' ? 'compact' : defaultSettings.lineSpacing,
    typeface: preferences.typeface === 'serif' || preferences.typeface === 'sans' ? preferences.typeface : defaultSettings.typeface,
    readingWidth: preferences.readingWidth === 'narrow' || preferences.readingWidth === 'wide' ? preferences.readingWidth : defaultSettings.readingWidth,
  };
}
