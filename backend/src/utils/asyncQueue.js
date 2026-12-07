'use strict';

/**
 * AsyncQueue — per-junction serialized task processor.
 *
 * Ensures only one state-changing operation runs at a time per junction.
 * Different junctions have independent queues and can run concurrently.
 */
class AsyncQueue {
  constructor() {
    this._queues = new Map(); // junctionId → Promise chain
  }

  /**
   * Enqueue a task for a specific junction.
   * Returns a Promise that resolves/rejects with the task result.
   */
  enqueue(junctionId, task) {
    const current = this._queues.get(junctionId) || Promise.resolve();

    const next = current.then(() => task()).catch(err => {
      // Don't let one failure break the chain
      throw err;
    });

    // Store the chain without the rejection so the queue keeps running
    this._queues.set(junctionId, next.catch(() => {}));

    return next;
  }
}

module.exports = new AsyncQueue(); // singleton
