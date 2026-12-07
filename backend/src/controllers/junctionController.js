'use strict';

const Junction = require('../models/Junction');
const AuditLog = require('../models/AuditLog');
const junctionService = require('../services/junctionService');

async function createJunction(req, res) {
  try {
    const { junctionId, name, directions } = req.body;
    if (!junctionId || !name) return res.status(400).json({ error: 'junctionId and name are required' });

    const existing = await Junction.findOne({ junctionId });
    if (existing) return res.status(409).json({ error: 'Junction already exists' });

    const junction = await junctionService.createJunction({ junctionId, name, directions });
    res.status(201).json(junction);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function listJunctions(req, res) {
  try {
    const junctions = await Junction.find({}).lean();
    res.json(junctions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function getJunction(req, res) {
  try {
    const junction = await Junction.findOne({ junctionId: req.params.id }).lean();
    if (!junction) return res.status(404).json({ error: 'Junction not found' });
    res.json(junction);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function sendCommand(req, res) {
  try {
    const { command, direction, operatorId } = req.body;
    if (!command) return res.status(400).json({ error: 'command is required' });

    const result = await junctionService.processCommand(req.params.id, command, { direction, operatorId });
    if (result.error) return res.status(400).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function getHistory(req, res) {
  try {
    const { event_type, direction, mode, from, to, limit = 100 } = req.query;
    const filter = { junction_id: req.params.id };
    if (event_type) filter.event_type = event_type;
    if (direction) filter.direction = direction;
    if (mode) filter.mode = mode;
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(from);
      if (to) filter.createdAt.$lte = new Date(to);
    }

    const logs = await AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .lean();

    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { createJunction, listJunctions, getJunction, sendCommand, getHistory };
