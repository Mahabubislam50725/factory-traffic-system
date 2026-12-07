export function SignalLight({ signal, label, size = 'md' }) {
  const cls = {
    GREEN: 'signal-green',
    YELLOW: 'signal-yellow',
    RED: 'signal-red',
  }[signal] || 'signal-off';

  const sz = size === 'sm' ? 'w-4 h-4' : 'w-6 h-6';

  return (
    <div className="flex items-center gap-2">
      <div className={`${sz} rounded-full ${cls} transition-all duration-300`} />
      {label && <span className="text-xs text-slate-400 font-mono">{label}</span>}
    </div>
  );
}
