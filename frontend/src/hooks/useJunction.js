import { useState, useEffect, useCallback } from 'react';
import { useSocket } from '../context/SocketContext';
import { getJunction } from '../services/api';

export function useJunction(junctionId) {
  const { socket } = useSocket();
  const [junction, setJunction] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    if (!junctionId) return;
    try {
      const { data } = await getJunction(junctionId);
      setJunction(data);
      setError(null);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }, [junctionId]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (!socket) return;
    const handler = (data) => {
      if (data?.junctionId === junctionId || data?.junctionId === junctionId) {
        setJunction(data);
      }
    };
    socket.on('junction:updated', handler);
    socket.on('junction:emergency', () => refresh());
    socket.on('junction:degraded', () => refresh());
    return () => {
      socket.off('junction:updated', handler);
      socket.off('junction:emergency');
      socket.off('junction:degraded');
    };
  }, [socket, junctionId, refresh]);

  return { junction, loading, error, refresh };
}
