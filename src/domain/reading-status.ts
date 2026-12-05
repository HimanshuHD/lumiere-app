export const readingStatusLabels = {
  to_read: 'To Read',
  reading: 'Reading',
  finished: 'Finished',
} as const;

export type ReadingStatus = keyof typeof readingStatusLabels;
export type ReadingStatusAction = ReadingStatus | 'opened' | 'clear';
export type ReadingStatusFilter = ReadingStatus | 'all';

export function isReadingStatus(value: unknown): value is ReadingStatus {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(readingStatusLabels, value);
}
