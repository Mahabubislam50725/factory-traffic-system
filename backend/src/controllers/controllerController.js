'use strict';

const junctionService = require('../services/junctionService');
const ControllerCommand = require('../models/ControllerCommand');

const VALID_RESPONSES = ['ACK', 'NACK', 'OFFLINE', 'DELAYED_ACK'];

async function handleControllerResponse(req, res) {
  try {
    const { junction_id, command_id, response_type, delay_ms } = req.body;

    if (!junction_id || !command_id || !response_type) {
      return res.status(400).json({ error: 'junction_id, command_id, and response_type are required' });
    }
    if (!VALID_RESPONSES.includes(response_type)) {
      return res.status(400).json({ error: `Invalid response_type. Must be one of: ${VALID_RESPONSES.join(', ')}` });
    }

    const cmd = await ControllerCommand.findOne({ command_id });
    if (!cmd) return res.status(404).json({ error: 'Command not found' });
    if (cmd.status !== 'PENDING') return res.status(409).json({ error: `Command already resolved: ${cmd.status}` });

    const simulatedDelay = response_type === 'DELAYED_ACK' ? (delay_ms || 3000) : 0;

    const result = await junctionService.processControllerResponse(
      junction_id, command_id, response_type, simulatedDelay
    );

    res.json({ message: 'Controller response processed', ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function getPendingCommands(req, res) {
  try {
    const commands = await ControllerCommand.find({ status: 'PENDING' })
      .sort({ issued_at: -1 })
      .limit(50)
      .lean();
    res.json(commands);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { handleControllerResponse, getPendingCommands };
