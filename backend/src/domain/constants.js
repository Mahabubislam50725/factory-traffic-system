// Signal states
const SIGNAL = {
  GREEN: 'GREEN',
  YELLOW: 'YELLOW',
  RED: 'RED',
  ALL_RED: 'ALL_RED',
};

// Junction operating modes
const MODE = {
  AUTOMATIC: 'AUTOMATIC',
  MANUAL: 'MANUAL',
  EMERGENCY: 'EMERGENCY',
  DEGRADED: 'DEGRADED',
  FAIL_SAFE: 'FAIL_SAFE',
};

// Directions
const DIRECTION = {
  NORTH: 'NORTH',
  SOUTH: 'SOUTH',
  EAST: 'EAST',
  WEST: 'WEST',
};

// Conflicting direction pairs — these must never both be GREEN
const CONFLICTING_PAIRS = [
  ['NORTH', 'EAST'],
  ['NORTH', 'WEST'],
  ['SOUTH', 'EAST'],
  ['SOUTH', 'WEST'],
];

// NS group vs EW group
const NS_DIRECTIONS = ['NORTH', 'SOUTH'];
const EW_DIRECTIONS = ['EAST', 'WEST'];

// Vehicle types and their priority scores (higher = more urgent)
const VEHICLE_PRIORITY = {
  EMERGENCY: 1000,
  TRUCK: 100,
  FORKLIFT: 50,
  EMPLOYEE_VEHICLE: 10,
  AGV: 20,
};

// Transition timing (ms)
const TIMING = {
  YELLOW_DURATION_MS: 5000,
  ALL_RED_DURATION_MS: 2000,
  MANUAL_OVERRIDE_EXPIRY_MS: 60000, // 1 minute
  STARVATION_THRESHOLD_MS: 30000,   // 30 seconds before starvation boost
};

// Command types clients may submit
const COMMAND = {
  MANUAL_GREEN_REQUEST: 'MANUAL_GREEN_REQUEST',
  RETURN_TO_AUTOMATIC: 'RETURN_TO_AUTOMATIC',
  VEHICLE_ARRIVED: 'VEHICLE_ARRIVED',
  VEHICLE_CLEARED: 'VEHICLE_CLEARED',
};

// Controller response types
const CONTROLLER_RESPONSE = {
  ACK: 'ACK',
  NACK: 'NACK',
  OFFLINE: 'OFFLINE',
  DELAYED_ACK: 'DELAYED_ACK',
};

// Transition phases
const TRANSITION_PHASE = {
  YELLOW: 'YELLOW',
  ALL_RED: 'ALL_RED',
  COMPLETE: 'COMPLETE',
};

module.exports = {
  SIGNAL,
  MODE,
  DIRECTION,
  CONFLICTING_PAIRS,
  NS_DIRECTIONS,
  EW_DIRECTIONS,
  VEHICLE_PRIORITY,
  TIMING,
  COMMAND,
  CONTROLLER_RESPONSE,
  TRANSITION_PHASE,
};
