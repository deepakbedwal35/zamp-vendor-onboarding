// Light/dark theme, remembered per browser (used by components/Layout.jsx).
import { useCallback, useEffect, useState } from 'react';

const KEY = 'invoicecheck:theme';

/**
 * @typedef {'light' | 'dark'} Theme
 */

/**
 * The theme to start in: the stored choice if there is one, otherwise whatever the
 * operating system is set to.
 *
 * Wrapped in try/catch because reading localStorage throws outright in a browser
 * configured to block site data, and a theme preference is not worth a blank page.
 *
 * @returns {Theme}
 */
export function initialTheme() {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Storage unavailable: fall through to the system preference.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * @param {Theme} theme
 * @returns {void}
 */
function apply(theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

// Applied before React mounts, so the first paint is already the right colour and
// there is no flash of the wrong theme.
apply(initialTheme());

export function useTheme() {
  const [theme, setTheme] = useState(initialTheme);

  useEffect(() => {
    apply(theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // The theme still applies for this page; it just will not be remembered.
    }
  }, [theme]);

  const toggle = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);
  return { theme, toggle };
}
