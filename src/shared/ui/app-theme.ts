import { useSyncExternalStore } from 'react';

type AppTheme = 'light' | 'dark';

function subscribe(listener: () => void) {
  window.addEventListener('lumiere:theme-change', listener);
  return () => window.removeEventListener('lumiere:theme-change', listener);
}

function currentTheme(): AppTheme {
  return document.documentElement.dataset.appTheme === 'dark' ? 'dark' : 'light';
}

export function useAppTheme() {
  return useSyncExternalStore(subscribe, currentTheme);
}

export function setReaderAppTheme(theme: AppTheme | null) {
  window.dispatchEvent(new CustomEvent('lumiere:set-reader-theme', { detail: theme }));
}
