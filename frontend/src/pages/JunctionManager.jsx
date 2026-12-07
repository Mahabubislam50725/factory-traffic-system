import { useState, useEffect } from 'react';
import { getJunctions, createJunction } from '../services/api';
import { ModeBadge } from '../components/StatusBadge';
import { Plus } from 'lucide-react';

export function JunctionManager({ selectedId, onSelect }) {
  const [junctions, setJunctions] = useState([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ junctionId: '', name: '' });
  const [error, setError] = useState(null);

  const load = async () => {
    try {
      const { data } = await getJunctions();
      setJunctions(data);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => { load(); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await createJunction({ ...form, directions: ['NORTH', 'SOUTH', 'EAST', 'WEST'] });
      setForm({ junctionId: '', name: '' });
      setCreating(false);
      await load();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-slate-300 tracking-wider">JUNCTION MANAGEMENT</h3>
        <button onClick={() => setCreating(c => !c)}
          className="flex items-center gap-1 text-xs bg-blue-700 hover:bg-blue-600 px-3 py-1 rounded">
          <Plus size={12} /> New Junction
        </button>
      </div>

      {creating && (
        <form onSubmit={submit} className="mb-3 p-3 bg-slate-800 rounded-lg space-y-2">
          <input required value={form.junctionId} onChange={e => setForm(f => ({ ...f, junctionId: e.target.value }))}
            placeholder="Junction ID (e.g. junction-b)"
            className="w-full bg-slate-700 border border-slate-600 text-white text-xs rounded px-2 py-1" />
          <input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            placeholder="Junction Name (e.g. Junction B)"
            className="w-full bg-slate-700 border border-slate-600 text-white text-xs rounded px-2 py-1" />
          {error && <div className="text-red-400 text-xs">{error}</div>}
          <div className="flex gap-2">
            <button type="submit" className="bg-green-700 hover:bg-green-600 text-white text-xs px-3 py-1 rounded">Create</button>
            <button type="button" onClick={() => setCreating(false)} className="bg-slate-600 text-white text-xs px-3 py-1 rounded">Cancel</button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        {junctions.length === 0 && <div className="text-xs text-slate-600 text-center py-4">No junctions. Create one above.</div>}
        {junctions.map(j => (
          <div key={j.junctionId}
            onClick={() => onSelect(j.junctionId)}
            className={`flex items-center justify-between p-3 rounded-lg cursor-pointer border transition ${
              selectedId === j.junctionId
                ? 'bg-blue-900 border-blue-600'
                : 'bg-slate-800 border-slate-700 hover:border-slate-500'
            }`}>
            <div>
              <div className="text-sm font-semibold text-white">{j.name}</div>
              <div className="text-[10px] text-slate-500 font-mono">{j.junctionId}</div>
            </div>
            <div className="flex items-center gap-2">
              <ModeBadge mode={j.mode} />
              <span className="text-xs text-slate-500">
                {Object.values(j.queues || {}).reduce((s, q) => s + q.length, 0)} vehicles
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
