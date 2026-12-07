'use strict';

const junctionService = require('../services/junctionService');

const REQUIRED_FIELDS = ['event_id','vehicle_id','vehicle_type','direction','event_type','sequence_no','junction_id','timestamp'];
const VALID_EVENT_TYPES = ['VEHICLE_ARRIVED','VEHICLE_CLEARED'];
const VALID_VEHICLE_TYPES = ['EMERGENCY','TRUCK','FORKLIFT','EMPLOYEE_VEHICLE','AGV'];
const VALID_DIRECTIONS = ['NORTH','SOUTH','EAST','WEST'];

async function ingestEvent(req, res) {
  try {
    const payload = req.body;

    // Validate required fields
    for (const field of REQUIRED_FIELDS) {
      if (payload[field] === undefined || payload[field] === null || payload[field] === '') {
        return res.status(400).json({ error: `Missing required field: ${field}` });
      }
    }

    if (!VALID_EVENT_TYPES.includes(payload.event_type)) {
      return res.status(400).json({ error: `Invalid event_type: ${payload.event_type}` });
    }
    if (!VALID_VEHICLE_TYPES.includes(payload.vehicle_type)) {
      return res.status(400).json({ error: `Invalid vehicle_type: ${payload.vehicle_type}` });
    }
    if (!VALID_DIRECTIONS.includes(payload.direction)) {
      return res.status(400).json({ error: `Invalid direction: ${payload.direction}` });
    }
    if (typeof payload.sequence_no !== 'number') {
      return res.status(400).json({ error: 'sequence_no must be a number' });
    }

    const result = await junctionService.processTelemetryEvent(payload);

    if (result.duplicate) return res.status(200).json({ message: 'Duplicate event — already processed', ...result });
    if (result.error) return res.status(422).json(result);

    res.status(201).json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { ingestEvent };
