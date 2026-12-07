import { Activity, Car, AlertTriangle, Cpu, Wifi, WifiOff } from 'lucide-react';
import { useSocket } from '../context/SocketContext';

export function DashboardStats({ junctions }) {
  const { connected } = useSocket();

  const totalVehicles = junctions.reduce((s, j) =>
    s + Object.values(j.queues || {}).reduce((a, q) => a + q.length, 0), 0);

  const emergencyCount = junctions.filter(j => j.mode === 'EMERGENCY').length;
  const degradedCount = junctions.filter(j => j.mode === 'DEGRADED' || j.mode === 'FAIL_SAFE').length;

  const stat = (icon, label, value, color = 'text-white') => (
    <div className="bg-slate-800 border border-slate-700 rounded-lg p-3 flex items-center gap-3">
      <div className="text-slate-500">{icon}</div>
      <div>
        <div className={`text-xl font-bold ${color}`}>{value}</div>
        <div className="text-[10px] text-slate-500 tracking-wider">{label}</div>
      </div>
    </div>
  );

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
      {stat(<Activity size={20} />, 'JUNCTIONS', junctions.length)}
      {stat(<Car size={20} />, 'WAITING VEHICLES', totalVehicles)}
      {stat(<AlertTriangle size={20} />, 'EMERGENCY ACTIVE', emergencyCount, emergencyCount > 0 ? 'text-red-400' : 'text-white')}
      {stat(<Cpu size={20} />, 'DEGRADED', degradedCount, degradedCount > 0 ? 'text-orange-400' : 'text-white')}
      {stat(
        connected ? <Wifi size={20} className="text-green-400" /> : <WifiOff size={20} className="text-red-400" />,
        'REALTIME',
        connected ? 'LIVE' : 'OFFLINE',
        connected ? 'text-green-400' : 'text-red-400'
      )}
      {stat(<Activity size={20} />, 'SYSTEM', degradedCount > 0 ? 'DEGRADED' : 'HEALTHY',
        degradedCount > 0 ? 'text-orange-400' : 'text-green-400')}
    </div>
  );
}
