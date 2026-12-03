import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_WARNING_MS = 60 * 1000;
const ACTIVITY_THROTTLE_MS = 1000;

export function useIdleTimeout({
  enabled,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  warningMs = DEFAULT_WARNING_MS,
  onTimeout,
  onStaySignedIn,
}) {
  const [showWarning, setShowWarning] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(Math.ceil(warningMs / 1000));

  const warnTimerRef = useRef(null);
  const expireTimerRef = useRef(null);
  const countdownRef = useRef(null);
  const lastActivityRef = useRef(0);
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  const clearAllTimers = useCallback(() => {
    if (warnTimerRef.current) {
      clearTimeout(warnTimerRef.current);
      warnTimerRef.current = null;
    }
    if (expireTimerRef.current) {
      clearTimeout(expireTimerRef.current);
      expireTimerRef.current = null;
    }
    if (countdownRef.current) {
      clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
  }, []);

  const scheduleTimers = useCallback(() => {
    clearAllTimers();
    setShowWarning(false);
    setSecondsRemaining(Math.ceil(warningMs / 1000));

    if (!enabled) return;

    const warnDelay = Math.max(0, timeoutMs - warningMs);

    warnTimerRef.current = setTimeout(() => {
      setShowWarning(true);
      const expiresAt = Date.now() + warningMs;
      setSecondsRemaining(Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000)));
      countdownRef.current = setInterval(() => {
        const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
        setSecondsRemaining(left);
      }, 1000);
    }, warnDelay);

    expireTimerRef.current = setTimeout(() => {
      clearAllTimers();
      setShowWarning(false);
      onTimeoutRef.current?.();
    }, timeoutMs);
  }, [clearAllTimers, enabled, timeoutMs, warningMs]);

  const staySignedIn = useCallback(async () => {
    scheduleTimers();
    if (onStaySignedIn) {
      try {
        await onStaySignedIn();
      } catch {
        // Ignore ping errors; auth client handles 401 if expired.
      }
    }
  }, [onStaySignedIn, scheduleTimers]);

  useEffect(() => {
    if (!enabled) {
      clearAllTimers();
      setShowWarning(false);
      return undefined;
    }

    scheduleTimers();

    const handleActivity = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastActivityRef.current < ACTIVITY_THROTTLE_MS) return;
      lastActivityRef.current = now;
      scheduleTimers();
    };

    const events = ['mousemove', 'keydown', 'pointerdown', 'scroll', 'visibilitychange'];
    for (const ev of events) {
      window.addEventListener(ev, handleActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', handleActivity);

    return () => {
      clearAllTimers();
      for (const ev of events) {
        window.removeEventListener(ev, handleActivity);
      }
      document.removeEventListener('visibilitychange', handleActivity);
    };
  }, [clearAllTimers, enabled, scheduleTimers]);

  return { showWarning, secondsRemaining, staySignedIn };
}
