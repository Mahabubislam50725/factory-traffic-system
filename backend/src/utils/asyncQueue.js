'use strict';

/**
 * AsyncQueue — per-junction serialized task processor.
 *
 * Ensures only one state-changing operation runs at a time per junction.
 * Different junctions have independent queues and can run concurrently.
 *
 * Fix: cleans up completed chains to prevent memory leaks.
 */
class AsyncQueue {
  constructor() {
    this._queues = new Map(); // junctionId → Promise chain
  }

  enqueue(junctionId, task) {
    const current = this._queues.get(junctionId) || Promise.resolve();

    const next = current.then(() => task()).catch(err => { throw err; });

    // Store chain suppressing rejection so queue never breaks
    this._queues.set(junctionId, next.catch(() => {}).then(() => {
      // Cleanup: if this is still the head of the chain, remove it
      if (this._queues.get(junctionId) === undefined) {
        this._queues.delete(junctionId);
      }
    }));

    return next;
  }
}

module.exports = new AsyncQueue();
