import { Sun, Moon } from 'lucide-react';
import { setAppTheme, useAppTheme, useAppThemePreference } from './app-theme';

export function ThemePreference() {
  const preference = useAppThemePreference();
  return (
    <label className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-sm font-semibold">App theme</span>
      <select className="app-action-secondary min-h-10 rounded-lg border px-3 text-sm" value={preference}
        onChange={event => {
          const theme = event.currentTarget.value;
          if (theme === 'system' || theme === 'light' || theme === 'dark') setAppTheme(theme);
        }}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  const theme = useAppTheme();
  return (
    <button
      type="button"
      className={`theme-toggle ${className}`}
      aria-label="Dark theme"
      aria-pressed={theme === 'dark'}
      onClick={() => setAppTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      <Sun className="theme-sun" aria-hidden="true" />
      <Moon className="theme-moon" aria-hidden="true" />
    </button>
  );
}
