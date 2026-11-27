import test from "node:test";
import assert from "node:assert/strict";
import { CentralCRM } from "../src/central_crm.ts";
import { getRuntimeConfig } from "../src/runtimeConfig.ts";

// Mock SQLite storage matching DurableObjectStorage API used by CentralCRM
class MockSqliteStorage {
  constructor() {
    this.db = new Map();
    this.tables = {
      crm_events: [],
      crm_meta: new Map(),
      usage_counters: new Map(),
      inference_queue: [],
      owner_leads: new Map(),
      admin_sessions: new Map(),
    };
  }

  transactionSync(fn) {
    return fn();
  }

  get sql() {
    const self = this;
    return {
      exec(query, ...params) {
        return self._execute(query, params);
      },
    };
  }

  _execute(query, params) {
    const q = query.trim();
    if (q.startsWith("CREATE") || q.startsWith("ALTER")) {
      return { toArray: () => [] };
    }

    if (q.startsWith("DELETE FROM inference_queue")) {
      if (
        q.includes(
          "WHERE (lease_until > 0 AND lease_until < ?) OR (lease_until = 0 AND COALESCE(NULLIF(last_seen, 0), created_at) < ?)",
        )
      ) {
        const [maxLease, minHeartbeat] = params;
        this.tables.inference_queue = this.tables.inference_queue.filter((row) => {
          if (row.lease_until > 0 && row.lease_until < maxLease) return false;
          const heartbeat = row.last_seen && row.last_seen !== 0 ? row.last_seen : row.created_at;
          if (row.lease_until === 0 && heartbeat < minHeartbeat) return false;
          return true;
        });
        return { toArray: () => [] };
      }
      if (q.includes("WHERE request_id=?")) {
        const [reqId] = params;
        this.tables.inference_queue = this.tables.inference_queue.filter(
          (r) => r.request_id !== reqId,
        );
        return { toArray: () => [] };
      }
    }

    if (q.startsWith("INSERT INTO inference_queue")) {
      const [requestId, createdAt, lastSeen] = params;
      const existing = this.tables.inference_queue.find((r) => r.request_id === requestId);
      if (existing) {
        existing.last_seen = lastSeen;
      } else {
        this.tables.inference_queue.push({
          request_id: requestId,
          created_at: createdAt,
          lease_until: 0,
          last_seen: lastSeen,
        });
      }
      return { toArray: () => [] };
    }

    if (q.startsWith("SELECT count(*) AS count FROM inference_queue WHERE lease_until > ?")) {
      const [now] = params;
      const count = this.tables.inference_queue.filter((r) => r.lease_until > now).length;
      return { toArray: () => [{ count }] };
    }

    if (
      q.startsWith(
        "SELECT request_id FROM inference_queue WHERE lease_until=0 ORDER BY created_at,request_id LIMIT 1",
      )
    ) {
      const unleased = this.tables.inference_queue
        .filter((r) => r.lease_until === 0)
        .sort((a, b) => a.created_at - b.created_at || a.request_id.localeCompare(b.request_id));
      return { toArray: () => (unleased.length ? [{ request_id: unleased[0].request_id }] : []) };
    }

    if (q.startsWith("UPDATE inference_queue SET lease_until=? WHERE request_id=?")) {
      const [leaseUntil, requestId] = params;
      const row = this.tables.inference_queue.find((r) => r.request_id === requestId);
      if (row) row.lease_until = leaseUntil;
      return { toArray: () => [] };
    }

    return { toArray: () => [] };
  }
}

test("inference_queue: enforces concurrency limit and FIFO acquisition", async () => {
  const storage = new MockSqliteStorage();
  const config = getRuntimeConfig({ AI_MAX_CONCURRENCY: "5" });
  const crm = new CentralCRM(storage, config, {});

  // 5 requests acquire concurrently
  const reqs = ["r1", "r2", "r3", "r4", "r5"];
  for (const r of reqs) {
    const ok = crm.acquireInference(r, 5);
    assert.equal(ok, true, `${r} should acquire`);
  }

  // 6th request cannot acquire
  const r6 = crm.acquireInference("r6", 5);
  assert.equal(r6, false, "r6 should be queued because limit=5 reached");

  // Releasing r1 allows r6 to acquire
  crm.releaseInference("r1");
  const r6Retry = crm.acquireInference("r6", 5);
  assert.equal(r6Retry, true, "r6 should acquire after r1 is released");
});

test("inference_queue: active polling heartbeat prevents pruning past 15 seconds", async () => {
  const storage = new MockSqliteStorage();
  const config = getRuntimeConfig({});
  const crm = new CentralCRM(storage, config, {});

  // Saturate 1 slot
  assert.equal(crm.acquireInference("holder", 1), true);

  // Queued request r_wait joins
  assert.equal(crm.acquireInference("r_wait", 1), false);

  // Fast forward virtual time by 20 seconds while r_wait actively polls
  const originalNow = Date.now;
  try {
    let virtualTime = Date.now();
    for (let step = 1; step <= 20; step++) {
      virtualTime += 1000;
      Date.now = () => virtualTime;
      // Heartbeat polling every second
      assert.equal(crm.acquireInference("r_wait", 1), false);
    }

    // Verify r_wait is still in queue with original created_at intact
    const row = storage.tables.inference_queue.find((r) => r.request_id === "r_wait");
    assert.ok(row, "r_wait must NOT be pruned while actively polling");
    assert.ok(virtualTime - row.created_at >= 20000, "original created_at must be preserved");

    // Holder releases
    crm.releaseInference("holder");

    // r_wait now successfully acquires
    assert.equal(
      crm.acquireInference("r_wait", 1),
      true,
      "r_wait must successfully acquire when slot frees",
    );
  } finally {
    Date.now = originalNow;
  }
});

test("inference_queue: abandoned request without heartbeat is pruned after 15s without blocking", async () => {
  const storage = new MockSqliteStorage();
  const config = getRuntimeConfig({});
  const crm = new CentralCRM(storage, config, {});

  // Fill single slot
  assert.equal(crm.acquireInference("active", 1), true);

  // Abandoned request r_dead queued, then client drops connection (never polls again)
  assert.equal(crm.acquireInference("r_dead", 1), false);

  const originalNow = Date.now;
  try {
    // 16 seconds pass
    Date.now = () => originalNow() + 16000;

    // A new request r_new arrives
    const rNewOk = crm.acquireInference("r_new", 1);
    assert.equal(rNewOk, false, "still blocked by 'active'");

    // Verify r_dead was pruned because last_seen was older than 15s
    const deadRow = storage.tables.inference_queue.find((r) => r.request_id === "r_dead");
    assert.equal(deadRow, undefined, "abandoned r_dead must be pruned");

    // Active releases
    crm.releaseInference("active");

    // r_new now acquires without deadlock
    assert.equal(
      crm.acquireInference("r_new", 1),
      true,
      "r_new acquires cleanly without being blocked by dead r_dead",
    );
  } finally {
    Date.now = originalNow;
  }
});

test("inference_queue: expired lease (>60s) is automatically recovered", async () => {
  const storage = new MockSqliteStorage();
  const config = getRuntimeConfig({});
  const crm = new CentralCRM(storage, config, {});

  // Worker leases slot but crashes without calling releaseInference
  assert.equal(crm.acquireInference("crashed_worker", 1), true);

  const originalNow = Date.now;
  try {
    // 65 seconds pass (lease was for 60s)
    Date.now = () => originalNow() + 65000;

    // Next worker attempts to acquire
    const ok = crm.acquireInference("next_worker", 1);
    assert.equal(ok, true, "expired lease must be pruned and slot reclaimed");
  } finally {
    Date.now = originalNow;
  }
});
