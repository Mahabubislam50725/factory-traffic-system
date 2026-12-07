const { VEHICLE_PRIORITY, NS_DIRECTIONS, EW_DIRECTIONS, TIMING } = require('./constants');

/**
 * Deterministic Scoring Formula:
 *
 *   score(direction) =
 *     Σ(vehicle_priority_score) * queueWeight
 *     + waitingTimeBonus
 *     + starvationBonus
 *
 * Where:
 *   queueWeight       = sum of priority scores of all vehicles in queue
 *   waitingTimeBonus  = (oldestVehicleWaitMs / 1000) * 2
 *   starvationBonus   = if any vehicle waited > STARVATION_THRESHOLD_MS → +500
 *
 * The group (NS or EW) with the higher total score gets GREEN.
 * Within a group, both directions get GREEN simultaneously.
 *
 * @param {Object} queues - { NORTH: [{vehicle_type, arrived_at},...], SOUTH: [...], ... }
 * @param {number} now - current timestamp ms
 * @returns {string|null} 'NS' | 'EW' | null (if all queues empty)
 */
function computeGroupScore(directions, queues, now) {
  let totalScore = 0;
  let hasVehicles = false;

  for (const dir of directions) {
    const queue = queues[dir] || [];
    for (const v of queue) {
      hasVehicles = true;
      const priorityScore = VEHICLE_PRIORITY[v.vehicle_type] || VEHICLE_PRIORITY.EMPLOYEE_VEHICLE;
      const waitMs = now - new Date(v.arrived_at).getTime();
      const waitBonus = (waitMs / 1000) * 2;
      const starvationBonus = waitMs > TIMING.STARVATION_THRESHOLD_MS ? 500 : 0;
      totalScore += priorityScore + waitBonus + starvationBonus;
    }
  }

  return { score: totalScore, hasVehicles };
}

/**
 * Returns the winning group ('NS' or 'EW') or null if no vehicles waiting.
 */
function selectNextGroup(queues, now = Date.now()) {
  const ns = computeGroupScore(NS_DIRECTIONS, queues, now);
  const ew = computeGroupScore(EW_DIRECTIONS, queues, now);

  if (!ns.hasVehicles && !ew.hasVehicles) return null;
  if (!ns.hasVehicles) return 'EW';
  if (!ew.hasVehicles) return 'NS';

  // Deterministic tie-break: NS wins on equal score
  return ns.score >= ew.score ? 'NS' : 'EW';
}

/**
 * Returns the direction group for a given direction string.
 */
function getGroupForDirection(direction) {
  if (NS_DIRECTIONS.includes(direction)) return 'NS';
  if (EW_DIRECTIONS.includes(direction)) return 'EW';
  return null;
}

module.exports = { selectNextGroup, getGroupForDirection, computeGroupScore };
