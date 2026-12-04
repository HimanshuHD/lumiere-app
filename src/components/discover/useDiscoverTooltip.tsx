import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type FocusEvent } from 'react';
import { createPortal } from 'react-dom';

export function useDiscoverTooltip(label: string, enabled = true) {
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  const [point, show] = useState<{ x: number; y: number }>();
  const visible = enabled && Boolean(point);
  const dismiss = useCallback(() => show(undefined), []);

  useEffect(() => {
    if (!visible) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    window.addEventListener('keydown', escape);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [visible, dismiss]);

  useLayoutEffect(() => {
    if (!enabled || !point || !box.current) return;
    const { offsetWidth, offsetHeight } = box.current;
    const left = Math.max(8, Math.min(point.x + 12, window.innerWidth - offsetWidth - 8));
    const below = point.y + 16;
    const top = below + offsetHeight + 8 < window.innerHeight ? below : Math.max(8, point.y - offsetHeight - 12);
    box.current.style.transform = `translate(${left}px, ${top}px)`;
  }, [point, label, enabled]);

  return {
    trigger: {
      'aria-describedby': enabled && point ? id : undefined,
      onPointerMove(event: PointerEvent<HTMLElement>) {
        if (enabled && event.pointerType !== 'touch') show({ x: event.clientX, y: event.clientY });
      },
      onPointerLeave: dismiss,
      onFocus(event: FocusEvent<HTMLElement>) {
        if (!enabled || !event.currentTarget.matches(':focus-visible')) return;
        const rect = event.currentTarget.getBoundingClientRect();
        show({ x: rect.left, y: rect.bottom });
      },
      onBlur: dismiss,
      onClick: dismiss,
    },
    tooltip: enabled && point && createPortal(
      <span className="discover-cursor-tooltip" id={id} ref={box} role="tooltip">{label}</span>, document.body,
    ),
  };
}
