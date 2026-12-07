// Kept disconnected from the app while Discover music is paused.
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import trackUrl from './discover-focus.mp3';

const preferenceKey = 'lumiere:discover-music-muted';

export function useDiscoverMusic(active: boolean) {
  const [muted, setMuted] = useState(() => {
    try { return localStorage.getItem(preferenceKey) === 'true'; }
    catch { return false; }
  });
  const [playing, setPlaying] = useState(false);
  const trackRef = useRef<HTMLAudioElement>();

  const play = useCallback(() => {
    let track = trackRef.current;
    if (!track) {
      track = new Audio(trackUrl);
      track.loop = true;
      track.volume = 0.32;
      track.onplaying = () => setPlaying(true);
      track.onpause = () => setPlaying(false);
      track.onerror = () => setPlaying(false);
      trackRef.current = track;
    }
    if (track.paused) void track.play().catch(() => {});
  }, []);

  useEffect(() => {
    if (active && !muted) play();
    else trackRef.current?.pause();
  }, [active, muted, play]);

  useEffect(() => () => {
    const track = trackRef.current;
    if (!track) return;
    track.onplaying = track.onpause = track.onerror = null;
    track.pause();
    track.removeAttribute('src');
    track.load();
    trackRef.current = undefined;
  }, []);

  function startOnInteraction(event: MouseEvent<HTMLElement>) {
    if (!event.isTrusted || muted ||
      (event.target instanceof Element && event.target.closest('[data-discover-music]'))) return;
    play();
  }

  function toggle() {
    const next = playing;
    setMuted(next);
    try { localStorage.setItem(preferenceKey, String(next)); }
    catch { /* Keep the choice for this app session if storage is unavailable. */ }
    if (next) trackRef.current?.pause();
    else play();
  }

  return { playing, startOnInteraction, toggle };
}
