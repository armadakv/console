import type { Unit } from './queries';

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

const fixed = (v: number) => {
  const a = Math.abs(v);
  return a === 0 ? '0' : a < 10 ? v.toFixed(2) : a < 100 ? v.toFixed(1) : v.toFixed(0);
};

export const formatBytes = (v: number) => {
  let i = 0;
  let x = v;
  while (Math.abs(x) >= 1024 && i < BYTE_UNITS.length - 1) {
    x /= 1024;
    i++;
  }
  return `${fixed(x)} ${BYTE_UNITS[i]}`;
};

export const formatCount = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${fixed(v / 1e9)}G`;
  if (a >= 1e6) return `${fixed(v / 1e6)}M`;
  if (a >= 1e4) return `${fixed(v / 1e3)}k`;
  return Number.isInteger(v) ? String(v) : fixed(v);
};

export const formatMs = (v: number) =>
  Math.abs(v) >= 1000 ? `${fixed(v / 1000)} s` : `${fixed(v)} ms`;

export const formatValue = (unit: Unit, v: number | null | undefined): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  switch (unit) {
    case 'reqps':
      return `${fixed(v)} req/s`;
    case 'ops':
      return `${fixed(v)}/s`;
    case 'perMin':
      return `${fixed(v)}/min`;
    case 'ms':
      return formatMs(v);
    case 'percent':
      return `${v.toFixed(1)}%`;
    case 'bytes':
      return formatBytes(v);
    case 'Bps':
      return `${formatBytes(v)}/s`;
    case 'count':
      return formatCount(v);
  }
};

// Shorter labels for chart axes.
export const formatAxis = (unit: Unit, v: number): string => {
  switch (unit) {
    case 'bytes':
    case 'Bps':
      return formatBytes(v);
    case 'percent':
      return `${Math.round(v)}%`;
    case 'ms':
      return formatMs(v);
    default:
      return formatCount(v);
  }
};
