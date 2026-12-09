import { useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { ingestEvent, sendCommand, controllerAck, getPendingCommands } from '../services/api';

const VEHICLE_TYPES = ['TRUCK', 'FORKLIFT', 'EMPLOYEE_VEHICLE', 'AGV', 'EMERGENCY'];

export function ControlPanel({ junctionId, junction, onAction }) {
  const directions = junction?.directions || ['NORTH', 'SOUTH', 'EAST', 'WEST'];
  const [vType, setVType] = useState('TRUCK');
  const [vDir, setVDir] = useState('');
  const [vId, setVId] = useState('');
  const [manualDir, setManualDir] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  // Reset direction selections when junction changes
  useState(() => {
    setVDir(directions[0] || '');
    setManualDir(directions[0] || '');
  });

  const notify = (text, ok = true) => setMsg({ text, ok });

  const doAction = async (fn) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fn();
      notify(JSON.stringify(res.data), true);
      onAction?.();
    } catch (e) {
      notify(e.response?.data?.error || e.message, false);
    } finally {
      setBusy(false);
    }
  };

  const vehicleId = vId || `${vType.slice(0,3)}-${Date.now().toString().slice(-5)}`;

  const arrive = () => doAction(() => ingestEvent({
    event_id: uuidv4(), vehicle_id: vehicleId, vehicle_type: vType,
    direction: vDir, event_type: 'VEHICLE_ARRIVED',
    sequence_no: Date.now(), junction_id: junctionId, timestamp: new Date().toISOString(),
  }));

  const clear = () => doAction(() => ingestEvent({
    event_id: uuidv4(), vehicle_id: vehicleId, vehicle_type: vType,
    direction: vDir, event_type: 'VEHICLE_CLEARED',
    sequence_no: Date.now(), junction_id: junctionId, timestamp: new Date().toISOString(),
  }));

  const emergency = () => doAction(() => ingestEvent({
    event_id: uuidv4(), vehicle_id: `EMG-${Date.now()}`, vehicle_type: 'EMERGENCY',
    direction: vDir, event_type: 'VEHICLE_ARRIVED',
    sequence_no: Date.now(), junction_id: junctionId, timestamp: new Date().toISOString(),
  }));

  const manualGreen = () => doAction(() => sendCommand(junctionId, {
    command: 'MANUAL_GREEN_REQUEST', direction: manualDir, operatorId: 'OPERATOR-1',
  }));

  const returnAuto = () => doAction(() => sendCommand(junctionId, {
    command: 'RETURN_TO_AUTOMATIC', operatorId: 'OPERATOR-1',
  }));

  const ackCmd = (type) => async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { data: cmds } = await getPendingCommands();
      const cmd = cmds.find(c => c.junction_id === junctionId);
      if (!cmd) { notify('No pending command found', false); setBusy(false); return; }
      const res = await controllerAck({
        junction_id: junctionId, command_id: cmd.command_id,
        response_type: type, delay_ms: type === 'DELAYED_ACK' ? 3000 : 0,
      });
      notify(JSON.stringify(res.data), true);
      onAction?.();
    } catch (e) {
      notify(e.response?.data?.error || e.message, false);
    } finally {
      setBusy(false);
    }
  };

  const btn = (label, fn, color = 'bg-slate-700 hover:bg-slate-600') => (
    <button
      onClick={fn}
      disabled={busy || !junctionId}
      className={`${color} text-white text-xs font-semibold px-3 py-2 rounded transition disabled:opacity-40 disabled:cursor-not-allowed`}
    >
      {label}
    </button>
  );

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-xl p-4 space-y-4">
      <h3 className="text-sm font-bold text-slate-300 tracking-wider">OPERATOR CONTROLS</h3>

      {/* Vehicle selector */}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="text-[10px] text-slate-500 block mb-1">VEHICLE TYPE</label>
          <select value={vType} onChange={e => setVType(e.target.value)}
            className="w-full bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1">
            {VEHICLE_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className="text-[10px] text-slate-500 block mb-1">DIRECTION</label>
          <select value={vDir} onChange={e => setVDir(e.target.value)}
            className="w-full bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1">
            {directions.map(d => <option key={d}>{d}</option>)}
          </select>
        </div>
        <div>
          <label className="text-[10px] text-slate-500 block mb-1">VEHICLE ID</label>
          <input value={vId} onChange={e => setVId(e.target.value)} placeholder="auto"
            className="w-full bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1" />
        </div>
      </div>

      {/* Telemetry actions */}
      <div className="flex flex-wrap gap-2">
        {btn('ARRIVE', arrive, 'bg-blue-700 hover:bg-blue-600')}
        {btn('CLEAR', clear, 'bg-slate-600 hover:bg-slate-500')}
        {btn('🚨 EMERGENCY ARRIVE', emergency, 'bg-red-700 hover:bg-red-600')}
      </div>

      {/* Manual override */}
      <div className="border-t border-slate-700 pt-3">
        <div className="flex items-center gap-2 mb-2">
          <label className="text-[10px] text-slate-500">MANUAL DIR:</label>
          <select value={manualDir} onChange={e => setManualDir(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1">
            {directions.map(d => <option key={d}>{d}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          {btn('MANUAL GREEN', manualGreen, 'bg-yellow-700 hover:bg-yellow-600')}
          {btn('RETURN TO AUTO', returnAuto, 'bg-green-700 hover:bg-green-600')}
        </div>
      </div>

      {/* Controller simulation */}
      <div className="border-t border-slate-700 pt-3">
        <div className="text-[10px] text-slate-500 mb-2">CONTROLLER SIMULATION</div>
        <div className="flex flex-wrap gap-2">
          {btn('ACK', ackCmd('ACK'), 'bg-green-800 hover:bg-green-700')}
          {btn('NACK', ackCmd('NACK'), 'bg-orange-800 hover:bg-orange-700')}
          {btn('OFFLINE', ackCmd('OFFLINE'), 'bg-red-900 hover:bg-red-800')}
          {btn('DELAYED ACK (3s)', ackCmd('DELAYED_ACK'), 'bg-purple-800 hover:bg-purple-700')}
        </div>
      </div>

      {/* Result message */}
      {msg && (
        <div className={`text-xs font-mono p-2 rounded border ${
          msg.ok ? 'bg-green-950 border-green-800 text-green-300' : 'bg-red-950 border-red-800 text-red-300'
        }`}>
          {msg.text}
        </div>
      )}
    </div>
  );
}
