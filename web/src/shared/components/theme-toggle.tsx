'use client';
import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

function applyTheme(theme: Theme, remember = true) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  try {
    if (remember) localStorage.setItem('nada-theme-choice', theme);
  } catch {}
}

export default function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [theme, setTheme] = useState<Theme>('light');
  const [switching,setSwitching]=useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const saved = (() => {
      try {
        return localStorage.getItem('nada-theme-choice') as Theme | null;
      } catch {
        return null;
      }
    })();
    const next = saved === 'dark' ? 'dark' : 'light';
    applyTheme(next, false);
    setTheme(next);
    setMounted(true);
  }, []);

  return (
    <button
      type="button"
      className={`theme-toggle${compact ? ' compact' : ''}`}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={theme === 'dark'}
      onClick={() => {
        if(switching)return;
        const next = theme === 'dark' ? 'light' : 'dark';
        const doc = document as Document & { startViewTransition?: (update: () => void) => {finished:Promise<unknown>} };
        const update = () => { applyTheme(next); setTheme(next); };
        if (doc.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          setSwitching(true);
          // Marks the transition as a theme swap so route-transition CSS stays out of the way.
          document.documentElement.dataset.vt = 'theme';
          const release = () => { setSwitching(false); delete document.documentElement.dataset.vt; };
          try {
            const transition = doc.startViewTransition(update);
            void transition.finished.catch(() => {}).finally(release);
          } catch {
            update();
            release();
          }
        }
        else {
          update();
          if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            document.body.animate([{ opacity: 0.82 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
          }
        }
      }}
    >
      <span className="theme-toggle-track" aria-hidden="true">
        <span className="theme-toggle-thumb" />
        <span className="theme-toggle-icon sun"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg></span>
        <span className="theme-toggle-icon moon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20.5 14.2A8.8 8.8 0 0 1 9.8 3.5 9 9 0 1 0 20.5 14.2Z"/></svg></span>
      </span>
      {!compact && <span className="theme-toggle-label">{mounted ? (theme === 'dark' ? 'Dark' : 'Light') : 'Theme'}</span>}
    </button>
  );
}
