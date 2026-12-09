'use strict';

const { v4: uuidv4 } = require('uuid');
const Junction = require('../models/Junction');
const TelemetryEvent = require('../models/TelemetryEvent');
const ControllerCommand = require('../models/ControllerCommand');
const TrafficStateMachine = require('../domain/stateMachine');
const { MODE, SIGNAL, TIMING, TRANSITION_PHASE, CONTROLLER_RESPONSE } = require('../domain/constants');
const { getGroupForDirection } = require('../domain/scheduler');
const asyncQueue = require('../utils/asyncQueue');
const { audit } = require('../utils/auditLogger');

let _io = null;
function setIO(io) { _io = io; }
function emit(event, data) { if (_io) _io.emit(event, data); }

// ─── Transition Timers ────────────────────────────────────────────────────────
const transitionTimers = new Map();

function clearTransitionTimer(junctionId) {
  const t = transitionTimers.get(junctionId);
  if (t) { clearTimeout(t); transitionTimers.delete(junctionId); }
}

function scheduleTransitionAdvance(junctionId, delayMs) {
  clearTransitionTimer(junctionId);
  const timer = setTimeout(() => advanceTransitionPhase(junctionId), Math.max(0, delayMs));
  transitionTimers.set(junctionId, timer);
}

// ─── Controller Command Timeouts ──────────────────────────────────────────────
const commandTimeouts = new Map();

function scheduleCommandTimeout(junctionId, commandId, delayMs) {
  const key = `${junctionId}:${commandId}`;
  const t = setTimeout(() => handleCommandTimeout(junctionId, commandId), Math.max(0, delayMs));
  commandTimeouts.set(key, t);
}

function clearCommandTimeout(junctionId, commandId) {
  const key = `${junctionId}:${commandId}`;
  const t = commandTimeouts.get(key);
  if (t) { clearTimeout(t); commandTimeouts.delete(key); }
}

// ─── Internal helpers (run INSIDE an existing queue task — no re-enqueue) ────

/**
 * Issue a controller command. Desired signals are set by caller.
 * Actual signals are NOT updated here — only on ACK.
 */
async function _issueControllerCommand(junctionId, desiredSignals) {
  const commandId = uuidv4();
  const timeoutMs = parseInt(process.env.CONTROLLER_TIMEOUT_MS) || 5000;

  // Cancel any existing pending command before issuing a new one
  const junction = await Junction.findOne({ junctionId });
  if (junction?.pendingCommandId) {
    clearCommandTimeout(junctionId, junction.pendingCommandId);
    await ControllerCommand.updateOne(
      { command_id: junction.pendingCommandId, status: 'PENDING' },
      { status: 'SUPERSEDED', responded_at: new Date() }
    );
  }

  await ControllerCommand.create({
    command_id: commandId,
    junction_id: junctionId,
    signals: desiredSignals,
    status: 'PENDING',
    issued_at: new Date(),
    timeout_at: new Date(Date.now() + timeoutMs),
  });

  await Junction.updateOne({ junctionId }, { pendingCommandId: commandId });
  scheduleCommandTimeout(junctionId, commandId, timeoutMs);
  emit('controller:command', { junctionId, commandId, signals: desiredSignals });
  return commandId;
}

/**
 * Start a safe transition or apply directly if no conflict.
 * Must be called INSIDE a queue task (no asyncQueue.enqueue here).
 */
async function _startTransitionOrApply(junction, targetSignals, triggeredBy) {
  const junctionId = junction.junctionId;
  const targetGroup = _getGroupFromSignals(targetSignals, junction.directions);

  const phases = TrafficStateMachine.requiredTransitionPhases(
    junction.actualSignals,
    targetGroup,
    junction.directions
  );

  junction.desiredSignals = { ...targetSignals };

  if (phases.length === 0) {
    // No conflicting greens — issue command, actual updated on ACK
    junction.activeTransition = null;
    await junction.save();
    await _issueControllerCommand(junctionId, targetSignals);
  } else {
    // Must go YELLOW → ALL_RED → GREEN
    clearTransitionTimer(junctionId);
    const transition = TrafficStateMachine.buildTransition(
      junction.actualSignals,
      targetSignals,
      junction.directions,
      triggeredBy
    );
    junction.activeTransition = transition;
    // During transition, actual signals reflect physical state (YELLOW phase)
    junction.actualSignals = { ...transition.yellowSignals };
    await junction.save();
    scheduleTransitionAdvance(junctionId, TIMING.YELLOW_DURATION_MS);
  }
}

function _getGroupFromSignals(signals, directions) {
  const greenDirs = directions.filter(d => signals[d] === SIGNAL.GREEN);
  if (greenDirs.length === 0) return null;
  return getGroupForDirection(greenDirs[0]);
}

/**
 * Run scheduler — must be called INSIDE a queue task.
 */
async function _runSchedulerInternal(junction) {
  if (junction.mode !== MODE.AUTOMATIC) return;
  if (junction.activeTransition) return;

  const result = TrafficStateMachine.computeNextDesired(junction);
  if (!result) return;

  await _startTransitionOrApply(junction, result.desiredSignals, 'SCHEDULER');
  emit('junction:updated', await getJunctionState(junction.junctionId));
}

// ─── Transition Phase Advancement ────────────────────────────────────────────

async function advanceTransitionPhase(junctionId) {
  await asyncQueue.enqueue(junctionId, async () => {
    const junction = await Junction.findOne({ junctionId });
    if (!junction || !junction.activeTransition) return;

    const transition = junction.activeTransition;
    const result = TrafficStateMachine.advanceTransition(transition);

    if (result.done) {
      // Transition complete — desired signals are now ready to send to controller
      // actual signals stay as ALL_RED until ACK confirms
      junction.activeTransition = null;
      // actualSignals remain ALL_RED until controller ACKs
      await junction.save();

      await _issueControllerCommand(junctionId, junction.desiredSignals);

      await audit({
        junction_id: junctionId,
        event_type: 'TRANSITION_COMPLETE',
        mode: junction.mode,
        previous_state: transition.fromSignals,
        new_state: junction.desiredSignals,
        result: 'INFO',
        metadata: { triggeredBy: transition.triggeredBy },
      });

      emit('junction:updated', await getJunctionState(junctionId));
    } else {
      // Advance to ALL_RED phase
      junction.activeTransition.phase = result.phase;
      junction.activeTransition.phaseStartedAt = new Date();
      junction.actualSignals = { ...result.actualSignals };
      await junction.save();

      emit('junction:updated', await getJunctionState(junctionId));
      scheduleTransitionAdvance(junctionId, TIMING.ALL_RED_DURATION_MS);
    }
  });
}

// ─── Controller Command Timeout ───────────────────────────────────────────────

async function handleCommandTimeout(junctionId, commandId) {
  await asyncQueue.enqueue(junctionId, async () => {
    const cmd = await ControllerCommand.findOne({ command_id: commandId });
    if (!cmd || cmd.status !== 'PENDING') return;

    cmd.status = 'TIMEOUT';
    cmd.responded_at = new Date();
    await cmd.save();

    const junction = await Junction.findOne({ junctionId });
    if (!junction) return;

    // On timeout: desired ≠ actual → DEGRADED. Do NOT update actualSignals.
    const prevMode = junction.mode;
    junction.mode = MODE.DEGRADED;
    junction.controllerStatus = 'TIMEOUT';
    junction.pendingCommandId = null;
    await junction.save();

    await audit({
      junction_id: junctionId,
      event_type: 'CONTROLLER_TIMEOUT',
      mode: MODE.DEGRADED,
      previous_state: { mode: prevMode },
      new_state: { mode: MODE.DEGRADED },
      result: 'INFO',
      metadata: { commandId },
    });

    emit('junction:degraded', { junctionId, reason: 'CONTROLLER_TIMEOUT' });
    emit('junction:updated', await getJunctionState(junctionId));
  });
}

// ─── Public API ───────────────────────────────────────────────────────────────

async function createJunction({ junctionId, name, directions }) {
  const dirs = directions || ['NORTH', 'SOUTH', 'EAST', 'WEST'];
  const signals = TrafficStateMachine.buildInitialSignals(dirs);
  const queues = TrafficStateMachine.buildInitialQueues(dirs);

  const junction = await Junction.create({
    junctionId, name,
    directions: dirs,
    mode: MODE.AUTOMATIC,
    desiredSignals: signals,
    actualSignals: signals,
    queues,
  });

  await audit({ junction_id: junctionId, event_type: 'JUNCTION_CREATED', result: 'INFO', metadata: { name, directions: dirs } });
  emit('junction:created', junction.toObject());
  return junction;
}

/**
 * Process telemetry event — idempotent, deadlock-free.
 * Emergency handling runs INSIDE the same queue task (no nested enqueue).
 */
async function processTelemetryEvent(payload) {
  const { event_id, vehicle_id, vehicle_type, direction, event_type, sequence_no, junction_id, timestamp } = payload;

  return asyncQueue.enqueue(junction_id, async () => {
    // Idempotency check
    const existing = await TelemetryEvent.findOne({ event_id });
    if (existing) {
      return { duplicate: true, result: existing.result, error: existing.error };
    }

    const junction = await Junction.findOne({ junctionId: junction_id });
    if (!junction) {
      await TelemetryEvent.create({ ...payload, processed: false, error: 'Junction not found' });
      return { error: 'Junction not found' };
    }

    // Validate direction
    if (!junction.directions.includes(direction)) {
      await TelemetryEvent.create({ ...payload, processed: false, error: `Invalid direction: ${direction}` });
      return { error: `Invalid direction: ${direction}` };
    }

    let patch;
    if (event_type === 'VEHICLE_ARRIVED') {
      patch = TrafficStateMachine.processArrival(junction, {
        direction, vehicle_id, vehicle_type, arrived_at: new Date(timestamp),
      });
    } else {
      patch = TrafficStateMachine.processCleared(junction, { direction, vehicle_id });
    }

    if (patch.error) {
      await TelemetryEvent.create({ ...payload, processed: false, error: patch.error });
      return { error: patch.error };
    }

    const prevQueues = JSON.parse(JSON.stringify(junction.queues));
    junction.queues = patch.queues;

    // Safety: queue counts must never be negative
    for (const dir of junction.directions) {
      if ((junction.queues[dir] || []).length < 0) {
        return { error: 'Queue count would become negative — rejected' };
      }
    }

    await junction.save();
    await TelemetryEvent.create({ ...payload, processed: true, result: 'ACCEPTED' });

    await audit({
      junction_id, event_type, event_id, vehicle_id, vehicle_type, direction,
      mode: junction.mode,
      previous_state: { queues: prevQueues },
      new_state: { queues: junction.queues },
      result: 'ACCEPTED',
    });

    // Emergency: handle INSIDE this task — no nested enqueue
    if (event_type === 'VEHICLE_ARRIVED' && vehicle_type === 'EMERGENCY') {
      await _handleEmergencyInternal(junction, direction, vehicle_id);
    } else if (event_type === 'VEHICLE_ARRIVED') {
      // Re-fetch fresh junction state after save before scheduling
      const fresh = await Junction.findOne({ junctionId: junction_id });
      await _runSchedulerInternal(fresh);
    }

    emit('junction:updated', await getJunctionState(junction_id));
    return { result: 'ACCEPTED', emergency: vehicle_type === 'EMERGENCY' };
  });
}

/**
 * Emergency handling — runs INSIDE existing queue task, no re-enqueue.
 */
async function _handleEmergencyInternal(junction, direction, vehicleId) {
  const junctionId = junction.junctionId;
  const prevMode = junction.mode;
  const prevSignals = { ...junction.actualSignals };

  clearTransitionTimer(junctionId);

  junction.mode = MODE.EMERGENCY;
  junction.emergencyActive = true;
  junction.emergencyDirection = direction;

  const emergencyGroup = getGroupForDirection(direction);
  const targetSignals = TrafficStateMachine.signalsForGroup(emergencyGroup, junction.directions);

  await _startTransitionOrApply(junction, targetSignals, 'EMERGENCY');

  await audit({
    junction_id: junctionId,
    event_type: 'EMERGENCY_PREEMPTION',
    vehicle_id: vehicleId,
    direction,
    mode: MODE.EMERGENCY,
    previous_state: { mode: prevMode, signals: prevSignals },
    new_state: { mode: MODE.EMERGENCY, desiredSignals: targetSignals },
    result: 'INFO',
  });

  emit('junction:emergency', { junctionId, direction, vehicleId });
}

/**
 * Process operator command — serialized via queue.
 */
async function processCommand(junctionId, command, payload = {}) {
  return asyncQueue.enqueue(junctionId, async () => {
    const junction = await Junction.findOne({ junctionId });
    if (!junction) return { error: 'Junction not found' };

    const prevMode = junction.mode;

    if (command === 'MANUAL_GREEN_REQUEST') {
      const { direction, operatorId } = payload;

      if (junction.mode === MODE.EMERGENCY) {
        await audit({
          junction_id: junctionId, event_type: 'MANUAL_OVERRIDE_REJECTED',
          direction, mode: junction.mode, result: 'REJECTED',
          reason: 'Emergency mode active', operator_id: operatorId,
        });
        return { error: 'Emergency mode active — manual override rejected' };
      }

      if (!direction || !junction.directions.includes(direction)) {
        return { error: `Invalid direction: ${direction}` };
      }

      clearTransitionTimer(junctionId);
      junction.mode = MODE.MANUAL;
      junction.manualOverride = {
        direction,
        requestedAt: new Date(),
        expiresAt: new Date(Date.now() + TIMING.MANUAL_OVERRIDE_EXPIRY_MS),
        operatorId: operatorId || 'OPERATOR',
      };

      const targetSignals = TrafficStateMachine.signalsForGroup(
        getGroupForDirection(direction), junction.directions
      );

      await _startTransitionOrApply(junction, targetSignals, 'MANUAL');

      // Store expiresAt token to prevent stale timer from expiring a newer override
      const expiresAt = junction.manualOverride.expiresAt;
      setTimeout(() => expireManualOverride(junctionId, expiresAt), TIMING.MANUAL_OVERRIDE_EXPIRY_MS);

      await audit({
        junction_id: junctionId, event_type: 'MANUAL_OVERRIDE_ACTIVATED',
        direction, mode: MODE.MANUAL,
        previous_state: { mode: prevMode },
        new_state: { mode: MODE.MANUAL, desiredSignals: targetSignals },
        result: 'ACCEPTED', operator_id: operatorId,
      });

      emit('junction:updated', await getJunctionState(junctionId));
      return { result: 'ACCEPTED', mode: MODE.MANUAL };
    }

    if (command === 'RETURN_TO_AUTOMATIC') {
      clearTransitionTimer(junctionId);
      junction.mode = MODE.AUTOMATIC;
      junction.emergencyActive = false;
      junction.emergencyDirection = null;
      junction.manualOverride = undefined;
      junction.activeTransition = null;
      await junction.save();

      await audit({
        junction_id: junctionId, event_type: 'RETURN_TO_AUTOMATIC',
        mode: MODE.AUTOMATIC,
        previous_state: { mode: prevMode },
        new_state: { mode: MODE.AUTOMATIC },
        result: 'ACCEPTED', operator_id: payload.operatorId,
      });

      emit('junction:updated', await getJunctionState(junctionId));

      // Run scheduler inside same task
      const fresh = await Junction.findOne({ junctionId });
      await _runSchedulerInternal(fresh);
      return { result: 'ACCEPTED', mode: MODE.AUTOMATIC };
    }

    return { error: `Unknown command: ${command}` };
  });
}

async function expireManualOverride(junctionId, expiresAt) {
  await asyncQueue.enqueue(junctionId, async () => {
    const junction = await Junction.findOne({ junctionId });
    if (!junction || junction.mode !== MODE.MANUAL) return;

    // Guard: only expire if this timer matches the current override's expiresAt
    if (junction.manualOverride?.expiresAt) {
      const storedExpiry = new Date(junction.manualOverride.expiresAt).getTime();
      const timerExpiry = new Date(expiresAt).getTime();
      if (storedExpiry !== timerExpiry) return; // newer override exists, skip
    }

    junction.mode = MODE.AUTOMATIC;
    junction.manualOverride = undefined;
    await junction.save();

    await audit({ junction_id: junctionId, event_type: 'MANUAL_OVERRIDE_EXPIRED', mode: MODE.AUTOMATIC, result: 'INFO' });
    emit('junction:updated', await getJunctionState(junctionId));

    const fresh = await Junction.findOne({ junctionId });
    await _runSchedulerInternal(fresh);
  });
}

/**
 * Process controller ACK/NACK/OFFLINE.
 * Only ACK updates actualSignals. Stale ACKs (command no longer pending) are ignored.
 */
async function processControllerResponse(junctionId, commandId, responseType, simulatedDelay = 0) {
  const respond = async () => {
    await asyncQueue.enqueue(junctionId, async () => {
      const cmd = await ControllerCommand.findOne({ command_id: commandId });
      if (!cmd || cmd.status !== 'PENDING') return; // stale ACK — ignore

      clearCommandTimeout(junctionId, commandId);

      const isAck = responseType === CONTROLLER_RESPONSE.ACK || responseType === CONTROLLER_RESPONSE.DELAYED_ACK;
      cmd.status = isAck ? 'ACK' : responseType;
      cmd.responded_at = new Date();
      cmd.response_type = responseType;
      await cmd.save();

      const junction = await Junction.findOne({ junctionId });
      if (!junction) return;

      junction.pendingCommandId = null;

      if (isAck) {
        // Only now update actualSignals to match what controller confirmed
        TrafficStateMachine.assertSafe(cmd.signals); // safety check before applying
        junction.actualSignals = { ...cmd.signals };
        junction.controllerStatus = 'ONLINE';
        // If we were DEGRADED due to timeout and now get ACK, recover
        if (junction.mode === MODE.DEGRADED || junction.mode === MODE.FAIL_SAFE) {
          junction.mode = MODE.AUTOMATIC;
        }
      } else if (responseType === CONTROLLER_RESPONSE.NACK) {
        // NACK: desired ≠ actual → DEGRADED. Do NOT change actualSignals.
        junction.controllerStatus = 'NACK';
        junction.mode = MODE.DEGRADED;
      } else if (responseType === CONTROLLER_RESPONSE.OFFLINE) {
        // OFFLINE: FAIL_SAFE — preserve last confirmed actual, mark status UNKNOWN
        // Never assume signals are RED; physical state is unknown
        junction.controllerStatus = 'UNKNOWN';
        junction.mode = MODE.FAIL_SAFE;
        // actualSignals intentionally NOT changed — last confirmed state preserved
      }

      await junction.save();

      await audit({
        junction_id: junctionId,
        event_type: `CONTROLLER_${responseType}`,
        mode: junction.mode,
        result: 'INFO',
        metadata: { commandId, responseType },
      });

      emit('controller:response', { junctionId, commandId, responseType });
      emit('junction:updated', await getJunctionState(junctionId));
    });
  };

  if (simulatedDelay > 0) {
    setTimeout(respond, simulatedDelay);
    return { queued: true, delay: simulatedDelay };
  }
  await respond();
  return { result: 'PROCESSED' };
}

async function getJunctionState(junctionId) {
  return Junction.findOne({ junctionId }).lean();
}

/**
 * Crash recovery — runs before server accepts requests.
 */
async function recoverAllJunctions() {
  const junctions = await Junction.find({});
  console.log(`[RECOVERY] Found ${junctions.length} junction(s) to recover`);

  for (const junction of junctions) {
    const junctionId = junction.junctionId;

    // Check expired manual override
    if (junction.mode === MODE.MANUAL && junction.manualOverride?.expiresAt) {
      if (new Date(junction.manualOverride.expiresAt) < new Date()) {
        await Junction.updateOne({ junctionId }, { mode: MODE.AUTOMATIC, manualOverride: null });
        console.log(`[RECOVERY] Junction ${junctionId}: manual override expired → AUTOMATIC`);
      }
    }

    // Check pending controller commands
    const pendingCmd = junction.pendingCommandId
      ? await ControllerCommand.findOne({ command_id: junction.pendingCommandId })
      : null;

    if (pendingCmd && pendingCmd.status === 'PENDING') {
      const now = Date.now();
      const timeoutAt = new Date(pendingCmd.timeout_at).getTime();

      if (now > timeoutAt) {
        await handleCommandTimeout(junctionId, pendingCmd.command_id);
        console.log(`[RECOVERY] Junction ${junctionId}: command timed out → DEGRADED`);
        continue;
      }
      scheduleCommandTimeout(junctionId, pendingCmd.command_id, timeoutAt - now);
    }

    // Resume interrupted transitions
    if (junction.activeTransition) {
      const transition = junction.activeTransition;
      const elapsed = Date.now() - new Date(transition.phaseStartedAt).getTime();
      const phaseDuration = transition.phase === TRANSITION_PHASE.YELLOW
        ? TIMING.YELLOW_DURATION_MS : TIMING.ALL_RED_DURATION_MS;
      const remaining = Math.max(0, phaseDuration - elapsed);

      console.log(`[RECOVERY] Junction ${junctionId}: resuming ${transition.phase} in ${remaining}ms`);
      scheduleTransitionAdvance(junctionId, remaining);
      continue;
    }

    // Desired ≠ actual and no active transition → DEGRADED
    const desiredStr = JSON.stringify(junction.desiredSignals);
    const actualStr = JSON.stringify(junction.actualSignals);
    if (desiredStr !== actualStr && junction.mode !== MODE.DEGRADED && junction.mode !== MODE.FAIL_SAFE) {
      await Junction.updateOne({ junctionId }, { mode: MODE.DEGRADED });
      console.log(`[RECOVERY] Junction ${junctionId}: desired/actual mismatch → DEGRADED`);
    }
  }
}

// Public scheduler (used by routes if needed)
async function runScheduler(junctionId) {
  await asyncQueue.enqueue(junctionId, async () => {
    const junction = await Junction.findOne({ junctionId });
    if (junction) await _runSchedulerInternal(junction);
  });
}

module.exports = {
  setIO,
  createJunction,
  processTelemetryEvent,
  processCommand,
  processControllerResponse,
  getJunctionState,
  recoverAllJunctions,
  runScheduler,
};
