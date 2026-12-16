// A "Store" for express-rate-limit that keeps the hit counters in PostgreSQL (ADR-012).
//
// express-rate-limit's default MemoryStore keeps them in this Node process: a restart or a
// free-plan spin-down sets every counter back to 0, and a second instance of the app would
// count separately. Here the counters live in the table rate_limit_hits, so they survive
// restarts and every instance shares them. Cost: one extra small query per API request.
const rateLimitRepository = require('../repositories/rateLimitRepository');
const { pool } = require('../config/db');

const CLEANUP_EVERY_MS = 10 * 60 * 1000;

class PostgresRateLimitStore {
  // prefix keeps the limiters apart ("rl:login:", "rl:api:", ...); db is the pg pool.
  constructor({ prefix, db = pool, cleanupEveryMs = CLEANUP_EVERY_MS }) {
    this.prefix = prefix;
    this.db = db;
    this.cleanupEveryMs = cleanupEveryMs;
    this.lastCleanup = 0;
    // Tells express-rate-limit that the counts are shared (not local to this process).
    this.localKeys = false;
  }

  // Called once by express-rate-limit with the limiter's options.
  init(options) {
    this.windowMs = options.windowMs;
  }

  fullKey(key) {
    return `${this.prefix}${key}`;
  }

  async get(key) {
    return rateLimitRepository.find(this.fullKey(key), this.db);
  }

  async increment(key) {
    await this.deleteExpiredIfDue();
    return rateLimitRepository.increment(this.fullKey(key), this.windowMs, this.db);
  }

  async decrement(key) {
    await rateLimitRepository.decrement(this.fullKey(key), this.db);
  }

  async resetKey(key) {
    await rateLimitRepository.remove(this.fullKey(key), this.db);
  }

  // At most once every 10 minutes, rows whose window has ended are deleted, so client IP
  // addresses are not kept longer than needed. A failed clean-up only logs: it must not
  // turn the user's request into an error.
  async deleteExpiredIfDue() {
    const now = Date.now();
    if (now - this.lastCleanup < this.cleanupEveryMs) return;
    this.lastCleanup = now;
    try {
      await rateLimitRepository.deleteExpired(this.db);
    } catch (err) {
      console.error('Rate-limit clean-up failed:', err.message);
    }
  }
}

module.exports = { PostgresRateLimitStore };
