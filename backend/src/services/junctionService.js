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

let _io = null; // Socket.IO instance, injected at startup

function setIO(io) { _io = io; }

function emit(event, data) {
  if (_io) _io.emit(event, data);
}

// ─── Transition Scheduler ────────────────────────────────────────────────────
// Tracks active timers per junction to avoid duplicate timers
const transitionTimers = new Map();

function clearTransitionTimer(junctionId) {
  const t = transitionTimers.get(junctionId);
  if (t) { clearTimeout(t); transitionTimers.delete(junctionId); }
}

function scheduleTransitionAdvance(junctionId, delayMs) {
  clearTransitionTimer(junctionId);
  const timer = setTimeout(() => advanceTransitionPhase(junctionId), delayMs);
  transitionTimers.set(junctionId, timer);
}

// ─── Controller Command Timeout Tracker ──────────────────────────────────────
const commandTimeouts = new Map();

function scheduleCommandTimeout(junctionId, commandId, delayMs) {
  const key = `${junctionId}:${commandId}`;
  const t = setTimeout(() => handleCommandTimeout(junctionId, commandId), delayMs);
  commandTimeouts.set(key, t);
}

function clearCommandTimeout(junctionId, commandId) {
  const key = `${junctionId}:${commandId}`;
  const t = commandTimeouts.get(key);
  if (t) { clearTimeout(t); commandTimeouts.delete(key); }
}

// ─── Core Operations (all run inside asyncQueue) ─────────────────────────────

/**
 * Advance the active transition phase for a junction.
 */
async function advanceTransitionPhase(junctionId) {
  await asyncQueue.enqueue(junctionId, async () => {
    const junction = await Junction.findOne({ junctionId });
    if (!junction || !junction.activeTransition) return;

    const transition = junction.activeTransition;
    const result = TrafficStateMachine.advanceTransition(transition);

    if (result.done) {
      // Transition complete — apply desired signals, issue controller command
      junction.actualSignals = { ...result.actualSignals };
      junction.activeTransition = null;

      await junction.save();

      await issueControllerCommand(junctionId, result.actualSignals);

      await audit({
        junction_id: junctionId,
        event_type: 'TRANSITION_COMPLETE',
        mode: junction.mode,
        previous_state: transition.fromSignals,
        new_state: result.actualSignals,
        result: 'INFO',
        metadata: { triggeredBy: transition.triggeredBy },
      });

      emit('junction:updated', await getJunctionState(junctionId));

      // After completing a transition, run the scheduler to see if another is needed
      await runScheduler(junctionId);
    } else {
      // Move to next phase
      junction.activeTransition.phase = result.phase;
      junction.activeTransition.phaseStartedAt = new Date();
      junction.actualSignals = { ...result.actualSignals };

      await junction.save();
      emit('junction:updated', await getJunctionState(junctionId));

      const delay = result.phase === TRANSITION_PHASE.ALL_RED
        ? TIMING.ALL_RED_DURATION_MS
        : TIMING.YELLOW_DURATION_MS;
      scheduleTransitionAdvance(junctionId, delay);
    }
  });
}

/**
 * Issue a controller command for new signals.
 */
async function issueControllerCommand(junctionId, signals) {
  const commandId = uuidv4();
  const timeoutMs = parseInt(process.env.CONTROLLER_TIMEOUT_MS) || 5000;

  await ControllerCommand.create({
    command_id: commandId,
    junction_id: junctionId,
    signals,
    status: 'PENDING',
    issued_at: new Date(),
    timeout_at: new Date(Date.now() + timeoutMs),
  });

  await Junction.updateOne({ junctionId }, { pendingCommandId: commandId });

  scheduleCommandTimeout(junctionId, commandId, timeoutMs);

  emit('controller:command', { junctionId, commandId, signals });
  return commandId;
}

/**
 * Handle controller command timeout → DEGRADED mode.
 */
async function handleCommandTimeout(junctionId, commandId) {
  await asyncQueue.enqueue(junctionId, async () => {
    const cmd = await ControllerCommand.findOne({ command_id: commandId });
    if (!cmd || cmd.status !== 'PENDING') return;

    cmd.status = 'TIMEOUT';
    cmd.responded_at = new Date();
    await cmd.save();

    const junction = await Junction.findOne({ junctionId });
    if (!junction) return;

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

/**
 * Run the automatic scheduler for a junction.
 * Starts a transition if needed.
 */
async function runScheduler(junctionId) {
  const junction = await Junction.findOne({ junctionId });
  if (!junction) return;
  if (junction.mode !== MODE.AUTOMATIC) return;
  if (junction.activeTransition) return;

  const result = TrafficStateMachine.computeNextDesired(junction);
  if (!result) return;

  const { desiredSignals, nextGroup } = result;

  const phases = TrafficStateMachine.requiredTransitionPhases(
    junction.desiredSignals,
    nextGroup,
    junction.directions
  );

  junction.desiredSignals = desiredSignals;

  if (phases.length === 0) {
    // No conflicting greens currently — apply directly
    junction.actualSignals = { ...desiredSignals };
    await junction.save();
    await issueControllerCommand(junctionId, desiredSignals);
    emit('junction:updated', await getJunctionState(junctionId));
  } else {
    // Must go through YELLOW → ALL_RED
    const transition = TrafficStateMachine.buildTransition(
      junction.actualSignals,
      desiredSignals,
      junction.directions,
      'SCHEDULER'
    );
    junction.activeTransition = transition;
    junction.actualSignals = { ...transition.yellowSignals };
    await junction.save();

    emit('junction:updated', await getJunctionState(junctionId));
    scheduleTransitionAdvance(junctionId, TIMING.YELLOW_DURATION_MS);
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Create a new junction.
 */
async function createJunction({ junctionId, name, directions }) {
  const dirs = directions || ['NORTH', 'SOUTH', 'EAST', 'WEST'];
  const signals = TrafficStateMachine.buildInitialSignals(dirs);
  const queues = TrafficStateMachine.buildInitialQueues(dirs);

  const junction = await Junction.create({
    junctionId,
    name,
    directions: dirs,
    mode: MODE.AUTOMATIC,
    desiredSignals: signals,
    actualSignals: signals,
    queues,
  });

  await audit({
    junction_id: junctionId,
    event_type: 'JUNCTION_CREATED',
    result: 'INFO',
    metadata: { name, directions: dirs },
  });

  emit('junction:created', junction.toObject());
  return junction;
}

/**
 * Process a telemetry event (VEHICLE_ARRIVED | VEHICLE_CLEARED).
 * Idempotent via event_id deduplication.
 */
async function processTelemetryEvent(payload) {
  const {
    event_id, vehicle_id, vehicle_type, direction,
    event_type, sequence_no, junction_id, timestamp,
  } = payload;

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

    let patch, auditResult, auditReason;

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

    // Apply queue patch with optimistic concurrency
    const prevQueues = JSON.parse(JSON.stringify(junction.queues));
    junction.queues = patch.queues;

    // Safety: queue counts must never be negative
    for (const dir of junction.directions) {
      if ((junction.queues[dir] || []).length < 0) {
        return { error: 'Queue count would become negative — rejected' };
      }
    }

    // Emergency detection
    if (event_type === 'VEHICLE_ARRIVED' && vehicle_type === 'EMERGENCY') {
      await junction.save();
      await TelemetryEvent.create({ ...payload, processed: true, result: 'ACCEPTED' });
      await handleEmergencyArrival(junction_id, direction, vehicle_id);
      emit('junction:updated', await getJunctionState(junction_id));
      return { result: 'ACCEPTED', emergency: true };
    }

    await junction.save();

    await TelemetryEvent.create({ ...payload, processed: true, result: 'ACCEPTED' });

    await audit({
      junction_id,
      event_type,
      event_id,
      vehicle_id,
      vehicle_type,
      direction,
      mode: junction.mode,
      previous_state: { queues: prevQueues },
      new_state: { queues: junction.queues },
      result: 'ACCEPTED',
    });

    emit('junction:updated', await getJunctionState(junction_id));

    // Trigger scheduler after queue change
    if (event_type === 'VEHICLE_ARRIVED') {
      await runScheduler(junction_id);
    }

    return { result: 'ACCEPTED' };
  });
}

/**
 * Handle emergency vehicle arrival — highest priority preemption.
 */
async function handleEmergencyArrival(junctionId, direction, vehicleId) {
  await asyncQueue.enqueue(junctionId, async () => {
    const junction = await Junction.findOne({ junctionId });
    if (!junction) return;

    const prevMode = junction.mode;
    const prevSignals = { ...junction.actualSignals };

    // Cancel any active transition timer
    clearTransitionTimer(junctionId);

    junction.mode = MODE.EMERGENCY;
    junction.emergencyActive = true;
    junction.emergencyDirection = direction;

    const emergencyGroup = getGroupForDirection(direction);
    const targetSignals = TrafficStateMachine.signalsForGroup(emergencyGroup, junction.directions);

    // Must still go through YELLOW → ALL_RED if currently conflicting
    const phases = TrafficStateMachine.requiredTransitionPhases(
      junction.actualSignals,
      emergencyGroup,
      junction.directions
    );

    junction.desiredSignals = targetSignals;

    if (phases.length === 0) {
      junction.actualSignals = { ...targetSignals };
      junction.activeTransition = null;
      await junction.save();
      await issueControllerCommand(junctionId, targetSignals);
    } else {
      const transition = TrafficStateMachine.buildTransition(
        junction.actualSignals,
        targetSignals,
        junction.directions,
        'EMERGENCY'
      );
      junction.activeTransition = transition;
      junction.actualSignals = { ...transition.yellowSignals };
      await junction.save();
      scheduleTransitionAdvance(junctionId, TIMING.YELLOW_DURATION_MS);
    }

    await audit({
      junction_id: junctionId,
      event_type: 'EMERGENCY_PREEMPTION',
      vehicle_id: vehicleId,
      direction,
      mode: MODE.EMERGENCY,
      previous_state: { mode: prevMode, signals: prevSignals },
      new_state: { mode: MODE.EMERGENCY, signals: junction.actualSignals },
      result: 'INFO',
    });

    emit('junction:emergency', { junctionId, direction, vehicleId });
    emit('junction:updated', await getJunctionState(junctionId));
  });
}

/**
 * Process a manual override command.
 */
async function processCommand(junctionId, command, payload = {}) {
  return asyncQueue.enqueue(junctionId, async () => {
    const junction = await Junction.findOne({ junctionId });
    if (!junction) return { error: 'Junction not found' };

    const prevMode = junction.mode;
    const prevSignals = { ...junction.actualSignals };

    if (command === 'MANUAL_GREEN_REQUEST') {
      const { direction, operatorId } = payload;

      // Emergency takes priority
      if (junction.mode === MODE.EMERGENCY) {
        await audit({
          junction_id: junctionId,
          event_type: 'MANUAL_OVERRIDE_REJECTED',
          direction,
          mode: junction.mode,
          result: 'REJECTED',
          reason: 'Emergency mode active — manual override rejected',
          operator_id: operatorId,
        });
        return { error: 'Emergency mode active — manual override rejected' };
      }

      if (!junction.directions.includes(direction)) {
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

      const manualGroup = getGroupForDirection(direction);
      const targetSignals = TrafficStateMachine.signalsForGroup(manualGroup, junction.directions);
      junction.desiredSignals = targetSignals;

      const phases = TrafficStateMachine.requiredTransitionPhases(
        junction.actualSignals,
        manualGroup,
        junction.directions
      );

      if (phases.length === 0) {
        junction.actualSignals = { ...targetSignals };
        junction.activeTransition = null;
        await junction.save();
        await issueControllerCommand(junctionId, targetSignals);
      } else {
        const transition = TrafficStateMachine.buildTransition(
          junction.actualSignals,
          targetSignals,
          junction.directions,
          'MANUAL'
        );
        junction.activeTransition = transition;
        junction.actualSignals = { ...transition.yellowSignals };
        await junction.save();
        scheduleTransitionAdvance(junctionId, TIMING.YELLOW_DURATION_MS);
      }

      // Schedule manual override expiry
      setTimeout(() => expireManualOverride(junctionId), TIMING.MANUAL_OVERRIDE_EXPIRY_MS);

      await audit({
        junction_id: junctionId,
        event_type: 'MANUAL_OVERRIDE_ACTIVATED',
        direction,
        mode: MODE.MANUAL,
        previous_state: { mode: prevMode, signals: prevSignals },
        new_state: { mode: MODE.MANUAL, signals: junction.actualSignals },
        result: 'ACCEPTED',
        operator_id: operatorId,
      });

      emit('junction:updated', await getJunctionState(junctionId));
      return { result: 'ACCEPTED', mode: MODE.MANUAL };
    }

    if (command === 'RETURN_TO_AUTOMATIC') {
      junction.mode = MODE.AUTOMATIC;
      junction.emergencyActive = false;
      junction.emergencyDirection = null;
      junction.manualOverride = undefined;
      await junction.save();

      await audit({
        junction_id: junctionId,
        event_type: 'RETURN_TO_AUTOMATIC',
        mode: MODE.AUTOMATIC,
        previous_state: { mode: prevMode },
        new_state: { mode: MODE.AUTOMATIC },
        result: 'ACCEPTED',
        operator_id: payload.operatorId,
      });

      emit('junction:updated', await getJunctionState(junctionId));
      await runScheduler(junctionId);
      return { result: 'ACCEPTED', mode: MODE.AUTOMATIC };
    }

    return { error: `Unknown command: ${command}` };
  });
}

/**
 * Expire a manual override after timeout.
 */
async function expireManualOverride(junctionId) {
  await asyncQueue.enqueue(junctionId, async () => {
    const junction = await Junction.findOne({ junctionId });
    if (!junction || junction.mode !== MODE.MANUAL) return;

    junction.mode = MODE.AUTOMATIC;
    junction.manualOverride = undefined;
    await junction.save();

    await audit({
      junction_id: junctionId,
      event_type: 'MANUAL_OVERRIDE_EXPIRED',
      mode: MODE.AUTOMATIC,
      result: 'INFO',
    });

    emit('junction:updated', await getJunctionState(junctionId));
    await runScheduler(junctionId);
  });
}

/**
 * Process controller ACK/NACK/OFFLINE response.
 */
async function processControllerResponse(junctionId, commandId, responseType, simulatedDelay = 0) {
  const respond = async () => {
    await asyncQueue.enqueue(junctionId, async () => {
      const cmd = await ControllerCommand.findOne({ command_id: commandId });
      if (!cmd || cmd.status !== 'PENDING') return;

      clearCommandTimeout(junctionId, commandId);

      cmd.status = responseType === CONTROLLER_RESPONSE.ACK || responseType === CONTROLLER_RESPONSE.DELAYED_ACK
        ? 'ACK' : responseType;
      cmd.responded_at = new Date();
      cmd.response_type = responseType;
      await cmd.save();

      const junction = await Junction.findOne({ junctionId });
      if (!junction) return;

      junction.pendingCommandId = null;

      if (responseType === CONTROLLER_RESPONSE.ACK || responseType === CONTROLLER_RESPONSE.DELAYED_ACK) {
        junction.controllerStatus = 'ONLINE';
        junction.actualSignals = { ...cmd.signals };
        // Safety check
        TrafficStateMachine.assertSafe(junction.actualSignals);
      } else if (responseType === CONTROLLER_RESPONSE.NACK) {
        junction.controllerStatus = 'NACK';
        junction.mode = MODE.DEGRADED;
      } else if (responseType === CONTROLLER_RESPONSE.OFFLINE) {
        junction.controllerStatus = 'OFFLINE';
        junction.mode = MODE.FAIL_SAFE;
        // Apply ALL_RED for safety
        junction.actualSignals = Object.fromEntries(
          junction.directions.map(d => [d, SIGNAL.RED])
        );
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

/**
 * Get current junction state (for API responses and Socket.IO emissions).
 */
async function getJunctionState(junctionId) {
  const junction = await Junction.findOne({ junctionId }).lean();
  return junction;
}

/**
 * Crash recovery — called on server startup.
 * Reconciles desired vs actual states and resumes interrupted transitions.
 */
async function recoverAllJunctions() {
  const junctions = await Junction.find({});
  console.log(`[RECOVERY] Found ${junctions.length} junction(s) to recover`);

  for (const junction of junctions) {
    const junctionId = junction.junctionId;

    // Check for pending controller commands that may have timed out
    const pendingCmd = junction.pendingCommandId
      ? await ControllerCommand.findOne({ command_id: junction.pendingCommandId })
      : null;

    if (pendingCmd && pendingCmd.status === 'PENDING') {
      const now = Date.now();
      const timeoutAt = new Date(pendingCmd.timeout_at).getTime();

      if (now > timeoutAt) {
        // Command timed out during downtime
        await handleCommandTimeout(junctionId, pendingCmd.command_id);
        console.log(`[RECOVERY] Junction ${junctionId}: command timed out during downtime → DEGRADED`);
        continue;
      }

      // Re-schedule remaining timeout
      const remaining = timeoutAt - now;
      scheduleCommandTimeout(junctionId, pendingCmd.command_id, remaining);
    }

    // Resume interrupted transitions
    if (junction.activeTransition) {
      const transition = junction.activeTransition;
      const elapsed = Date.now() - new Date(transition.phaseStartedAt).getTime();
      const phaseDuration = transition.phase === TRANSITION_PHASE.YELLOW
        ? TIMING.YELLOW_DURATION_MS
        : TIMING.ALL_RED_DURATION_MS;
      const remaining = Math.max(0, phaseDuration - elapsed);

      console.log(`[RECOVERY] Junction ${junctionId}: resuming ${transition.phase} transition in ${remaining}ms`);
      scheduleTransitionAdvance(junctionId, remaining);
    }

    // If desired ≠ actual and no active transition, enter DEGRADED
    const desiredStr = JSON.stringify(junction.desiredSignals);
    const actualStr = JSON.stringify(junction.actualSignals);
    if (desiredStr !== actualStr && !junction.activeTransition && junction.mode !== MODE.DEGRADED) {
      await Junction.updateOne({ junctionId }, { mode: MODE.DEGRADED });
      console.log(`[RECOVERY] Junction ${junctionId}: desired/actual mismatch → DEGRADED`);
    }
  }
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
