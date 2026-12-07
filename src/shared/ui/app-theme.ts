import { useSyncExternalStore } from 'react';

type AppTheme = 'light' | 'dark';
type AppThemePreference = AppTheme | 'system';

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

export function useAppThemePreference() {
  return useSyncExternalStore(subscribe, () => document.documentElement.dataset.appThemePreference ?? 'system');
}

export function setAppTheme(theme: AppThemePreference) {
  window.dispatchEvent(new CustomEvent('lumiere:set-theme', { detail: theme }));
}
