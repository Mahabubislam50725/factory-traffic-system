import { DirectionLane } from './DirectionLane';
import { ModeBadge } from './StatusBadge';

const DIRECTIONS = ['NORTH', 'SOUTH', 'EAST', 'WEST'];

export function IntersectionView({ junction }) {
  if (!junction) return <div className="text-slate-500 text-sm">No junction selected</div>;

  const { desiredSignals = {}, actualSignals = {}, queues = {}, mode, name, activeTransition } = junction;

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-xl p-4">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-white">{name}</h2>
          <span className="text-xs text-slate-500 font-mono">{junction.junctionId}</span>
        </div>
        <div className="flex items-center gap-2">
          <ModeBadge mode={mode} />
          {activeTransition && (
            <span className="text-xs bg-yellow-900 text-yellow-300 border border-yellow-700 px-2 py-1 rounded font-mono animate-pulse">
              {activeTransition.phase}
            </span>
          )}
        </div>
      </div>

      {/* Intersection grid */}
      <div className="grid grid-cols-2 gap-3">
        {DIRECTIONS.map(dir => (
          <DirectionLane
            key={dir}
            direction={dir}
            desired={desiredSignals[dir]}
            actual={actualSignals[dir]}
            queue={queues[dir] || []}
          />
        ))}
      </div>

      {/* Controller status */}
      <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
        <span>Controller:</span>
        <span className={`font-mono font-bold ${
          junction.controllerStatus === 'ONLINE' ? 'text-green-400' :
          junction.controllerStatus === 'OFFLINE' ? 'text-red-400' : 'text-yellow-400'
        }`}>{junction.controllerStatus || 'UNKNOWN'}</span>
        {junction.pendingCommandId && (
          <span className="text-yellow-500 animate-pulse">⏳ Awaiting ACK</span>
        )}
      </div>
    </div>
  );
}
