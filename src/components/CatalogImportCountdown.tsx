import { useEffect, useState } from 'react';

interface CatalogImportCountdownProps {
  retryAt: number;
  onExpire: () => void;
  className: string;
}

export function CatalogImportCountdown({ retryAt, onExpire, className }: CatalogImportCountdownProps) {
  const [seconds, setSeconds] = useState(() => Math.ceil((retryAt - performance.now()) / 1000));

  useEffect(() => {
    let timeout: number;
    function tick() {
      const remaining = retryAt - performance.now();
      if (remaining <= 0) {
        onExpire();
        return;
      }
      setSeconds(Math.ceil(remaining / 1000));
      timeout = window.setTimeout(tick, (remaining % 1000 || 1000) + 1);
    }
    tick();
    return () => window.clearTimeout(timeout);
  }, [retryAt, onExpire]);

  if (seconds <= 0) return null;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainingSeconds = seconds % 60;
  return (
    <span role="timer" className={className}>
      Next quota slot in {hours > 0 ? `${hours}h ` : ''}{hours > 0 || minutes > 0 ? `${minutes}m ` : ''}{remainingSeconds}s
    </span>
  );
}
