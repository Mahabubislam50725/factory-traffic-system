const { SIGNAL, CONFLICTING_PAIRS } = require('./constants');

/**
 * Validates that no two conflicting directions are simultaneously GREEN.
 * Returns { safe: true } or { safe: false, reason: string }
 */
function checkNoConflictingGreens(signals) {
  for (const [a, b] of CONFLICTING_PAIRS) {
    if (signals[a] === SIGNAL.GREEN && signals[b] === SIGNAL.GREEN) {
      return { safe: false, reason: `Conflicting GREEN: ${a} and ${b} are both GREEN` };
    }
  }
  return { safe: true };
}

/**
 * Validates a proposed transition does not skip mandatory YELLOW/ALL_RED.
 * from: current signal for a direction, to: proposed signal
 */
function checkTransitionLegal(from, to) {
  if (from === SIGNAL.GREEN && to === SIGNAL.GREEN) {
    return { legal: false, reason: 'Direct GREEN→GREEN transition is forbidden' };
  }
  if (from === SIGNAL.GREEN && to === SIGNAL.RED) {
    return { legal: false, reason: 'Direct GREEN→RED transition is forbidden; must go through YELLOW→ALL_RED' };
  }
  return { legal: true };
}

/**
 * Builds a safe ALL_RED signal map for all directions.
 */
function buildAllRedSignals(directions) {
  return directions.reduce((acc, d) => { acc[d] = SIGNAL.RED; return acc; }, {});
}

module.exports = { checkNoConflictingGreens, checkTransitionLegal, buildAllRedSignals };
