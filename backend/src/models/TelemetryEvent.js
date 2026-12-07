const mongoose = require('mongoose');

const telemetryEventSchema = new mongoose.Schema(
  {
    event_id:    { type: String, required: true, unique: true, index: true },
    vehicle_id:  { type: String, required: true },
    vehicle_type:{ type: String, required: true, enum: ['EMERGENCY','TRUCK','FORKLIFT','EMPLOYEE_VEHICLE','AGV'] },
    direction:   { type: String, required: true, enum: ['NORTH','SOUTH','EAST','WEST'] },
    event_type:  { type: String, required: true, enum: ['VEHICLE_ARRIVED','VEHICLE_CLEARED'] },
    sequence_no: { type: Number, required: true },
    junction_id: { type: String, required: true },
    timestamp:   { type: Date,   required: true },
    processed:   { type: Boolean, default: false },
    result:      { type: String },
    error:       { type: String },
  },
  { timestamps: true }
);

telemetryEventSchema.index({ junction_id: 1, sequence_no: 1 });

module.exports = mongoose.model('TelemetryEvent', telemetryEventSchema);
