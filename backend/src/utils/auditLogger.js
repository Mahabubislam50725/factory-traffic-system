'use strict';

const AuditLog = require('../models/AuditLog');

async function audit(data) {
  try {
    await AuditLog.create(data);
  } catch (err) {
    console.error('[AUDIT] Failed to write audit log:', err.message);
  }
}

module.exports = { audit };
