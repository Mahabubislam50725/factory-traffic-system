const MODE_COLORS = {
  AUTOMATIC: 'bg-green-900 text-green-300 border-green-700',
  MANUAL: 'bg-yellow-900 text-yellow-300 border-yellow-700',
  EMERGENCY: 'bg-red-900 text-red-300 border-red-700 animate-pulse',
  DEGRADED: 'bg-orange-900 text-orange-300 border-orange-700',
  FAIL_SAFE: 'bg-red-950 text-red-400 border-red-800',
};

export function ModeBadge({ mode }) {
  const cls = MODE_COLORS[mode] || 'bg-slate-700 text-slate-300 border-slate-600';
  return (
    <span className={`text-xs font-bold px-2 py-1 rounded border font-mono ${cls}`}>
      {mode}
    </span>
  );
}

export function StatusDot({ online }) {
  return (
    <span className={`inline-block w-2 h-2 rounded-full ${online ? 'bg-green-400' : 'bg-red-500'}`} />
  );
}
