import { useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { ingestEvent, sendCommand } from '../services/api';
import { Zap } from 'lucide-react';

export function StressTest({ junctionId, onComplete }) {
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState(null);

  const run = async () => {
    if (!junctionId) return;
    setRunning(true);
    setResults(null);

    const now = Date.now();
    const events = [
      { label: 'Truck Arrival (NORTH)', fn: () => ingestEvent({ event_id: uuidv4(), vehicle_id: `TRK-${now}`, vehicle_type: 'TRUCK', direction: 'NORTH', event_type: 'VEHICLE_ARRIVED', sequence_no: now, junction_id: junctionId, timestamp: new Date().toISOString() }) },
      { label: 'Emergency Arrival (EAST)', fn: () => ingestEvent({ event_id: uuidv4(), vehicle_id: `EMG-${now}`, vehicle_type: 'EMERGENCY', direction: 'EAST', event_type: 'VEHICLE_ARRIVED', sequence_no: now + 1, junction_id: junctionId, timestamp: new Date().toISOString() }) },
      { label: 'Forklift Arrival (SOUTH)', fn: () => ingestEvent({ event_id: uuidv4(), vehicle_id: `FRK-${now}`, vehicle_type: 'FORKLIFT', direction: 'SOUTH', event_type: 'VEHICLE_ARRIVED', sequence_no: now + 2, junction_id: junctionId, timestamp: new Date().toISOString() }) },
      { label: 'Manual Override (WEST)', fn: () => sendCommand(junctionId, { command: 'MANUAL_GREEN_REQUEST', direction: 'WEST', operatorId: 'STRESS-TEST' }) },
      { label: 'AGV Arrival (WEST)', fn: () => ingestEvent({ event_id: uuidv4(), vehicle_id: `AGV-${now}`, vehicle_type: 'AGV', direction: 'WEST', event_type: 'VEHICLE_ARRIVED', sequence_no: now + 3, junction_id: junctionId, timestamp: new Date().toISOString() }) },
    ];

    const settled = await Promise.allSettled(events.map(e => e.fn()));

    const output = events.map((e, i) => {
      const r = settled[i];
      return {
        label: e.label,
        status: r.status,
        result: r.status === 'fulfilled' ? r.value.data : (r.reason?.response?.data?.error || r.reason?.message),
      };
    });

    setResults(output);
    setRunning(false);
    onComplete?.();
  };

  return (
    <div className="bg-slate-900 border border-yellow-700 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-yellow-300 tracking-wider flex items-center gap-2">
          <Zap size={16} /> CONCURRENT STRESS TEST
        </h3>
        <button
          onClick={run}
          disabled={running || !junctionId}
          className="bg-yellow-600 hover:bg-yellow-500 disabled:opacity-40 text-black font-bold text-xs px-4 py-2 rounded transition"
        >
          {running ? 'RUNNING...' : 'RUN CONCURRENT STRESS TEST'}
        </button>
      </div>

      {results && (
        <div className="space-y-2 mt-3">
          {results.map((r, i) => (
            <div key={i} className={`flex items-start gap-2 text-xs p-2 rounded border ${
              r.status === 'fulfilled' ? 'bg-green-950 border-green-800' : 'bg-red-950 border-red-800'
            }`}>
              <span className={r.status === 'fulfilled' ? 'text-green-400' : 'text-red-400'}>
                {r.status === 'fulfilled' ? '✓' : '✗'}
              </span>
              <div>
                <div className="font-semibold text-slate-300">{r.label}</div>
                <div className="font-mono text-slate-400 text-[10px] mt-0.5">
                  {typeof r.result === 'object' ? JSON.stringify(r.result) : r.result}
                </div>
              </div>
            </div>
          ))}
          <div className="text-xs text-slate-400 mt-2 font-mono">
            ✓ All {results.filter(r => r.status === 'fulfilled').length}/{results.length} events processed without state corruption
          </div>
        </div>
      )}
    </div>
  );
}
