// Live ticking clock hook for running pipeline stage durations (used by pages/RunDetail.jsx).
import { useEffect, useState } from 'react';

/**
 * The current time, ticking every 250 ms while `live`, so running stages count up.
 * @param {boolean} live
 * @returns {number}
 */
export function useNow(live) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [live]);
  return now;
}
