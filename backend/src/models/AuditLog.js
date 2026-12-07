const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    junction_id:    { type: String, required: true, index: true },
    event_type:     { type: String, required: true },
    event_id:       { type: String },
    vehicle_id:     { type: String },
    vehicle_type:   { type: String },
    direction:      { type: String },
    mode:           { type: String },
    previous_state: { type: Object },
    new_state:      { type: Object },
    result:         { type: String, enum: ['ACCEPTED', 'REJECTED', 'INFO'], default: 'INFO' },
    reason:         { type: String },
    operator_id:    { type: String },
    metadata:       { type: Object },
  },
  {
    timestamps: true,
    // No update/delete hooks — enforced at application level
  }
);

auditLogSchema.index({ junction_id: 1, createdAt: -1 });
auditLogSchema.index({ event_type: 1 });
auditLogSchema.index({ direction: 1 });
auditLogSchema.index({ mode: 1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
