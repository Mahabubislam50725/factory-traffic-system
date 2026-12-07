const mongoose = require('mongoose');
const { SIGNAL, MODE } = require('../domain/constants');

const signalMapSchema = new mongoose.Schema(
  {
    NORTH: { type: String, enum: Object.values(SIGNAL), default: SIGNAL.RED },
    SOUTH: { type: String, enum: Object.values(SIGNAL), default: SIGNAL.RED },
    EAST:  { type: String, enum: Object.values(SIGNAL), default: SIGNAL.RED },
    WEST:  { type: String, enum: Object.values(SIGNAL), default: SIGNAL.RED },
  },
  { _id: false }
);

const vehicleInQueueSchema = new mongoose.Schema(
  {
    vehicle_id:   { type: String, required: true },
    vehicle_type: { type: String, required: true },
    arrived_at:   { type: Date,   required: true },
  },
  { _id: false }
);

const queueMapSchema = new mongoose.Schema(
  {
    NORTH: { type: [vehicleInQueueSchema], default: [] },
    SOUTH: { type: [vehicleInQueueSchema], default: [] },
    EAST:  { type: [vehicleInQueueSchema], default: [] },
    WEST:  { type: [vehicleInQueueSchema], default: [] },
  },
  { _id: false }
);

const transitionSchema = new mongoose.Schema(
  {
    fromSignals:    { type: Object },
    toSignals:      { type: Object },
    yellowSignals:  { type: Object },
    allRedSignals:  { type: Object },
    phase:          { type: String },
    phaseStartedAt: { type: Date },
    triggeredBy:    { type: String },
  },
  { _id: false }
);

const junctionSchema = new mongoose.Schema(
  {
    junctionId:   { type: String, required: true, unique: true, index: true },
    name:         { type: String, required: true },
    directions:   { type: [String], default: ['NORTH', 'SOUTH', 'EAST', 'WEST'] },
    mode:         { type: String, enum: Object.values(MODE), default: MODE.AUTOMATIC },
    desiredSignals: { type: signalMapSchema, default: () => ({}) },
    actualSignals:  { type: signalMapSchema, default: () => ({}) },
    queues:         { type: queueMapSchema,  default: () => ({}) },
    activeTransition: { type: transitionSchema, default: null },
    manualOverride: {
      direction:  { type: String },
      requestedAt: { type: Date },
      expiresAt:  { type: Date },
      operatorId: { type: String },
    },
    emergencyActive:    { type: Boolean, default: false },
    emergencyDirection: { type: String, default: null },
    controllerStatus:   { type: String, default: 'ONLINE' },
    pendingCommandId:   { type: String, default: null },
    lastReconciled:     { type: Date },
  },
  {
    timestamps: true,
    optimisticConcurrency: true, // uses __v for OCC
  }
);

module.exports = mongoose.model('Junction', junctionSchema);
