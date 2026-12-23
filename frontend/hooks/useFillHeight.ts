import { useLayoutEffect, useRef } from 'react';

/** Hauteur d'un élément = espace restant jusqu'au bas de la fenêtre (moins `reserve` px), pour tout voir sans défiler. */
export function useFillHeight<T extends HTMLElement>(reserve: number, min = 140) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (el) el.style.height = `${Math.max(min, Math.floor(window.innerHeight - el.getBoundingClientRect().top - reserve))}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  });
  return ref;
}
