'use client';

import { AnimatePresence, useDragControls } from 'motion/react';
import * as m from 'motion/react-m';
import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MdClose } from 'react-icons/md';

import { overlayVariants, panelVariants, sheetVariants } from '@/configs/motion';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useHydrated } from '@/hooks/useHydrated';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useScrollLock } from '@/hooks/useScrollLock';

const SIZES = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-2xl',
} as const;

/**
 * Open modals, innermost last. A confirmation can open on top of another
 * modal (e.g. "Descartar alterações?" over the observation editor); only the
 * top one may react to Escape, or one key press would close both.
 */
const modalStack: object[] = [];

interface IModalProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: string;
  description?: string;
  icon?: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof SIZES;
  showClose?: boolean;
  /** Set false for irreversible flows that must be answered explicitly. */
  dismissible?: boolean;
}

export default function Modal({
  open,
  onClose,
  children,
  title,
  description,
  icon,
  footer,
  size = 'md',
  showClose = true,
  dismissible = true,
}: IModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  /**
   * `useHydrated()` replaces `useEffect(() => setMounted(true), [])`.
   *
   * That pattern wrote state during the commit phase on every mount, which
   * react-hooks/set-state-in-effect flags as a cascading render. The hook wraps
   * useSyncExternalStore instead: getServerSnapshot returns false so SSR and
   * the hydration pass agree, then getSnapshot returns true afterwards — same
   * "is the DOM available for createPortal" signal, zero setState.
   */
  const mounted = useHydrated();
  const isMobile = useMediaQuery('(max-width: 639px)');
  const dragControls = useDragControls();
  const containerRef = useRef<HTMLDivElement>(null);

  useScrollLock(open);
  useFocusTrap(panelRef, open);
  useVisualViewportFit(containerRef, panelRef, open && mounted);

  const requestClose = useCallback(() => {
    if (dismissible) onClose();
  }, [dismissible, onClose]);

  // The Escape listener below must not re-subscribe when requestClose
  // changes, or this modal would move to the top of the stack.
  const requestCloseRef = useRef(requestClose);
  useEffect(() => {
    requestCloseRef.current = requestClose;
  }, [requestClose]);

  const stackToken = useRef({});

  /**
   * Escape-to-close, for the topmost modal only. This effect only subscribes
   * to an external system and calls back into React from the event handler.
   */
  useEffect(() => {
    if (!open) return;

    const token = stackToken.current;
    modalStack.push(token);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && modalStack.at(-1) === token) requestCloseRef.current();
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const index = modalStack.lastIndexOf(token);
      if (index !== -1) modalStack.splice(index, 1);
    };
  }, [open]);

  // createPortal needs a real document; bail out until hydration completes.
  if (!mounted) return null;

  /** Phones: forms get a compact header (icon beside the title) instead of
   * the centred stack, which used ~40% of the first screen on its own. Short
   * alerts (`sm`) keep the centred layout. */
  const compactHeader = size !== 'sm';
  const hasHeader = Boolean(icon || title || description);

  return createPortal(
    <AnimatePresence>
      {open && (
        /* Height follows the visual viewport (see useVisualViewportFit), so a
           phone keyboard shrinks the sheet instead of covering its bottom. */
        <div
          ref={containerRef}
          className="fixed inset-x-0 top-0 z-50 flex h-dvh items-end justify-center sm:items-center sm:p-4">
          <m.div
            role="presentation"
            onClick={requestClose}
            variants={overlayVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="absolute inset-0 bg-black/50"
          />

          <m.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-describedby={description ? descriptionId : undefined}
            tabIndex={-1}
            /* Bottom sheet on phones, centred dialog from `sm` up. */
            variants={isMobile ? sheetVariants : panelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            /* Only the header drags the sheet: when the whole panel listened,
               a swipe meant to scroll the form dragged (and closed) it. */
            drag={isMobile && dismissible ? 'y' : false}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.5 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 500) requestClose();
            }}
            className={`relative flex max-h-[calc(100%-max(1rem,env(safe-area-inset-top)))] w-full flex-col overflow-clip rounded-t-2xl bg-surface shadow-overlay outline-none sm:max-h-[min(92dvh,100%)] sm:rounded-2xl ${SIZES[size]}`}>
            {/* Pinned header: the grab handle, the title and the close button
                stay in view while the body scrolls. */}
            <div
              onPointerDown={(event) => {
                if (isMobile && dismissible) dragControls.start(event);
              }}
              className={`relative shrink-0 touch-none sm:touch-auto ${hasHeader ? '' : 'h-10 sm:h-0'}`}>
              <span
                aria-hidden
                className="mx-auto mt-2.5 block h-1 w-10 rounded-full bg-slate-200 sm:hidden"
              />

              {showClose && dismissible && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar"
                  className="absolute top-2 right-2 z-10 grid size-10 place-items-center rounded-lg text-xl text-slate-400 focus-ring transition-colors hover:bg-slate-100 hover:text-slate-700 sm:top-3 sm:right-3 sm:size-9 sm:text-base">
                  <MdClose aria-hidden />
                </button>
              )}

              {hasHeader && (
                <header
                  className={`flex gap-3 px-5 pt-3 pb-3 sm:flex-col sm:items-center sm:px-6 sm:pt-6 sm:pb-0 sm:text-center ${
                    compactHeader
                      ? 'items-start pr-14 text-left sm:pr-6'
                      : 'flex-col items-center text-center'
                  }`}>
                  {icon && (
                    <span
                      className={
                        compactHeader ? 'shrink-0 max-sm:[&>*]:size-10 max-sm:[&>*]:rounded-xl' : ''
                      }>
                      {icon}
                    </span>
                  )}
                  {(title || description) && (
                    <div
                      className={`flex min-w-0 flex-col gap-1 ${compactHeader ? 'max-sm:pt-0.5' : ''}`}>
                      {title && (
                        <h3
                          id={titleId}
                          className="text-base font-semibold text-slate-900 sm:text-lg">
                          {title}
                        </h3>
                      )}
                      {description && (
                        <p
                          id={descriptionId}
                          className="text-xs leading-relaxed text-slate-600 sm:text-sm">
                          {description}
                        </p>
                      )}
                    </div>
                  )}
                </header>
              )}
            </div>

            {/* Scrolling body. --modal-pad lets `modal-actions` (globals.css)
                bleed to the edges and stick to the bottom of this area. */}
            <div
              className={`flex min-h-0 scrollbar-slim flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-(--modal-pad) [--modal-pad:1.25rem] sm:[--modal-pad:1.5rem] ${
                hasHeader ? 'pt-2 sm:pt-4' : ''
              }`}>
              {children}
            </div>

            {footer && (
              <footer className="shrink-0 border-t border-slate-100 bg-slate-50/80 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-6">
                {footer}
              </footer>
            )}
          </m.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

/**
 * Fits the modal layer to the visual viewport while open.
 *
 * Phone keyboards do not resize the layout viewport (Android Chrome 108+,
 * iOS Safari), so a `fixed inset-0` sheet kept its full height and the
 * keyboard covered its bottom: the action buttons and the field being typed
 * in. Following `visualViewport` keeps the whole sheet above the keyboard.
 * Writes styles directly (no state), like the other DOM-subscription hooks.
 */
function useVisualViewportFit(
  containerRef: React.RefObject<HTMLDivElement | null>,
  panelRef: React.RefObject<HTMLDivElement | null>,
  active: boolean
) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) return;

    let frame = 0;
    let lastHeight = viewport.height;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const container = containerRef.current;
        if (!container) return;
        container.style.height = `${viewport.height}px`;
        container.style.transform = `translateY(${viewport.offsetTop}px)`;

        // (The panel is overflow-clip, not hidden: a hidden box can still be
        // scrolled by scrollIntoView, which pushed the pinned header away.)
        // The sheet just got shorter (keyboard opened): keep the field being
        // typed in visible. Only on shrink, so it never fights a scroll.
        const shrank = viewport.height < lastHeight - 1;
        lastHeight = viewport.height;
        const focused = document.activeElement;
        if (
          shrank &&
          focused instanceof HTMLElement &&
          panelRef.current?.contains(focused) &&
          focused.matches('input, textarea, select')
        ) {
          focused.scrollIntoView({ block: 'center' });
        }
      });
    };

    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, [active, containerRef, panelRef]);
}
