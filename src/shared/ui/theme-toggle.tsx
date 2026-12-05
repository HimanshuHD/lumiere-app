import { useSyncExternalStore } from 'react';
import { Sun, Moon } from 'lucide-react';

function subscribe(listener: () => void) {
  window.addEventListener('lumiere:theme-change', listener);
  return () => window.removeEventListener('lumiere:theme-change', listener);
}

function setTheme(preference: string) {
  window.dispatchEvent(new CustomEvent('lumiere:set-theme', { detail: preference }));
}

export function ThemePreference() {
  const preference = useSyncExternalStore(subscribe, () => document.documentElement.dataset.appThemePreference ?? 'system');
  return (
    <label className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-sm font-semibold">App theme</span>
      <select className="app-action-secondary min-h-10 rounded-lg border px-3 text-sm" value={preference}
        onChange={event => setTheme(event.currentTarget.value)}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, () => document.documentElement.dataset.appTheme ?? 'light');
  return (
    <button
      type="button"
      className={`theme-toggle ${className}`}
      aria-label="Dark theme"
      aria-pressed={theme === 'dark'}
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      <Sun className="theme-sun" aria-hidden="true" />
      <Moon className="theme-moon" aria-hidden="true" />
    </button>
  );
}
