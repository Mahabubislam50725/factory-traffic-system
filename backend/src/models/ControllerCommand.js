const mongoose = require('mongoose');

const controllerCommandSchema = new mongoose.Schema(
  {
    command_id:   { type: String, required: true, unique: true, index: true },
    junction_id:  { type: String, required: true, index: true },
    signals:      { type: Object, required: true },
    status:       { type: String, enum: ['PENDING','ACK','NACK','TIMEOUT','OFFLINE','SUPERSEDED'], default: 'PENDING' },
    issued_at:    { type: Date, default: Date.now },
    responded_at: { type: Date },
    response_type:{ type: String },
    timeout_at:   { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ControllerCommand', controllerCommandSchema);
