'use strict';

const { SIGNAL, MODE, TIMING, NS_DIRECTIONS, EW_DIRECTIONS, TRANSITION_PHASE } = require('./constants');
const { checkNoConflictingGreens, buildAllRedSignals } = require('./safetyInvariants');
const { selectNextGroup, getGroupForDirection } = require('./scheduler');

/**
 * TrafficStateMachine
 *
 * Pure domain engine — no Express, no Mongoose, no I/O.
 * Operates on plain JS objects (junctionDoc fields).
 * All state mutations return a patch object to be persisted by the caller.
 */
class TrafficStateMachine {
  /**
   * Build initial signal state for a junction.
   */
  static buildInitialSignals(directions) {
    return directions.reduce((acc, d) => { acc[d] = SIGNAL.RED; return acc; }, {});
  }

  /**
   * Build initial queue map.
   */
  static buildInitialQueues(directions) {
    return directions.reduce((acc, d) => { acc[d] = []; return acc; }, {});
  }

  /**
   * Compute the desired signal map for a given active group.
   * NS group → NORTH & SOUTH GREEN, EAST & WEST RED (and vice versa).
   */
  static signalsForGroup(group, directions) {
    const signals = {};
    for (const d of directions) {
      if (group === 'NS') {
        signals[d] = NS_DIRECTIONS.includes(d) ? SIGNAL.GREEN : SIGNAL.RED;
      } else {
        signals[d] = EW_DIRECTIONS.includes(d) ? SIGNAL.GREEN : SIGNAL.RED;
      }
    }
    return signals;
  }

  /**
   * Compute the YELLOW transition signals — only the currently-GREEN group goes YELLOW.
   */
  static signalsForYellow(currentDesired, directions) {
    const signals = {};
    for (const d of directions) {
      signals[d] = currentDesired[d] === SIGNAL.GREEN ? SIGNAL.YELLOW : SIGNAL.RED;
    }
    return signals;
  }

  /**
   * Validate safety invariant on a proposed signal map.
   * Throws if violated.
   */
  static assertSafe(signals) {
    const result = checkNoConflictingGreens(signals);
    if (!result.safe) throw new Error(`SAFETY VIOLATION: ${result.reason}`);
  }

  /**
   * Determine what transition steps are needed to move from currentDesired to nextGroup.
   * Returns array of phases: ['YELLOW', 'ALL_RED'] or [] if already correct.
   */
  static requiredTransitionPhases(currentDesired, nextGroup, directions) {
    const currentGreenDirs = directions.filter(d => currentDesired[d] === SIGNAL.GREEN);
    if (currentGreenDirs.length === 0) return []; // already ALL_RED, can go directly

    const currentGroup = NS_DIRECTIONS.includes(currentGreenDirs[0]) ? 'NS' : 'EW';
    if (currentGroup === nextGroup) return []; // same group, no transition needed

    return [TRANSITION_PHASE.YELLOW, TRANSITION_PHASE.ALL_RED];
  }

  /**
   * Process a VEHICLE_ARRIVED event.
   * Returns patch: { queues, auditAction }
   */
  static processArrival(junction, event) {
    const { direction, vehicle_id, vehicle_type, arrived_at } = event;
    const queues = JSON.parse(JSON.stringify(junction.queues)); // deep clone

    const queue = queues[direction] || [];

    // Prevent duplicate vehicle in queue
    if (queue.some(v => v.vehicle_id === vehicle_id)) {
      return { error: `Vehicle ${vehicle_id} already in queue for ${direction}` };
    }

    queue.push({ vehicle_id, vehicle_type, arrived_at: arrived_at || new Date() });
    queues[direction] = queue;

    return { queues };
  }

  /**
   * Process a VEHICLE_CLEARED event.
   * Returns patch: { queues } or { error }
   */
  static processCleared(junction, event) {
    const { direction, vehicle_id } = event;
    const queues = JSON.parse(JSON.stringify(junction.queues));

    const queue = queues[direction] || [];
    const idx = queue.findIndex(v => v.vehicle_id === vehicle_id);

    if (idx === -1) {
      return { error: `Vehicle ${vehicle_id} not found in queue for ${direction}` };
    }

    queue.splice(idx, 1);
    queues[direction] = queue;

    return { queues };
  }

  /**
   * Compute next desired signals based on current state and queues.
   * Returns { desiredSignals, activeGroup } or null if no change needed.
   */
  static computeNextDesired(junction, now = Date.now()) {
    if (junction.mode !== MODE.AUTOMATIC) return null;
    if (junction.activeTransition) return null; // mid-transition, don't reschedule

    const nextGroup = selectNextGroup(junction.queues, now);
    if (!nextGroup) return null;

    const currentGreenDirs = junction.directions.filter(
      d => junction.desiredSignals[d] === SIGNAL.GREEN
    );
    const currentGroup = currentGreenDirs.length > 0
      ? (NS_DIRECTIONS.includes(currentGreenDirs[0]) ? 'NS' : 'EW')
      : null;

    if (currentGroup === nextGroup) return null; // already serving the right group

    const desiredSignals = TrafficStateMachine.signalsForGroup(nextGroup, junction.directions);
    TrafficStateMachine.assertSafe(desiredSignals);

    return { desiredSignals, nextGroup };
  }

  /**
   * Build a transition descriptor to be stored on the junction.
   */
  static buildTransition(fromSignals, toSignals, directions, triggeredBy = 'SCHEDULER') {
    return {
      fromSignals: { ...fromSignals },
      toSignals: { ...toSignals },
      phase: TRANSITION_PHASE.YELLOW,
      phaseStartedAt: new Date(),
      triggeredBy,
      yellowSignals: TrafficStateMachine.signalsForYellow(fromSignals, directions),
      allRedSignals: buildAllRedSignals(directions),
    };
  }

  /**
   * Advance an active transition by one phase.
   * Returns { phase, actualSignals, done }
   */
  static advanceTransition(transition) {
    if (transition.phase === TRANSITION_PHASE.YELLOW) {
      return {
        phase: TRANSITION_PHASE.ALL_RED,
        actualSignals: transition.allRedSignals,
        done: false,
      };
    }
    if (transition.phase === TRANSITION_PHASE.ALL_RED) {
      return {
        phase: TRANSITION_PHASE.COMPLETE,
        actualSignals: transition.toSignals,
        done: true,
      };
    }
    return { done: true };
  }

  /**
   * Check if a transition phase has elapsed.
   */
  static isPhaseElapsed(transition, now = Date.now()) {
    const elapsed = now - new Date(transition.phaseStartedAt).getTime();
    if (transition.phase === TRANSITION_PHASE.YELLOW) {
      return elapsed >= TIMING.YELLOW_DURATION_MS;
    }
    if (transition.phase === TRANSITION_PHASE.ALL_RED) {
      return elapsed >= TIMING.ALL_RED_DURATION_MS;
    }
    return true;
  }

  /**
   * Validate emergency preemption request.
   * Returns the group for the emergency direction.
   */
  static getEmergencyGroup(direction) {
    return getGroupForDirection(direction);
  }
}

module.exports = TrafficStateMachine;
