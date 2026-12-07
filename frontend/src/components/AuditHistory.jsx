import { useState, useEffect, useCallback } from 'react';
import { getHistory } from '../services/api';

const EVENT_TYPES = ['', 'VEHICLE_ARRIVED', 'VEHICLE_CLEARED', 'EMERGENCY_PREEMPTION',
  'MANUAL_OVERRIDE_ACTIVATED', 'RETURN_TO_AUTOMATIC', 'TRANSITION_COMPLETE',
  'CONTROLLER_ACK', 'CONTROLLER_NACK', 'CONTROLLER_OFFLINE', 'CONTROLLER_TIMEOUT'];
const DIRECTIONS = ['', 'NORTH', 'SOUTH', 'EAST', 'WEST'];
const MODES = ['', 'AUTOMATIC', 'MANUAL', 'EMERGENCY', 'DEGRADED', 'FAIL_SAFE'];

export function AuditHistory({ junctionId }) {
  const [logs, setLogs] = useState([]);
  const [filters, setFilters] = useState({ event_type: '', direction: '', mode: '', from: '', to: '' });
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!junctionId) return;
    setLoading(true);
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      const { data } = await getHistory(junctionId, { ...params, limit: 100 });
      setLogs(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [junctionId, filters]);

  useEffect(() => { load(); }, [load]);

  const setFilter = (k, v) => setFilters(f => ({ ...f, [k]: v }));

  const sel = (key, opts) => (
    <select value={filters[key]} onChange={e => setFilter(key, e.target.value)}
      className="bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1">
      {opts.map(o => <option key={o} value={o}>{o || `All ${key}`}</option>)}
    </select>
  );

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-slate-300 tracking-wider">AUDIT HISTORY</h3>
        <button onClick={load} className="text-xs bg-slate-700 hover:bg-slate-600 px-3 py-1 rounded">
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 mb-3">
        {sel('event_type', EVENT_TYPES)}
        {sel('direction', DIRECTIONS)}
        {sel('mode', MODES)}
        <input type="date" value={filters.from} onChange={e => setFilter('from', e.target.value)}
          className="bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1" />
        <input type="date" value={filters.to} onChange={e => setFilter('to', e.target.value)}
          className="bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1" />
      </div>

      {loading && <div className="text-xs text-slate-500">Loading...</div>}

      {!loading && logs.length === 0 && (
        <div className="text-xs text-slate-600 text-center py-4">No audit records found</div>
      )}

      {logs.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[10px] font-mono">
            <thead>
              <tr className="text-slate-500 border-b border-slate-700">
                {['TIME','EVENT TYPE','VEHICLE','TYPE','DIR','MODE','RESULT'].map(h => (
                  <th key={h} className="text-left py-1 px-2">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs.map((log, i) => (
                <tr key={i} className="border-b border-slate-800 hover:bg-slate-800">
                  <td className="py-1 px-2 text-slate-500">{new Date(log.createdAt).toLocaleTimeString()}</td>
                  <td className="py-1 px-2 text-blue-300">{log.event_type}</td>
                  <td className="py-1 px-2 text-slate-300">{log.vehicle_id || '—'}</td>
                  <td className="py-1 px-2 text-slate-400">{log.vehicle_type || '—'}</td>
                  <td className="py-1 px-2 text-slate-300">{log.direction || '—'}</td>
                  <td className="py-1 px-2">
                    <span className={`px-1 rounded ${
                      log.mode === 'EMERGENCY' ? 'text-red-400' :
                      log.mode === 'MANUAL' ? 'text-yellow-400' :
                      log.mode === 'DEGRADED' ? 'text-orange-400' : 'text-green-400'
                    }`}>{log.mode || '—'}</span>
                  </td>
                  <td className="py-1 px-2">
                    <span className={`px-1 rounded ${
                      log.result === 'ACCEPTED' ? 'text-green-400' :
                      log.result === 'REJECTED' ? 'text-red-400' : 'text-slate-400'
                    }`}>{log.result}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
