# API Documentation — Factory Traffic Control System

Base URL: `http://localhost:4000/api`

---

## Junctions

### POST /junctions
Create a new junction.

**Request Body:**
```json
{
  "junctionId": "junction-a",
  "name": "Junction A",
  "directions": ["NORTH", "SOUTH", "EAST", "WEST"]
}
```

**Response 201:**
```json
{
  "junctionId": "junction-a",
  "name": "Junction A",
  "mode": "AUTOMATIC",
  "desiredSignals": { "NORTH": "RED", "SOUTH": "RED", "EAST": "RED", "WEST": "RED" },
  "actualSignals":  { "NORTH": "RED", "SOUTH": "RED", "EAST": "RED", "WEST": "RED" },
  "queues": { "NORTH": [], "SOUTH": [], "EAST": [], "WEST": [] }
}
```

**Errors:** `400` missing fields | `409` already exists

---

### GET /junctions
List all junctions.

**Response 200:** Array of junction objects.

---

### GET /junctions/:id
Get a single junction by junctionId.

**Response 200:** Junction object.
**Errors:** `404` not found

---

### POST /junctions/:id/commands
Send an operator command to a junction.

**Request Body — Manual Green:**
```json
{
  "command": "MANUAL_GREEN_REQUEST",
  "direction": "NORTH",
  "operatorId": "OPERATOR-1"
}
```

**Request Body — Return to Automatic:**
```json
{
  "command": "RETURN_TO_AUTOMATIC",
  "operatorId": "OPERATOR-1"
}
```

**Supported commands:** `MANUAL_GREEN_REQUEST` | `RETURN_TO_AUTOMATIC`

**Response 200:**
```json
{ "result": "ACCEPTED", "mode": "MANUAL" }
```

**Errors:**
- `400` missing command
- `400` emergency mode active (manual rejected)
- `400` invalid direction
- `400` unknown command

---

### GET /junctions/:id/history
Get immutable audit history for a junction.

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| event_type | string | Filter by event type |
| direction | string | NORTH \| SOUTH \| EAST \| WEST |
| mode | string | AUTOMATIC \| MANUAL \| EMERGENCY \| DEGRADED |
| from | ISO date | Start date |
| to | ISO date | End date |
| limit | number | Max records (default 100) |

**Response 200:** Array of audit log objects.

---

## Telemetry

### POST /telemetry/events
Ingest a vehicle telemetry event. Idempotent via `event_id`.

**Request Body:**
```json
{
  "event_id": "uuid-v4",
  "vehicle_id": "TRK-001",
  "vehicle_type": "TRUCK",
  "direction": "NORTH",
  "event_type": "VEHICLE_ARRIVED",
  "sequence_no": 1,
  "junction_id": "junction-a",
  "timestamp": "2024-01-01T10:00:00.000Z"
}
```

**Supported event_type:** `VEHICLE_ARRIVED` | `VEHICLE_CLEARED`

**Supported vehicle_type:** `EMERGENCY` | `TRUCK` | `FORKLIFT` | `EMPLOYEE_VEHICLE` | `AGV`

**Supported direction:** `NORTH` | `SOUTH` | `EAST` | `WEST`

**Response 201:**
```json
{ "result": "ACCEPTED" }
```

**Response 200 (duplicate):**
```json
{ "duplicate": true, "result": "ACCEPTED" }
```

**Errors:**
- `400` missing/invalid fields
- `422` vehicle already in queue | vehicle not found for clearance | junction not found

---

## Controller Simulation

### POST /controller/ack
Simulate a physical controller response to a pending command.

**Request Body:**
```json
{
  "junction_id": "junction-a",
  "command_id": "uuid-of-pending-command",
  "response_type": "ACK",
  "delay_ms": 0
}
```

**Supported response_type:** `ACK` | `NACK` | `OFFLINE` | `DELAYED_ACK`

- `ACK` — Command executed. Actual signals updated.
- `NACK` — Command rejected. Junction enters DEGRADED mode.
- `OFFLINE` — Controller unreachable. Junction enters FAIL_SAFE, all signals go RED.
- `DELAYED_ACK` — ACK arrives after `delay_ms` milliseconds.

**Response 200:**
```json
{ "message": "Controller response processed", "result": "PROCESSED" }
```

**Errors:** `400` missing fields | `404` command not found | `409` command already resolved

---

### GET /controller/pending
Get all pending controller commands.

**Response 200:** Array of ControllerCommand objects.

---

## Health Check

### GET /health
```json
{ "status": "ok", "timestamp": "2024-01-01T10:00:00.000Z" }
```

---

## Socket.IO Events (Real-time)

Connect to `ws://localhost:4000`

| Event | Payload | Description |
|-------|---------|-------------|
| `junction:updated` | Junction object | Any state change |
| `junction:created` | Junction object | New junction created |
| `junction:emergency` | `{ junctionId, direction, vehicleId }` | Emergency activated |
| `junction:degraded` | `{ junctionId, reason }` | Junction degraded |
| `controller:command` | `{ junctionId, commandId, signals }` | New command issued |
| `controller:response` | `{ junctionId, commandId, responseType }` | Controller responded |

---

## Safety Rules Enforced

1. **No Conflicting Greens** — NORTH/SOUTH never GREEN simultaneously with EAST/WEST.
2. **Mandatory Transition** — GREEN → YELLOW (5s) → ALL_RED (2s) → GREEN.
3. **No Direct State Writes** — Clients submit commands/events only.
4. **Desired vs Actual** — Divergence triggers DEGRADED/FAIL_SAFE mode.

---

## Postman Collection

Import the following into Postman:

```json
{
  "info": { "name": "Factory Traffic System", "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
  "variable": [{ "key": "base", "value": "http://localhost:4000/api" }, { "key": "jid", "value": "junction-a" }],
  "item": [
    { "name": "Health Check", "request": { "method": "GET", "url": "http://localhost:4000/health" } },
    { "name": "Create Junction A", "request": { "method": "POST", "url": "{{base}}/junctions", "header": [{"key":"Content-Type","value":"application/json"}], "body": { "mode": "raw", "raw": "{\"junctionId\":\"junction-a\",\"name\":\"Junction A\"}" } } },
    { "name": "List Junctions", "request": { "method": "GET", "url": "{{base}}/junctions" } },
    { "name": "Get Junction A", "request": { "method": "GET", "url": "{{base}}/junctions/{{jid}}" } },
    { "name": "Vehicle Arrived", "request": { "method": "POST", "url": "{{base}}/telemetry/events", "header": [{"key":"Content-Type","value":"application/json"}], "body": { "mode": "raw", "raw": "{\"event_id\":\"evt-001\",\"vehicle_id\":\"TRK-001\",\"vehicle_type\":\"TRUCK\",\"direction\":\"NORTH\",\"event_type\":\"VEHICLE_ARRIVED\",\"sequence_no\":1,\"junction_id\":\"junction-a\",\"timestamp\":\"2024-01-01T10:00:00Z\"}" } } },
    { "name": "Emergency Arrived", "request": { "method": "POST", "url": "{{base}}/telemetry/events", "header": [{"key":"Content-Type","value":"application/json"}], "body": { "mode": "raw", "raw": "{\"event_id\":\"evt-emg-001\",\"vehicle_id\":\"EMG-001\",\"vehicle_type\":\"EMERGENCY\",\"direction\":\"EAST\",\"event_type\":\"VEHICLE_ARRIVED\",\"sequence_no\":2,\"junction_id\":\"junction-a\",\"timestamp\":\"2024-01-01T10:00:01Z\"}" } } },
    { "name": "Manual Green NORTH", "request": { "method": "POST", "url": "{{base}}/junctions/{{jid}}/commands", "header": [{"key":"Content-Type","value":"application/json"}], "body": { "mode": "raw", "raw": "{\"command\":\"MANUAL_GREEN_REQUEST\",\"direction\":\"NORTH\",\"operatorId\":\"OP-1\"}" } } },
    { "name": "Return to Automatic", "request": { "method": "POST", "url": "{{base}}/junctions/{{jid}}/commands", "header": [{"key":"Content-Type","value":"application/json"}], "body": { "mode": "raw", "raw": "{\"command\":\"RETURN_TO_AUTOMATIC\"}" } } },
    { "name": "Controller ACK", "request": { "method": "POST", "url": "{{base}}/controller/ack", "header": [{"key":"Content-Type","value":"application/json"}], "body": { "mode": "raw", "raw": "{\"junction_id\":\"junction-a\",\"command_id\":\"REPLACE_WITH_COMMAND_ID\",\"response_type\":\"ACK\"}" } } },
    { "name": "Get Pending Commands", "request": { "method": "GET", "url": "{{base}}/controller/pending" } },
    { "name": "Audit History", "request": { "method": "GET", "url": "{{base}}/junctions/{{jid}}/history" } }
  ]
}
```
