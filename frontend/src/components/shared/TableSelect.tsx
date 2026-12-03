import React from 'react';

import { Select } from './Select';

import { useTables } from '@/hooks/useApi';

interface TableSelectProps {
  id: string;
  value: string;
  onChange: (table: string) => void;
  disabled?: boolean;
  label?: string;
  size?: 'sm' | 'xs';
  className?: string;
}

export const TableSelect: React.FC<TableSelectProps> = ({
  id,
  value,
  onChange,
  disabled,
  label = 'Table',
  size = 'sm',
  className,
}) => {
  const { data: tables, isLoading } = useTables();
  return (
    <div className={className}>
      <label
        htmlFor={id}
        className={
          size === 'xs'
            ? 'sr-only'
            : 'block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wide'
        }
      >
        {label}
      </label>
      <Select
        id={id}
        value={value}
        options={(tables ?? []).map((t) => ({ value: t.name, label: t.name }))}
        onChange={onChange}
        placeholder="Select a table"
        emptyText="No tables"
        disabled={isLoading || disabled}
        size={size}
      />
    </div>
  );
};
