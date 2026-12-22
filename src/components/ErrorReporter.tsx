'use client';

import { useEffect } from 'react';

import { describeError, reportClientError } from '@/helpers/client-error-reporter';

/** Known browser noise that is not an app bug. */
const IGNORED = [/ResizeObserver loop/i, /^Script error\.?$/i];

/**
 * Reports uncaught errors and unhandled promise rejections (see
 * client-error-reporter.ts). Errors thrown by scripts from other origins
 * (browser extensions) are ignored.
 */
export default function ErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      if (event.filename && !event.filename.startsWith(window.location.origin)) return;
      const { message, stack } = describeError(event.error ?? event.message);
      if (IGNORED.some((pattern) => pattern.test(message))) return;
      reportClientError({ kind: 'error', message, stack });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const { message, stack } = describeError(event.reason);
      if (IGNORED.some((pattern) => pattern.test(message))) return;
      reportClientError({ kind: 'unhandledrejection', message, stack });
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
