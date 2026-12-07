import { SignalLight } from './SignalLight';
import { Truck, Zap, User, Bot, Forklift } from 'lucide-react';

const VEHICLE_ICONS = {
  EMERGENCY: <Zap size={12} className="text-red-400" />,
  TRUCK: <Truck size={12} className="text-blue-400" />,
  FORKLIFT: <Forklift size={12} className="text-yellow-400" />,
  EMPLOYEE_VEHICLE: <User size={12} className="text-green-400" />,
  AGV: <Bot size={12} className="text-purple-400" />,
};

export function DirectionLane({ direction, desired, actual, queue = [] }) {
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg p-3 flex flex-col gap-2 min-w-[130px]">
      <div className="text-xs font-bold text-slate-300 tracking-widest">{direction}</div>

      <div className="flex gap-3">
        <div className="flex flex-col items-center gap-1">
          <span className="text-[10px] text-slate-500">DESIRED</span>
          <SignalLight signal={desired} />
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-[10px] text-slate-500">ACTUAL</span>
          <SignalLight signal={actual} />
        </div>
      </div>

      <div className="border-t border-slate-700 pt-2">
        <div className="text-[10px] text-slate-500 mb-1">QUEUE ({queue.length})</div>
        <div className="flex flex-wrap gap-1">
          {queue.length === 0 && <span className="text-[10px] text-slate-600">empty</span>}
          {queue.map((v, i) => (
            <div key={i} className="flex items-center gap-1 bg-slate-700 rounded px-1 py-0.5">
              {VEHICLE_ICONS[v.vehicle_type] || <User size={12} />}
              <span className="text-[9px] text-slate-400 font-mono">{v.vehicle_id?.slice(-4)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
