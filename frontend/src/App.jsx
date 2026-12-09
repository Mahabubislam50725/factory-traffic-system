import { useState, useEffect, useCallback } from 'react';
import { SocketProvider } from './context/SocketContext';
import { useJunction } from './hooks/useJunction';
import { getJunctions } from './services/api';
import { IntersectionView } from './components/IntersectionView';
import { ControlPanel } from './components/ControlPanel';
import { StressTest } from './components/StressTest';
import { AuditHistory } from './components/AuditHistory';
import { DashboardStats } from './components/DashboardStats';
import { JunctionManager } from './pages/JunctionManager';
import { useSocket } from './context/SocketContext';

const TABS = ['DASHBOARD', 'JUNCTIONS', 'AUDIT'];

function AppInner() {
  const [tab, setTab] = useState('DASHBOARD');
  const [selectedJunctionId, setSelectedJunctionId] = useState(null);
  const [allJunctions, setAllJunctions] = useState([]);
  const { junction, loading, error, refresh } = useJunction(selectedJunctionId);
  const { connected } = useSocket();

  const loadAll = useCallback(async () => {
    try {
      const { data } = await getJunctions();
      setAllJunctions(data);
      if (!selectedJunctionId && data.length > 0) {
        setSelectedJunctionId(data[0].junctionId);
      }
    } catch (e) {
      console.error(e);
    }
  }, [selectedJunctionId]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // Refresh all junctions list on socket events
  const { socket } = useSocket();
  useEffect(() => {
    if (!socket) return;
    socket.on('junction:updated', loadAll);
    socket.on('junction:created', loadAll);
    return () => { socket.off('junction:updated', loadAll); socket.off('junction:created', loadAll); };
  }, [socket, loadAll]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="bg-slate-900 border-b border-slate-700 px-6 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-white tracking-wider">
            🏭 FACTORY TRAFFIC CONTROL SYSTEM
          </h1>
          <p className="text-[10px] text-slate-500 font-mono">CSI SMART TECH — Industrial IoT Operator Console</p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`flex items-center gap-1 text-xs font-mono ${connected ? 'text-green-400' : 'text-red-400'}`}>
            <span className={`w-2 h-2 rounded-full ${connected ? 'bg-green-400 animate-pulse' : 'bg-red-500'}`} />
            {connected ? 'CONNECTED' : 'DISCONNECTED'}
          </span>
        </div>
      </header>

      {/* Backend offline banner */}
      {!connected && (
        <div className="bg-red-900 border-b border-red-700 px-6 py-2 text-xs text-red-200 text-center">
          ⚠ Backend connection lost. Attempting to reconnect...
        </div>
      )}

      {/* Nav tabs */}
      <nav className="bg-slate-900 border-b border-slate-700 px-6 flex gap-1 pt-2">
        {TABS.map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`text-xs font-bold px-4 py-2 rounded-t transition ${
              tab === t ? 'bg-slate-950 text-white border-t border-l border-r border-slate-600' : 'text-slate-500 hover:text-slate-300'
            }`}>
            {t}
          </button>
        ))}
      </nav>

      <main className="p-4 max-w-7xl mx-auto">
        {/* Stats always visible */}
        <DashboardStats junctions={allJunctions} />

        {tab === 'DASHBOARD' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Left: Junction selector + intersection */}
            <div className="lg:col-span-2 space-y-4">
              {/* Junction selector */}
              {allJunctions.length > 1 && (
                <div className="flex gap-2 flex-wrap">
                  {allJunctions.map(j => (
                    <button key={j.junctionId}
                      onClick={() => setSelectedJunctionId(j.junctionId)}
                      className={`text-xs px-3 py-1 rounded border transition ${
                        selectedJunctionId === j.junctionId
                          ? 'bg-blue-700 border-blue-500 text-white'
                          : 'bg-slate-800 border-slate-600 text-slate-400 hover:border-slate-400'
                      }`}>
                      {j.name}
                    </button>
                  ))}
                </div>
              )}

              {loading && <div className="text-slate-500 text-sm">Loading junction...</div>}
              {error && <div className="text-red-400 text-sm bg-red-950 border border-red-800 rounded p-3">{error}</div>}
              {!loading && !junction && !error && (
                <div className="text-slate-500 text-sm bg-slate-900 border border-slate-700 rounded-xl p-8 text-center">
                  No junctions found. Create one in the Junctions tab.
                </div>
              )}
              {junction && <IntersectionView junction={junction} />}

              <StressTest junctionId={selectedJunctionId} onComplete={() => { refresh(); loadAll(); }} />
            </div>

            {/* Right: Controls */}
            <div className="space-y-4">
              <ControlPanel junctionId={selectedJunctionId} junction={junction} onAction={() => { refresh(); loadAll(); }} />
            </div>
          </div>
        )}

        {tab === 'JUNCTIONS' && (
          <JunctionManager
            selectedId={selectedJunctionId}
            onSelect={(id) => { setSelectedJunctionId(id); setTab('DASHBOARD'); }}
          />
        )}

        {tab === 'AUDIT' && (
          <AuditHistory junctionId={selectedJunctionId} />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <SocketProvider>
      <AppInner />
    </SocketProvider>
  );
}
