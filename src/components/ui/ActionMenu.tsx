'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useCallback, useEffect, useId, useRef, useState, type ElementType } from 'react';
import { MdMoreVert } from 'react-icons/md';

import { easeOutFast } from '@/configs/motion';

export interface ActionMenuItem {
  key: string;
  label: string;
  description?: string;
  icon?: ElementType;
  onSelect: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  /** Extra classes on the item, e.g. `sm:hidden` when a visible button already covers it. */
  className?: string;
}

interface ActionMenuProps {
  items: ActionMenuItem[];
  label?: string;
  /** 'ghost': borderless trigger, for rows where a boxed button is too loud. */
  variant?: 'default' | 'ghost';
}

/** Room the menu needs below its trigger before it opens upwards instead. */
const FLIP_THRESHOLD_PX = 240;

/**
 * Overflow ("⋯") menu following the WAI-ARIA menu button pattern:
 * Enter/Space/ArrowDown open and focus the first item, arrows move, Home/End
 * jump, Escape and Tab close, focus returns to the trigger, and a click
 * outside closes it.
 *
 * Rare or destructive actions live here so they stop competing with daily
 * ones ("Zerar temporada" used to be a red button next to "Atualizar").
 */
export default function ActionMenu({
  items,
  label = 'Mais ações',
  variant = 'default',
}: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const enabledItems = useCallback(
    () =>
      [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])].filter(
        (item) => !item.disabled && item.offsetParent !== null
      ),
    []
  );

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  // Focus the first item once the menu is in the DOM.
  useEffect(() => {
    if (open) enabledItems()[0]?.focus();
  }, [open, enabledItems]);

  // Outside click closes without stealing focus back.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, close]);

  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    const list = enabledItems();
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (next: number) => list[(next + list.length) % list.length]?.focus();

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusAt(list.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation(); // do not also trigger page-level Escape shortcuts
        close();
        break;
      case 'Tab':
        close(false);
        break;
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          const rect = triggerRef.current?.getBoundingClientRect();
          setOpenUp(Boolean(rect && window.innerHeight - rect.bottom < FLIP_THRESHOLD_PX));
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={
          variant === 'ghost'
            ? 'grid size-9 place-items-center rounded-lg text-slate-400 focus-ring transition-colors hover:bg-slate-100 hover:text-slate-700 aria-expanded:bg-slate-100 aria-expanded:text-slate-700'
            : 'grid size-10 place-items-center rounded-xl border border-slate-200 bg-surface text-slate-600 focus-ring transition-colors hover:bg-slate-50 hover:text-slate-900 sm:size-9'
        }>
        <MdMoreVert aria-hidden className="text-lg" />
      </button>

      <AnimatePresence>
        {open && (
          <m.div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={label}
            onKeyDown={onMenuKeyDown}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={easeOutFast}
            className={`absolute right-0 z-50 w-64 rounded-xl border border-slate-200 bg-surface p-1.5 text-left shadow-overlay ${
              openUp ? 'bottom-full mb-2 origin-bottom-right' : 'top-full mt-2 origin-top-right'
            }`}>
            {items.map((item) => {
              const Icon = item.icon;
              const danger = item.tone === 'danger';
              return (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  disabled={item.disabled}
                  onClick={() => {
                    close();
                    item.onSelect();
                  }}
                  className={`flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 ${
                    danger
                      ? 'text-red-700 hover:bg-red-50 focus:bg-red-50'
                      : 'text-slate-700 hover:bg-slate-100 focus:bg-slate-100'
                  } ${item.className ?? ''}`}>
                  {Icon && (
                    <Icon
                      aria-hidden
                      className={`mt-0.5 shrink-0 text-base ${danger ? 'text-red-500' : 'text-slate-400'}`}
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block font-medium">{item.label}</span>
                    {item.description && (
                      <span
                        className={`mt-0.5 block text-xs ${danger ? 'text-red-600/80' : 'text-slate-500'}`}>
                        {item.description}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
