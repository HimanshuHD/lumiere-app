// Hover sound is paused while Discover plays focus music. Kept here for a future opt-in.
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const sliderItem = '.discover-pick, .discover-category, .discover-book-card';
const cardButton = '.discover-pick-select, .discover-book-open, .discover-category';
const notes = [0, 2, 4, 7, 9, 12, 14, 16];

function soundTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return null;
  const button = target.closest('button');
  if (button && !button.matches(cardButton)) return button.disabled ? null : button;
  return target.closest(sliderItem);
}

export function useDiscoverHoverSound() {
  const audio = useRef<AudioContext>();
  const lastPop = useRef(-Infinity);

  useEffect(() => () => {
    const context = audio.current;
    audio.current = undefined;
    if (context) void context.close().catch(() => {});
  }, []);

  function unlockSound(event: MouseEvent<HTMLElement>) {
    if (!event.isTrusted || !window.AudioContext || audio.current?.state === 'running') return;
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      if (context.state !== 'running') void context.resume().catch(() => {});
    } catch { /* Audio is optional when the device cannot provide a context. */ }
  }

  function playHoverSound(event: PointerEvent<HTMLElement>) {
    const context = audio.current;
    if (event.pointerType !== 'mouse' || context?.state !== 'running' || document.hidden ||
      event.timeStamp - lastPop.current < 55) return;
    const target = soundTarget(event.target);
    if (!target || target === soundTarget(event.relatedTarget)) return;

    const card = target.matches(sliderItem);
    const bounds = target.getBoundingClientRect();
    const across = Math.max(0, Math.min(1, (bounds.left + bounds.width / 2) / window.innerWidth));
    const pitch = card ? 440 * 2 ** (notes[Math.round(across * (notes.length - 1))] / 12) : 630;
    const peak = card ? 0.025 + across * 0.035 : 0.013;
    const duration = card ? 0.09 : 0.045;

    lastPop.current = event.timeStamp;
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    const start = context.currentTime;
    oscillator.type = card ? 'triangle' : 'sine';
    oscillator.frequency.setValueAtTime(pitch, start);
    if (!card) oscillator.frequency.exponentialRampToValueAtTime(420, start + duration);
    volume.gain.setValueAtTime(0.001, start);
    volume.gain.exponentialRampToValueAtTime(peak, start + 0.005);
    volume.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(volume).connect(context.destination);
    oscillator.onended = () => { oscillator.disconnect(); volume.disconnect(); };
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  return { unlockSound, playHoverSound };
}
