'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// ASK AGAIN, QUIETLY. The home screen is rendered on the server from the log; this re-asks on a
// timer and whenever the tab comes back into view, so the count is current when someone looks.
// It renders nothing and holds no data: the server's answer is the only state there is.
export function Refresher({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = (): void => {
      // A hidden tab does not need a fresh answer; it gets one the moment it is shown.
      if (document.visibilityState === 'visible') router.refresh();
    };
    const timer = window.setInterval(tick, everyMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [router, everyMs]);
  return null;
}
