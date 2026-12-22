'use client';

import { useState } from 'react';
import { MdUndo } from 'react-icons/md';
import { toast, type ToastContentProps } from 'react-toastify';

/** Long enough to notice a slip, short enough not to pile up. */
const UNDO_WINDOW_MS = 7000;

interface UndoToastProps extends Partial<ToastContentProps> {
  message: string;
  onUndo: () => Promise<unknown> | void;
}

/**
 * Success toast with a "Desfazer" button.
 *
 * Frequent, reversible actions (one toggle, one observation edit) get this
 * instead of a confirmation modal: a modal on every tap would slow the daily
 * work down, while a mis-tap is still one tap away from being reverted.
 * Destructive or wide actions keep their confirmation modal.
 */
function UndoToast({ message, onUndo, closeToast }: UndoToastProps) {
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex items-center gap-3">
      <span className="min-w-0 flex-1 text-sm">{message}</span>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onUndo();
          } finally {
            closeToast?.();
          }
        }}
        className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-white/40 bg-white/15 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none disabled:opacity-60">
        <MdUndo aria-hidden className="text-base" />
        {busy ? 'Desfazendo…' : 'Desfazer'}
      </button>
    </div>
  );
}

export function showUndoToast(message: string, onUndo: () => Promise<unknown> | void): void {
  toast.success((props) => <UndoToast {...props} message={message} onUndo={onUndo} />, {
    autoClose: UNDO_WINDOW_MS,
    // The undo button is the point of this toast: keep it on screen while
    // the pointer is on it, and do not let a tap on the body dismiss it.
    pauseOnHover: true,
    closeOnClick: false,
  });
}
