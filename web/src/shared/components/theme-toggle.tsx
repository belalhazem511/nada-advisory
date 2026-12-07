'use client';
import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

function getSystemTheme(): Theme {
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  try {
    localStorage.setItem('nada-theme', theme);
  } catch {}
}

export default function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [theme, setTheme] = useState<Theme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const saved = (() => {
      try {
        return localStorage.getItem('nada-theme') as Theme | null;
      } catch {
        return null;
      }
    })();
    const next = saved === 'light' || saved === 'dark' ? saved : getSystemTheme();
    applyTheme(next);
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
        const next = theme === 'dark' ? 'light' : 'dark';
        const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
        const update = () => { applyTheme(next); setTheme(next); };
        if (doc.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(update);
        else {
          update();
          if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            document.body.animate([{ opacity: 0.82 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
          }
        }
      }}
    >
      <span className="theme-toggle-track" aria-hidden="true">
        <span className="theme-toggle-icon sun">☼</span>
        <span className="theme-toggle-thumb" />
        <span className="theme-toggle-icon moon">◐</span>
      </span>
      {!compact && <span className="theme-toggle-label">{mounted ? (theme === 'dark' ? 'Dark' : 'Light') : 'Theme'}</span>}
    </button>
  );
}
