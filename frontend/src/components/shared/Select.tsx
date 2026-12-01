import { clsx } from 'clsx';
import { Check, ChevronDown } from 'lucide-react';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  id?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  size?: 'sm' | 'xs';
  className?: string;
}

interface Position {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
}

const GAP = 4;
const MAX_LIST_HEIGHT = 256;
const OPTION_HEIGHT = 32;

export const Select: React.FC<SelectProps> = ({
  id,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  emptyText = 'No options',
  disabled,
  size = 'sm',
  className,
}) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<Position | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find((o) => o.value === value);

  const place = useCallback(() => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const needed = Math.min(MAX_LIST_HEIGHT, options.length * OPTION_HEIGHT + 2 * GAP);
    // Open upwards when the list doesn't fit below, e.g. in the watch drawer.
    setPos(
      below < needed && r.top > below
        ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + GAP }
        : { left: r.left, width: r.width, top: r.bottom + GAP },
    );
  }, [options.length]);

  const openList = () => {
    if (disabled) return;
    place();
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const choose = (i: number) => {
    const o = options[i];
    if (o && o.value !== value) onChange(o.value);
    close();
  };

  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) =>
      t instanceof Node && (buttonRef.current?.contains(t) || listRef.current?.contains(t));
    const onPointerDown = (e: MouseEvent) => {
      if (!inside(e.target)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!inside(e.target)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    const last = options.length - 1;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((i) => Math.min(last, i + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case 'Home':
        e.preventDefault();
        setActive(0);
        break;
      case 'End':
        e.preventDefault();
        setActive(last);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(active);
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        close();
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  };

  const xs = size === 'xs';
  const optionId = (i: number) => `${listId}-${i}`;

  return (
    <div className={clsx('min-w-0', className)}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options.length ? optionId(active) : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={clsx(
          'flex w-full items-center justify-between gap-2 rounded-lg border bg-slate-800 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed',
          open
            ? 'border-transparent ring-2 ring-blue-500'
            : 'border-slate-700 hover:border-slate-600',
          xs ? 'px-2 py-1 text-xs' : 'px-3 py-2 text-sm',
        )}
      >
        <span className={clsx('truncate', selected ? 'text-slate-100' : 'text-slate-500')}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown
          aria-hidden
          className={clsx(
            'shrink-0 text-slate-400 transition-transform',
            open && 'rotate-180',
            xs ? 'w-3.5 h-3.5' : 'w-4 h-4',
          )}
        />
      </button>
      {open &&
        pos &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-labelledby={id}
            style={{
              left: pos.left,
              minWidth: pos.width,
              top: pos.top,
              bottom: pos.bottom,
              maxHeight: MAX_LIST_HEIGHT,
            }}
            className={clsx(
              'fixed z-50 overflow-auto rounded-lg border border-slate-700 bg-slate-800 py-1 shadow-xl shadow-black/40',
              xs ? 'text-xs' : 'text-sm',
            )}
          >
            {options.length === 0 ? (
              <li className="px-3 py-1.5 text-slate-500">{emptyText}</li>
            ) : (
              options.map((o, i) => (
                <li
                  key={o.value}
                  id={optionId(i)}
                  role="option"
                  aria-selected={o.value === value}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                  className={clsx(
                    'flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5',
                    i === active ? 'bg-slate-700/70 text-white' : 'text-slate-200',
                  )}
                >
                  <span className="truncate">{o.label}</span>
                  {o.value === value && (
                    <Check aria-hidden className="w-3.5 h-3.5 shrink-0 text-blue-400" />
                  )}
                </li>
              ))
            )}
          </ul>,
          document.body,
        )}
    </div>
  );
};
