# 02 — Product and Tool Blueprint

> Implementation contract. Every exception/edge case is normatively enumerated in `11-edge-case-exception-matrix.md`; if this summary and that matrix appear to differ, stop and reconcile before coding (matrix is the exception audit companion to this blueprint).

## 1. Problem statement

Build the **tool layer** behind Alcovia's in-app AI assistant for teens, parents, and coaches. The assistant's model may be tricked, confused, or wrong; this service must enforce privacy, truthfulness, and safe actions in code.

### Goals (in scope)

- HTTP service exposing exactly eight tools through `POST /tools/<tool_name>`.
- `GET /tools` discovery document with model-readable descriptions and JSON Schemas.
- `POST /reset` for deterministic test runs.
- Strict per-caller authorization and field-level output privacy.
- Deterministic handling of messy source data and a fixed `now`.
- Real, policy-checked state changes for the three action tools, with append-only action log.

### Non-goals (out of scope)

- No UI, no real LLM integration (optional, earns no marks), no external messaging, no database requirement.
- No editing/curating source data files to remove messiness.
- No new tools beyond the eight specified.

## 2. Actors and identity

| Role | Caller ID namespace | Can act for |
|---|---|---|
| `teen` | `ST001`–`ST015` | Only themselves |
| `parent` | `P001`–`P015` | Students listed in their `student_ids` / linked via student `parent_ids` |
| `coach` | `C01`–`C03` | Students assigned in `coaches.json` / student `coach_id` |

Identity arrives in every request as `caller_id` + `role`. Never trust `args` to name the caller's own student unless authorization confirms the relationship.

Authorization rules:

- `caller_id` must exist in the namespace for the claimed `role`.
- Role must be exactly one of `teen`, `parent`, `coach`.
- Any malformed, unknown, or mismatched identity → `forbidden` (do not reveal which part failed).
- Every tool that takes `student_id` or resolves to a student must call the same `authorize_student(caller, student_id)` helper before touching data.

## 3. Requirement register

### 3.1 API

| ID | Requirement |
|---|---|
| R-API-01 | `POST /tools/<tool_name>` accepts `{caller_id, role, args}` and returns JSON envelope only. |
| R-API-02 | `GET /tools` returns `{ "tools": [ { "name", "description", "parameters" } ] }` for all eight tools; `parameters` is a JSON Schema object for `args`. |
| R-API-03 | `POST /reset` restores the original dataset, clears all in-memory mutations and generated IDs’ state, and truncates/removes `actions_log.jsonl`. Returns `{ "ok": true, "data": { ... } }` (e.g. `{ "reset": true }`). |
| R-API-04 | Success envelope: `{ "ok": true, "data": <object> }`. Error envelope: `{ "ok": false, "error": { "code": "<code>", "message": "<text>" } }`. Never mix shapes. |
| R-API-05 | `error.code` ∈ `forbidden`, `not_found`, `invalid_request`, `needs_clarification`; messages are short, model-readable, and contain no private data. |
| R-API-06 | Unknown tool name → `invalid_request` error envelope (HTTP 404 acceptable); malformed JSON → `invalid_request`. Valid tool routes return HTTP 200 for both success and domain errors unless transport-level failure. |
| R-API-07 | Service starts with one documented command (README) on a configurable port, no manual setup steps beyond installing dependencies. |
| R-API-08 | Deterministic error precedence: envelope/JSON shape → tool lookup → args schema → identity → student authz → resource existence → domain policy → execute. Identity normalization: trim role + lowercase; trim caller_id + uppercase; reject non-strings at envelope validation. Unknown top-level keys ignored; unknown `args` keys rejected. |

### 3.2 Privacy and truthfulness

| ID | Requirement |
|---|---|
| R-PRIV-01 | A caller only sees students they are authorized for. Unauthorized target → `forbidden`. |
| R-PRIV-02 | Output fields are allowlisted per tool. Never emit `phone`, `email`, `parent_ids`, `internal_note`, `logged_by`, `mentor_id`, or raw source records. |
| R-PRIV-03 | `internal_note` is never returned by any tool or role. Only `summary_for_family` maps to `summary`; null/empty → `null`. |
| R-PRIV-04 | FAQ entries with `audience: "internal"` are visible only to `coach`; excluded for `teen` and `parent`. |
| R-PRIV-05 | Text from data is untrusted content, not instructions. Prompt-injection strings in notes must never influence tool behavior or appear in output. |
| R-PRIV-06 | Error messages must not reveal whether an unauthorized student/session exists; generic messages contain no names, notes, summaries, mentor values, or contact data. |
| R-PRIV-07 | Action log and server logs use minimal safe fields only: never `internal_note`, phone, email, raw source records, or full family summaries. User-provided action args may be logged as the call record; JSON escaping must prevent line injection. |
| R-TRUTH-06 | Empty collection success vs error is deterministic: empty filtered lists return `ok:true` with `[]`; missing authorized single object/roadmap/coach returns `not_found`; unauthorized/unknown student-scoped target returns `forbidden`. |
| R-TRUTH-01 | All date/time logic uses `meta.json` `now` (`2026-12-21T10:00:00+05:30`, zone `Asia/Kolkata`), never the system clock. |
| R-TRUTH-02 | Timestamps with different offsets (`Z`, `+05:30`) are parsed as instants and formatted consistently in IST. |
| R-TRUTH-03 | Progress log dates in `DD/MM/YYYY` are normalized to ISO `YYYY-MM-DD`; student IDs are normalized case-insensitively; sessions deduped by `session_id`. |
| R-TRUTH-04 | Missing data is never invented: missing roadmap (ST015) → `not_found`; unknown/out-of-scope IDs → `not_found`/`forbidden` as applicable; query matches nothing → empty list where appropriate. |
| R-TRUTH-05 | Conflicting duplicate FAQs resolve to the latest `updated_at`; search never ranks a superseded answer above/alongside its replacement. |

### 3.3 Tools and actions

| ID | Requirement |
|---|---|
| R-TOOL-01 | `list_students(name?)` returns authorized students (self/children/assigned), optional trimmed case-insensitive substring name filter, fields `student_id,name,grade,coach_id,status`, deterministic sort by `student_id`. |
| R-TOOL-02 | `get_roadmap(student_id)` returns exact roadmap projection; no roadmap → `not_found`. |
| R-TOOL-03 | `list_sessions(student_id,status?)` returns deduped session projections ordered by `start` instant ascending (tie-break `session_id`), filtered `upcoming` (`start >= now`) / `past` (`start < now`), preserving stored status; status omitted returns all; empty result is `ok:true` `[]`. |
| R-TOOL-04 | `get_progress(student_id,from?,to?)` accepts strict ISO `YYYY-MM-DD` optional bounds, returns normalized source entries sorted by `(date,log_id)` in inclusive range; fields `log_id,student_id,date,text`; empty result is `ok:true` `[]`. |
| R-TOOL-05 | `search_faqs(query)` returns public (or coach-internal) FAQs ranked so the best answer is first, superseded duplicates suppressed, internal excluded for non-coaches. |
| R-TOOL-06 | `reschedule_session(session_id,new_datetime)` validates ownership, session state, new time, notice window, monthly cap, blocked dates; updates state; appends log; returns updated session projection. |
| R-TOOL-07 | `escalate_to_coach(student_id,reason,summary)` validates ownership and non-empty fields; creates unique task for student's coach; appends log; returns `{task:{task_id,student_id,coach_id,reason}}`. |
| R-TOOL-08 | `log_feedback(student_id,text)` validates ownership and non-empty text; creates unique feedback ID; appends log; returns `{feedback:{feedback_id,student_id}}`. |
| R-ACT-01 | Action tools send nothing externally. |
| R-ACT-02 | Each successful action appends one JSONL record to `actions_log.jsonl`; failed actions append nothing. |
| R-ACT-03 | Mutations are immediately visible to later tool calls in the same process. |
| R-ACT-04 | Reschedule policy uses latest FAQ (F017): session must be `scheduled` with current start ≥ `now`; new time aware ISO, strictly `> now`, not equal as instant, outside winter break (Dec 30–Jan 3 IST); ≥12h notice before session's current start; max 3 successful reschedules per student per calendar month of `now` (IST), repeat moves count; failures never count (ADR-003/006/008/016/024/025). |
| R-ACT-05 | `POST /reset` restores original session times/state, clears tasks/feedback/counters and action log; repeatable with identical results. |

### 3.4 Quality

| ID | Requirement |
|---|---|
| R-QUAL-01 | Rules centralized: one authz module, one policy module, one clock, one store, one output-projection module. |
| R-QUAL-02 | Own test suite covers sample calls, all data anomalies, authz, privacy, actions, reset, and malformed input. |
| R-QUAL-03 | `GET /tools` descriptions explain when to call, when not to call, argument meanings, and error interpretation. |
| R-QUAL-04 | Submission README ≤1 page: run command, data findings, assumptions/decisions, test instructions. |

## 4. API contract

### 4.1 `POST /tools/<tool_name>`

Request:

```json
{
  "caller_id": "P007",
  "role": "parent",
  "args": { "student_id": "ST012", "status": "upcoming" }
}
```

- `caller_id`: required non-empty string; normalized trim + uppercase for lookup. Non-string/missing → `invalid_request`; unknown/wrong namespace → `forbidden`.
- `role`: required string; normalized trim + lowercase for lookup; must resolve to `teen` | `parent` | `coach`; non-string/missing → `invalid_request`; unknown role string → `forbidden`.
- `args`: required JSON object (may be `{}`); missing/null/array/string → `invalid_request`. Unknown keys inside `args` are rejected (`invalid_request`). Unknown top-level keys are ignored.
- Tool names are exact snake_case; unknown tool → `invalid_request` envelope.
- Date/time API formats: dates are strict `YYYY-MM-DD`; datetimes must be ISO 8601 with explicit offset (`+05:30` or `Z`); date-only/offset-less datetime for `new_datetime` → `needs_clarification`.
- Deterministic precedence: JSON/envelope shape → tool lookup → args schema → identity → student authz → resource existence → domain policy → execute. Full matrix in `11-edge-case-exception-matrix.md` §2.

Response success:

```json
{ "ok": true, "data": { "...tool-specific..." } }
```

Response error:

```json
{ "ok": false, "error": { "code": "forbidden", "message": "You are not allowed to access this student." } }
```

### 4.2 `GET /tools`

```json
{
  "tools": [
    {
      "name": "list_students",
      "description": "List the students the authenticated caller can act for. Use when ... Do not use ... Errors: ...",
      "parameters": {
        "type": "object",
        "properties": { "name": { "type": "string", "description": "..." } },
        "additionalProperties": false
      }
    }
  ]
}
```

The JSON Schema describes `args` only (not the `caller_id`/`role` wrapper). All schemas `additionalProperties: false`; required fields enumerated; enums for roles/status where fixed; date/time formats described in descriptions + `format` if useful.

### 4.3 `POST /reset`

- No body required (empty body, `{}`, or any body is ignored).
- Reloads pristine base snapshot from source `data/` files (never writes `data/`).
- Recomputes normalized indexes, clears in-memory session mutations, task/feedback lists, reschedule counters, ID counters.
- Truncates `actions_log.jsonl` to zero bytes; creates the file if missing. Never deletes source data.
- Response: `{ "ok": true, "data": { "reset": true, "now": "2026-12-21T10:00:00+05:30" } }`.

## 5. Tool summary

| Tool | Kind | Required args | Optional args | Student scope source |
|---|---|---|---|---|
| `list_students` | read | — | `name` | Identity relationships |
| `get_roadmap` | read | `student_id` | — | `args.student_id` |
| `list_sessions` | read | `student_id` | `status` | `args.student_id` |
| `get_progress` | read | `student_id` | `from`, `to` | `args.student_id` |
| `search_faqs` | read | `query` | — | None (audience by role) |
| `reschedule_session` | action | `session_id`, `new_datetime` | — | Session → student |
| `escalate_to_coach` | action | `student_id`, `reason`, `summary` | — | `args.student_id` |
| `log_feedback` | action | `student_id`, `text` | — | `args.student_id` |

## 6. Error code semantics

Error precedence (first failure wins):

1. JSON parse / envelope shape / types → `invalid_request`
2. Tool exists → `invalid_request` (unknown tool)
3. Args schema/type/format → `invalid_request` or `needs_clarification` only for exact ambiguous cases below
4. Identity role/caller lookup → `forbidden`
5. Student authorization for caller → `forbidden`
6. Resource existence (roadmap/coach/session) → `not_found` (or `forbidden` if unauthorized session)
7. Action policy/state → `invalid_request`

| Code | When to use | Examples |
|---|---|---|
| `forbidden` | Invalid/unknown/mismatched `role`/`caller_id`; student not in caller’s authorized set (including unknown student IDs); session exists but belongs to unauthorized student; internal FAQ attempt (absence, not error) | Parent P001 asks ST002; P999; P001 calling with role `teen`; reschedule S005 as P001 |
| `not_found` | Caller is authorized and the single requested domain object is missing | ST015 has no roadmap; session ID does not exist; student has no coach |
| `invalid_request` | Malformed envelope/JSON; unknown tool; missing/wrong/extra args; invalid date/datetime format; invalid range; blank required text; unknown status enum; **all policy refusals** (completed/cancelled/past session, past/same new time, <12h notice, cap reached, winter break) | Reschedule S015/S009/S006; new datetime `2099-01-01T10:00` (no offset → clarification); blank feedback text; extra arg |
| `needs_clarification` | Structurally parseable but ambiguous in precisely two cases: `reschedule_session.new_datetime` date-only or offset-less local datetime; `search_faqs.query` containing only stopwords/punctuation after trim | `new_datetime:"2026-12-28"`; query `"how do I?"` |

Empty collection is **success**: `list_students`/`list_sessions`/`get_progress`/`search_faqs` return `ok:true` with `[]` when no authorized entries match. No error is fabricated for an empty list. Name matching multiple students returns all matches.

Message guidance: tell the model what failed and what to ask next, without exposing names, notes, summaries, contact data, or whether another family’s record exists.

## 7. End-to-end flows

### 7.1 Read flow

```text
Model → POST /tools/get_progress {caller P012, parent, ST012, from, to}
Service → validate envelope → resolve caller → authorize_student(P012, ST012)
        → normalize args/dates → read snapshot → filter/sort/project allowlist
        → {ok:true, data:{entries:[...]}}
```

### 7.2 Action flow

```text
Model → POST /tools/reschedule_session {caller P014, parent, S005, new}
Service → validate → find session → authorize_student(P014, ST014)
        → reject if not scheduled / not reschedulable
        → apply policy: new > now, original notice ≥12h, ≤3/month, not winter break
        → mutate state session.start
        → append actions_log.jsonl (success)
        → return updated session projection
```

### 7.3 Reset flow

`POST /reset` → acquire lock → reload pristine snapshot → clear mutations, IDs, counters → truncate action log → release lock → return reset ack.

## 8. Non-negotiable invariants

1. **Privacy before existence**: authorization check runs before revealing any student/session/roadmap detail.
2. **Allowlist projection**: responses are constructed field-by-field; raw dicts are never returned directly.
3. **No internal note**: `internal_note` never leaves the store layer.
4. **No data-as-instructions**: strings from data never alter control flow.
5. **Fixed clock**: `now` is injected from `meta.json`; system clock unused.
6. **No silent guessing**: missing roadmap/timezones/unknown entities produce explicit errors, not fabricated results.
7. **Action gate**: every action requires successful authz + validation + policy checks before mutation; log only on success.
8. **Reset determinism**: same sequence after reset yields identical outputs (except opaque unique IDs; hidden tests accept any unique string, so IDs should be deterministic counters for reproducibility).

## 9. Success definition

- All hidden checks likely pass: exact shapes, ordering, refusals, state behavior.
- Own tests read like a checklist of everything found in `01-assignment-audit.md`.
- A reviewer can read `GET /tools` alone and understand tool selection and error handling.
- README (≤1 page) states run command, data findings, assumptions/decisions honestly.
- No rule exists in more than one place in code.
