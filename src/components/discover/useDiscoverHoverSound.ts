import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const sliderItem = '.discover-pick, .discover-category, .discover-book-card';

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
      event.timeStamp - lastPop.current < 100 || !(event.target instanceof Element)) return;
    const item = event.target.closest(sliderItem);
    if (!item || (event.relatedTarget instanceof Node && item.contains(event.relatedTarget))) return;

    lastPop.current = event.timeStamp;
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    const start = context.currentTime;
    oscillator.frequency.setValueAtTime(490, start);
    oscillator.frequency.exponentialRampToValueAtTime(220, start + 0.055);
    volume.gain.setValueAtTime(0.001, start);
    volume.gain.exponentialRampToValueAtTime(0.045, start + 0.006);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.065);
    oscillator.connect(volume).connect(context.destination);
    oscillator.onended = () => { oscillator.disconnect(); volume.disconnect(); };
    oscillator.start(start);
    oscillator.stop(start + 0.07);
  }

  return { unlockSound, playHoverSound };
}
