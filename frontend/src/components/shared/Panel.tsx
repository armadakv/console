import { clsx } from 'clsx';
import React from 'react';

interface PanelProps {
  className?: string;
  children: React.ReactNode;
}

export const Panel: React.FC<PanelProps> = ({ className, children }) => (
  <div
    className={clsx(
      'bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col',
      className,
    )}
  >
    {children}
  </div>
);

interface PanelHeaderProps {
  icon?: React.ReactNode;
  title?: React.ReactNode;
  className?: string;
  onClick?: () => void;
  children?: React.ReactNode;
}

// Compact toolbar strip used as the header of every panel.
export const PanelHeader: React.FC<PanelHeaderProps> = ({
  icon,
  title,
  className,
  onClick,
  children,
}) => (
  <div
    className={clsx(
      'flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 border-b border-slate-800 bg-slate-800/50 text-xs shrink-0',
      onClick && 'cursor-pointer select-none',
      className,
    )}
    onClick={onClick}
  >
    {title && (
      <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
        {icon && <span className="text-slate-400 [&>svg]:w-3.5 [&>svg]:h-3.5">{icon}</span>}
        {title}
      </h2>
    )}
    {children}
  </div>
);

export const ToolbarSpacer: React.FC = () => <div className="flex-1" />;
