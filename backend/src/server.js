'use strict';

require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const { connectDB } = require('./config/database');
const routes = require('./routes/index');
const { errorHandler, notFound } = require('./middleware/errorHandler');
const junctionService = require('./services/junctionService');

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

// Inject Socket.IO into service layer
junctionService.setIO(io);

// Middleware
app.use(cors());
app.use(express.json());

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok', timestamp: new Date() }));

// API routes
app.use('/api', routes);

// 404 + error handlers
app.use(notFound);
app.use(errorHandler);

// Socket.IO connection
io.on('connection', (socket) => {
  console.log(`[WS] Client connected: ${socket.id}`);
  socket.on('disconnect', () => console.log(`[WS] Client disconnected: ${socket.id}`));
});

const PORT = process.env.PORT || 4000;

async function start() {
  try {
    await connectDB();
    await junctionService.recoverAllJunctions();

    server.listen(PORT, () => {
      console.log(`[SERVER] Factory Traffic System backend running on port ${PORT}`);
    });
  } catch (err) {
    console.error('[STARTUP ERROR]', err.message);
    process.exit(1);
  }
}

start();

module.exports = { app, server }; // for tests
