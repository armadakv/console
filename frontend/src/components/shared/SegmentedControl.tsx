import { clsx } from 'clsx';
import React from 'react';

interface SegmentedControlProps<T extends string> {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  size?: 'sm' | 'xs';
  label?: string;
  className?: string;
}

export const SegmentedControl = <T extends string>({
  options,
  value,
  onChange,
  disabled,
  size = 'sm',
  label,
  className,
}: SegmentedControlProps<T>) => (
  <div
    role="group"
    aria-label={label}
    className={clsx('flex rounded-lg border border-slate-700 overflow-hidden', className)}
  >
    {options.map((opt, i) => (
      <button
        key={opt}
        type="button"
        onClick={() => onChange(opt)}
        disabled={disabled}
        aria-pressed={value === opt}
        className={clsx(
          'flex-1 font-medium transition-colors disabled:opacity-50 capitalize',
          size === 'xs' ? 'px-2 py-1 text-[11px]' : 'py-1.5 text-xs',
          i > 0 && 'border-l border-slate-700',
          value === opt
            ? 'bg-violet-600 text-white'
            : 'bg-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-700/60',
        )}
      >
        {opt}
      </button>
    ))}
  </div>
);
