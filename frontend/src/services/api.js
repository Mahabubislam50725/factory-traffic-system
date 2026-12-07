import axios from 'axios';

const api = axios.create({ baseURL: '/api' });

export const getJunctions = () => api.get('/junctions');
export const getJunction = (id) => api.get(`/junctions/${id}`);
export const createJunction = (data) => api.post('/junctions', data);
export const sendCommand = (id, data) => api.post(`/junctions/${id}/commands`, data);
export const getHistory = (id, params) => api.get(`/junctions/${id}/history`, { params });
export const ingestEvent = (data) => api.post('/telemetry/events', data);
export const controllerAck = (data) => api.post('/controller/ack', data);
export const getPendingCommands = () => api.get('/controller/pending');

export default api;
