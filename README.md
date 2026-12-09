# Factory Floor Traffic & Bay Interlock System

**CSI SMART TECH — Backend Developer Intern Assessment (V3)**

An Industrial IoT Factory Traffic & Bay Interlock Management System that controls vehicle traffic at factory intersections with full safety invariants, concurrency protection, crash recovery, and a real-time operator dashboard.

---

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, Vite, Tailwind CSS, Axios, Socket.IO Client, Lucide React |
| Backend | Node.js, Express.js, Socket.IO |
| Database | MongoDB Atlas (Mongoose) |
| Testing | Jest, Supertest |

---

## MongoDB Atlas Setup

1. Go to [https://cloud.mongodb.com](https://cloud.mongodb.com) and create a free cluster.
2. Create a database user with read/write permissions.
3. Whitelist your IP address (or use `0.0.0.0/0` for development).
4. Click **Connect → Drivers** and copy the connection string.
5. Open `backend/.env` and replace the placeholder:

```
MONGODB_URI=mongodb+srv://YOUR_USER:YOUR_PASSWORD@YOUR_CLUSTER.mongodb.net/factory_traffic?retryWrites=true&w=majority
```

---

## Environment Configuration

Copy `backend/.env.example` to `backend/.env` and fill in:

| Variable | Description |
|----------|-------------|
| `MONGODB_URI` | MongoDB Atlas connection string |
| `PORT` | Backend port (default: 4000) |
| `NODE_ENV` | `development` or `production` |
| `CONTROLLER_TIMEOUT_MS` | Controller ACK timeout in ms (default: 5000) |

---

## Installation

### Prerequisites
- Node.js v18+ (tested on v24.12.0)
- npm v9+
- MongoDB Atlas account

### Backend
```cmd
cd backend
npm install
```

### Frontend
```cmd
cd frontend
npm install
```

---

## Running the Application (Windows)

### 1. Start Backend
```cmd
cd backend
npm run dev
```
Backend runs at: `http://localhost:4000`

### 2. Start Frontend (new terminal)
```cmd
cd frontend
npm run dev
```
Frontend runs at: `http://localhost:3000`

### 3. Create Initial Junction
After both servers are running, open the app at `http://localhost:3000`, go to the **JUNCTIONS** tab, and create Junction A:
- Junction ID: `junction-a`
- Name: `Junction A`

Or via API:
```cmd
curl -X POST http://localhost:4000/api/junctions -H "Content-Type: application/json" -d "{\"junctionId\":\"junction-a\",\"name\":\"Junction A\"}"
```

---

## Running Tests

```cmd
cd backend
npm test
```

27 tests covering all 15 required scenarios pass without a database connection.

---

## API Documentation

See [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) for full endpoint reference and Postman collection.

---

# 1. Architecture & Concurrency Strategy

## Layered Architecture

```
HTTP Request
    │
    ▼
Transport Layer (Express routes + validation)
    │
    ▼
AsyncQueue (per-junction serialized task queue)
    │
    ▼
Domain Engine (TrafficStateMachine — pure JS, no I/O)
    │
    ▼
Persistence Layer (Mongoose + MongoDB Atlas)
    │
    ▼
Socket.IO Emitter (real-time frontend updates)
```

## Concurrency Strategy

**Problem:** Multiple vehicle events may arrive within milliseconds for the same junction, risking race conditions that could violate safety invariants (e.g., two concurrent events both reading stale state and both deciding to set GREEN).

**Solution: Per-Junction AsyncQueue (Actor Pattern)**

Each junction has an independent Promise chain in `AsyncQueue`. All state-changing operations for a junction are serialized through this chain:

```
Junction A queue: [task1] → [task2] → [task3]  (sequential)
Junction B queue: [taskA] → [taskB]             (independent, concurrent with A)
```

- `asyncQueue.enqueue(junctionId, task)` appends the task to that junction's chain.
- The chain never breaks — errors are caught and isolated.
- Different junctions run fully concurrently.

**Additional protections:**
- Mongoose `optimisticConcurrency: true` — uses `__v` version field. If two operations read the same version and both try to save, the second gets a `VersionError` and must retry.
- MongoDB atomic `updateOne` for simple field updates.
- Unique index on `TelemetryEvent.event_id` — database-level deduplication guard.

---

# 2. Scheduling & State Machine

## Signal State Machine

```
ALL_RED ──────────────────────────────────────────────────────┐
   │                                                           │
   ▼                                                           │
GREEN (NS or EW)                                               │
   │                                                           │
   │ (conflicting group needed)                                │
   ▼                                                           │
YELLOW (5 seconds) ──► ALL_RED (2 seconds) ──► GREEN (new) ───┘
```

**Forbidden transitions:** GREEN → GREEN (direct), GREEN → RED (direct).

## Deterministic Scheduling Formula

```
score(direction) = Σ vehicle_priority_score
                 + (oldest_wait_ms / 1000) × 2
                 + starvation_bonus (500 if any vehicle waited > 30s)

group_score(NS) = Σ score(NORTH) + score(SOUTH)
group_score(EW) = Σ score(EAST)  + score(WEST)

winner = argmax(group_score)
tie-break: NS wins
```

**Vehicle Priority Scores:**
| Type | Score |
|------|-------|
| EMERGENCY | 1000 |
| TRUCK | 100 |
| AGV | 20 |
| FORKLIFT | 50 |
| EMPLOYEE_VEHICLE | 10 |

**Properties:**
- Deterministic: identical inputs always produce identical outputs.
- Starvation-safe: waiting time bonus grows linearly; starvation bonus kicks in at 30s.
- Emergency-dominant: EMERGENCY score (1000) overwhelms all other vehicles.

## Operating Modes

| Mode | Description |
|------|-------------|
| AUTOMATIC | Scheduler controls signals |
| MANUAL | Operator-controlled, expires after 60s |
| EMERGENCY | Emergency vehicle preemption active |
| DEGRADED | Desired ≠ actual, or controller NACK |
| FAIL_SAFE | Controller OFFLINE, all signals RED |

---

# 3. Crash Recovery Protocol

On backend restart, `recoverAllJunctions()` runs before accepting requests:

1. **Load all junctions** from MongoDB.
2. **Check pending controller commands:**
   - If `timeout_at` has passed → mark TIMEOUT, set junction to DEGRADED.
   - If still within timeout → re-schedule the timeout timer.
3. **Resume interrupted transitions:**
   - If `activeTransition` exists, calculate remaining phase duration.
   - Re-schedule `advanceTransitionPhase()` with the remaining time.
4. **Detect desired/actual divergence:**
   - If `desiredSignals ≠ actualSignals` and no active transition → set DEGRADED.
5. **Never assume a command succeeded** without explicit ACK.
6. **DEGRADED junctions** require operator `RETURN_TO_AUTOMATIC` or controller ACK to resume.

**Persisted state (survives restart):**
- Junction mode, desired signals, actual signals
- Vehicle queues
- Active transition (phase + phaseStartedAt)
- Pending controller command ID
- Full audit log history

---

# 4. Assumptions / Questions / Requirement Issues

1. **NS group = NORTH+SOUTH simultaneously GREEN.** The spec says "NORTH and SOUTH must never be GREEN simultaneously with EAST and WEST." This implies NS and EW are the two conflicting groups. Both directions in a group go GREEN together.

2. **Manual override direction maps to a group.** Requesting MANUAL GREEN for NORTH gives NORTH+SOUTH green (NS group). This is the safest interpretation — giving only NORTH green while SOUTH is RED would require additional safety analysis not specified.

3. **Emergency preemption still uses YELLOW→ALL_RED.** The spec explicitly states "Never bypass the safety transition sequence for emergency vehicles." Emergency vehicles get priority in scheduling but not in transition safety.

4. **Out-of-order sequence numbers** are handled by rejecting clearance events for vehicles not in the queue. Sequence numbers are stored but not used for strict ordering — the queue state is the source of truth.

5. **Manual override expiry is 60 seconds.** Not specified in requirements; chosen as a reasonable default. Configurable via `TIMING.MANUAL_OVERRIDE_EXPIRY_MS`.

6. **Controller simulation is in-process.** A real PLC adapter would communicate over MQTT/Modbus. The `POST /controller/ack` endpoint simulates the physical controller's response.

---

# 5. Implementation Status & Next Steps

## Completed ✅

- [x] Domain engine (TrafficStateMachine) — pure, testable, framework-independent
- [x] Safety invariants — no conflicting greens, mandatory YELLOW→ALL_RED
- [x] Vehicle queue management with deduplication
- [x] Deterministic scheduling with starvation protection
- [x] Emergency preemption
- [x] Manual override with expiry
- [x] Per-junction AsyncQueue concurrency control
- [x] MongoDB Atlas persistence (all required collections)
- [x] Idempotent telemetry ingestion (event_id deduplication)
- [x] Controller simulation (ACK/NACK/OFFLINE/DELAYED_ACK)
- [x] Controller command timeout → DEGRADED mode
- [x] Crash recovery on restart
- [x] Desired vs actual signal tracking
- [x] Immutable audit logs
- [x] Real-time Socket.IO updates
- [x] React operator dashboard (dark industrial theme)
- [x] Intersection visualization (4 directions, desired+actual signals)
- [x] Concurrent stress test UI
- [x] Audit history with filters
- [x] Junction management (create/switch)
- [x] 27 automated tests (all passing)
- [x] API documentation + Postman collection
- [x] README with all 6 required sections

## Next Steps / Improvements

- [ ] Add JWT authentication for operator commands
- [ ] MQTT adapter for real PLC integration
- [ ] Metrics endpoint (Prometheus-compatible)
- [ ] Rate limiting on telemetry ingestion
- [ ] WebSocket reconnection with state sync on reconnect
- [ ] Multi-junction stress test (test junction isolation)
- [ ] Docker Compose for one-command startup

---

# 6. AI / Tool Usage

AI tools were used as development assistants throughout the project development process.

**AI Tools Used:**
- **Claude AI:** Understanding requirements, planning architecture, explaining complex backend logic, and debugging.

**Areas of AI Assistance:**
- Understanding the traffic signal state machine.
- Designing REST API structures.
- Understanding concurrency and race-condition prevention.
- Debugging backend and frontend issues.
- Reviewing code structure and documentation.

**Developer Responsibility:**

All AI-generated suggestions were reviewed and evaluated before implementation. I am responsible for understanding the project logic, implementation decisions, testing, and final submission.
