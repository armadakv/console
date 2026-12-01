import { clsx } from 'clsx';
import React from 'react';

interface ToolbarButtonProps extends React.ComponentProps<'button'> {
  active?: boolean;
  variant?: 'default' | 'primary' | 'danger';
}

const VARIANT_CLS = {
  default: 'border-slate-700 text-slate-300 hover:bg-slate-800',
  primary: 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700',
  danger: 'border-red-600 bg-red-600 text-white hover:bg-red-700',
};

export const ToolbarButton: React.FC<ToolbarButtonProps> = ({
  active,
  variant = 'default',
  className,
  children,
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    className={clsx(
      'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed [&>svg]:w-3.5 [&>svg]:h-3.5',
      active ? 'border-blue-500/50 bg-blue-500/10 text-blue-300' : VARIANT_CLS[variant],
      className,
    )}
    {...props}
  >
    {children}
  </button>
);
