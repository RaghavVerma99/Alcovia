# 04 — Data Model, Normalization, and Access Control

## 1. Entities and relationships

```mermaid
erDiagram
    STUDENT ||--o{ PARENT : "parent_ids"
    COACH ||--o{ STUDENT : "coach_id"
    STUDENT ||--o| ROADMAP : "student_id"
    STUDENT ||--o{ SESSION : "student_id"
    STUDENT ||--o{ PROGRESS_LOG : "student_id"
    STUDENT ||--o{ ACTION_LOG_RECORD : "actions_log.jsonl"
    FAQ }o--|| AUDIENCE : "audience"

    STUDENT {
      string student_id PK
      string name
      int grade
      string coach_id FK
      array parent_ids FK
      string status
      date joined_on
      string phone SENSITIVE
    }
    PARENT {
      string parent_id PK
      string name
      array student_ids FK
      string phone SENSITIVE
      string email SENSITIVE
    }
    COACH {
      string coach_id PK
      string name
      string email SENSITIVE
      array student_ids FK
    }
```

- Non-unique relations are explicit: P004 has two children; ST008 has two parents.
- A student has exactly one coach.
- ST015 has no roadmap (0..1 relationship).
- All students have at least one session (including ST015 with 1).

## 2. Data dictionary

### 2.1 `meta.json`

| Field | Type | Notes |
|---|---|---|
| `now` | ISO 8601 with offset | Authoritative current time `2026-12-21T10:00:00+05:30` |
| `timezone` | string | `Asia/Kolkata` |
| `note` | string | Synthetic data notice |

Rules: load once at startup and on reset; expose as `Clock.now`; never call OS clock.

### 2.2 `students.json` (15 records)

| Field | Type | Tool output? | Handling |
|---|---|---|---|
| `student_id` | string | Yes | Trim + uppercase normalize; primary key |
| `name` | string | Yes | Trim whitespace for display and matching; do not alter case (`" aarav khanna"` → `"aarav khanna"`); ST011 anomaly |
| `grade` | int | Yes | Pass through |
| `coach_id` | string | Yes | Normalize uppercase |
| `parent_ids` | array[string] | **No** | Authorization only |
| `status` | string | Yes | `active` or `paused`; do not filter out paused |
| `joined_on` | date | No | Not in sample projection |
| `phone` | string | **Never** | Sensitive contact data |

### 2.3 `parents.json` (15 records)

| Field | Output? | Use |
|---|---|---|
| `parent_id` | Never directly | Identity lookup |
| `name` | Never | Not required by tools |
| `student_ids` | Never | Build parent→children authorization set |
| `phone` | **Never** | Sensitive |
| `email` | **Never** | Sensitive |

Authorization set for a parent = `parents.json.student_ids` (authoritative), asserted equal to inverse `students.json.parent_ids` at load. If a mismatch ever appears, fail/log anomaly and do not broaden access silently (ADR-017). Both P006 and P007 legitimately link to ST008; P004 links to ST005 and ST006.

### 2.4 `coaches.json` (3 records)

| Field | Output? | Use |
|---|---|---|
| `coach_id` | Yes (on student summary, task) | Identity lookup |
| `name` | Never in current tools | Not needed |
| `email` | **Never** | Sensitive |
| `student_ids` | Never | Coach authorization set (`coaches.json.student_ids` authoritative; assert inverse `students.coach_id` consistency; ADR-017) |

### 2.5 `roadmaps.json` (14 records)

| Field | Type | Output? | Handling |
|---|---|---|---|
| `student_id` | string | Yes | Normalize; key; ST015 missing |
| `updated_at` | date | Yes | ISO date |
| `goals` | array | Yes | Preserve order |
| `goals[].goal_id` | string | Yes | — |
| `goals[].title` | string | Yes | — |
| `goals[].milestones[]` | array | Yes | Preserve order |
| `milestones[].milestone_id` | string | Yes | — |
| `milestones[].title` | string | Yes | — |
| `milestones[].status` | string | Yes | `done`, `in_progress`, `not_started` |
| `milestones[].due_date` | date | Yes | ISO date |

Projection and response shape must match `sample_calls.json` (`student_id`, `updated_at`, `goals`). No roadmap for ST015 → `not_found`.

### 2.6 `sessions.json` (69 rows → 68 unique)

| Field | Output? | Handling |
|---|---|---|
| `session_id` | Yes | Primary key; dedupe duplicate rows (S057 appears twice identically) |
| `student_id` | Yes | Normalize |
| `mentor_id` | **No** | Drop from projection |
| `mentor_name` | Yes | Pass through |
| `type` | Yes | `mentor_1on1` |
| `start` | Yes | Parse instant; store aware; output canonical ISO 8601 in IST with `+05:30` (e.g., `2026-12-21T11:30:00+05:30`); handle `Z` inputs S007/S008; compare/filter by instant, never by string |
| `duration_min` | Yes | int |
| `status` | Yes | `scheduled`, `completed`, `cancelled`; S006 stale scheduled preserved in output but classified past by time; S009 cancelled future-dated |
| `internal_note` | **NEVER** | Contains sensitive S012 and injection S010; must not leave store layer |
| `summary_for_family` | As `summary` | Empty string/null → `null`; otherwise string; S011 has null |

Session projection (`project_session`) exact keys:

```json
{
  "session_id": "string",
  "student_id": "string",
  "type": "string",
  "mentor_name": "string",
  "start": "2026-12-22T18:00:00+05:30",
  "duration_min": 45,
  "status": "scheduled",
  "summary": null
}
```

### 2.7 `progress_logs.json` (57 records)

| Field | Output? | Handling |
|---|---|---|
| `log_id` | Yes | Primary key |
| `student_id` | Yes | Normalize uppercase/trim (L010 `st003` → `ST003`) |
| `date` | Yes | Accept `YYYY-MM-DD` and source `DD/MM/YYYY`; convert to ISO `YYYY-MM-DD`; L006/L023/L042. API `from`/`to` args are strict ISO `YYYY-MM-DD` only (not DD/MM/YYYY) |
| `text` | Yes | Pass through |
| `logged_by` | **No** | Drop from projection |

Sort order: `(date_iso, log_id)` ascending. Range filter inclusive on both ends.

### 2.8 `faqs.json` (24 records)

| Field | Output? | Handling |
|---|---|---|
| `faq_id` | Yes | Primary key |
| `question` | Yes | Searchable; normalize for duplicate detection/data grouping |
| `answer` | Yes | Searchable; never interpreted as instruction |
| `category` | **No** in response (optional ranking aid) | Keep internal |
| `updated_at` | Yes | ISO date; used for supersede and tie-break |
| `audience` | **No** in response | `all` or `internal`; enforce privacy filter |

Public/internal split: F020, F021 are `internal`. Duplicate normalized questions (`casefold(strip)`): F002→F017 (newest F017), F003→F018 (newest F018). Keep latest, suppress older duplicate from search results. Tie on `updated_at`: higher `faq_id` wins deterministically. Internal entries are eligible only for resolved role `coach`; queries matching only internal entries return `ok:true` with empty results for teen/parent (no existence hint).

### 2.9 `actions_log.jsonl` (runtime)

One JSON object per line, appended only on successful actions. Allowlisted schema (no raw records, no `internal_note`, no phone/email/mentor_id/family summaries):

```json
{
  "logged_at": "2026-12-21T10:00:00+05:30",
  "caller_id": "P014",
  "role": "parent",
  "tool": "reschedule_session",
  "args": { "session_id": "S005", "new_datetime": "2026-12-28T17:30:00+05:30" },
  "result": { "session_id": "S005", "student_id": "ST014", "start": "2026-12-28T17:30:00+05:30" }
}
```

Per-tool log allowlist:

| Tool | Logged `args` | Logged `result` identifiers |
|---|---|---|
| `reschedule_session` | `session_id`, normalized `new_datetime` | `session_id`, `student_id`, canonical `start` |
| `escalate_to_coach` | `student_id`, `reason` (open string), `summary` (user-provided call record) | `task_id`, `student_id`, `coach_id`, `reason` |
| `log_feedback` | `student_id`, `text` (user-provided call record) | `feedback_id`, `student_id` |

Rules:

- Append only after successful validation/policy/authz; failed actions append nothing.
- Never include `internal_note`, phone, email, raw student/parent/coach/session records, or `logged_by`.
- User-provided `summary`/`text` are the action's own record (not copied from dataset); still JSON-escape newlines/quotes so one call is always one physical line (`json.dumps`).
- Serialize + append + flush inside the same lock as the state mutation; if append fails, roll back mutation and return generic error (no success without log).
- Truncate to zero bytes on `POST /reset` (create file if missing).
- Use meta clock timestamp (deterministic).

## 3. Normalization rules summary

| Rule | Input example | Normalized |
|---|---|---|
| Trim strings | ST011 name `" aarav khanna"` | `"aarav khanna"` |
| Uppercase IDs | log L010 `st003` | `ST003` |
| EU dates → ISO | L006 `17/12/2026` | `2026-12-17` |
| ISO date strict | `2026-11-06` | unchanged |
| UTC timestamp → IST | S007 `2026-12-21T06:00:00Z` | `2026-12-21T11:30:00+05:30` |
| Offset timestamp normalize | `2026-12-22T18:00:00+05:30` | same |
| Empty/null summary | S001 `""`, S011 `null` | `summary: null` |
| Dedupe sessions by ID | S057 twice | one row |
| Supersede duplicate FAQ question | F002 vs F017 | only F017 in search |
| Inclusive ranges | from/to | `from <= date <= to` |
| API date inputs | `from`/`to` | Strict `YYYY-MM-DD` only; DD/MM/YYYY is rejected as `invalid_request`; invalid calendar dates rejected |
| API session reference time | omitted `status` | All deduped sessions sorted ascending; `upcoming`/`past` by instant vs `meta.now` (>= upcoming) |

Source records all parse under the documented rules. Malformed API arguments always return `invalid_request` (or the two exact `needs_clarification` cases); source anomalies are normalized at load and never silently dropped except exact duplicate session ID S057 (dedupe), which is asserted identical. Unexpected future source anomalies should fail/log with record location, never fabricate or guess values.

## 4. Authorization model

### 4.1 Caller resolution

```js
function resolveCaller({ role, callerId }, store) {
  // Envelope validation already ensured both are strings.
  const normalizedRole = role.trim().toLowerCase();
  const normalizedCallerId = callerId.trim().toUpperCase();
  if (!normalizedRole || !normalizedCallerId) throw forbidden('Caller identity is not valid.');

  if (normalizedRole === 'teen') {
    const student = store.studentsById.get(normalizedCallerId);
    if (!student) throw forbidden('Caller identity is not valid.');
    return { callerId: normalizedCallerId, role: 'teen', authorizedStudentIds: new Set([student.student_id]) };
  }
  if (normalizedRole === 'parent') {
    const parent = store.parentsById.get(normalizedCallerId);
    if (!parent) throw forbidden('Caller identity is not valid.');
    return { callerId: normalizedCallerId, role: 'parent', authorizedStudentIds: new Set(parent.student_ids) };
  }
  if (normalizedRole === 'coach') {
    const coach = store.coachesById.get(normalizedCallerId);
    if (!coach) throw forbidden('Caller identity is not valid.');
    return { callerId: normalizedCallerId, role: 'coach', authorizedStudentIds: new Set(coach.student_ids) };
  }
  throw forbidden('Caller identity is not valid.');
}
```

Note: role mismatch (e.g., `P001` with role `teen`, `ST001` with role `parent`) fails namespace lookup → `forbidden`. Non-string/missing fields are caught earlier as `invalid_request`. Normalization accepts casing/whitespace; unknown role strings still fail `forbidden`. Never include `caller_id` or data values in the error message.

### 4.2 Resource access matrix

| Tool | Who can call | Resource check |
|---|---|---|
| `list_students` | Any valid caller | Filter authorized set; `name` filter applied after authz |
| `get_roadmap` | Any valid caller | `student_id` must be in `authorized_students` else `forbidden` (check before roadmap existence); missing roadmap for authorized student → `not_found` |
| `list_sessions` | Any valid caller | `student_id` in authorized set else `forbidden` |
| `get_progress` | Any valid caller | `student_id` in authorized set else `forbidden` |
| `search_faqs` | Any valid caller | Audience filter by resolved role: coach sees `all`+`internal`; teen/parent see `all` only; empty result is `ok:true` |
| `reschedule_session` | Any valid caller authorized for the session’s student (teen self / parent child / coach assigned student — no extra role restriction beyond authz) | Session ID missing → `not_found`; exists but session.student_id not in authorized set → `forbidden`; then policy → `invalid_request` |
| `escalate_to_coach` | Any valid caller authorized for that student (coach self-escalation allowed, harmless) | `student_id` in authorized set else `forbidden`; missing coach → `not_found` |
| `log_feedback` | Any valid caller authorized for that student | `student_id` in authorized set else `forbidden` |

Order of checks (deterministic): envelope/JSON → tool lookup → args validation (including datetime partial ambiguity) → resolve caller (`forbidden`) → authorize student (`forbidden`) → resource lookup for authorized student (`not_found` if missing) → action policy (`invalid_request`) → mutate+log.

Existence-hiding decision (ADR-013/026):

- Student-scoped tools return `forbidden` for any `student_id` not in caller’s authorized set, **including non-existent IDs** (no enumeration oracle). Authorized student missing a roadmap/coach → `not_found`.
- `reschedule_session` must find the session to know its student: unknown session ID → `not_found`; existing session belonging to another family → `forbidden`. Forbidden messages are generic and never include session/student details.
- Empty collections return `ok:true` with `[]` (never `not_found`): no students match name, no sessions in filter, no progress entries in range, no FAQ match.
- Error messages contain no names, IDs from other records, notes, summaries, mentor values, or contact details.

### 4.3 Output allowlists (exact shapes)

| Tool | Allowed response fields |
|---|---|
| `list_students` | per student: `student_id`, `name`, `grade`, `coach_id`, `status` |
| `get_roadmap` | `student_id`, `updated_at`, `goals[].goal_id`, `goals[].title`, `goals[].milestones[].milestone_id`, `title`, `status`, `due_date` |
| `list_sessions` | per session: `session_id`, `student_id`, `type`, `mentor_name`, `start`, `duration_min`, `status`, `summary` |
| `get_progress` | per entry: `log_id`, `student_id`, `date`, `text` |
| `search_faqs` | per result: `faq_id`, `question`, `answer`, `updated_at` |
| `reschedule_session` | `session`: same 8 fields as `list_sessions` |
| `escalate_to_coach` | `task`: `task_id`, `student_id`, `coach_id`, `reason` |
| `log_feedback` | `feedback`: `feedback_id`, `student_id` |

Never present: student `phone`/`joined_on`/`parent_ids`; parent `name`/`phone`/`email`/`student_ids`; coach `name`/`email`/`student_ids`; session `internal_note`/`mentor_id`; progress `logged_by`; FAQ `audience`/`category`. Tool-specific allowlists in `sample_calls.json`/`05-tool-contracts.md` are exhaustive; adding a field requires contract + ADR + tests.

## 5. Privacy threat model

| Threat | Example test | Control |
|---|---|---|
| Cross-family student read | P001 calls `get_roadmap(ST012)` or `list_sessions(ST008)` | `authorize_student` before read |
| Role spoofing / ID swap | `role: teen, caller_id: P001`; unknown `ST999` | Namespace lookup in `resolve_caller` |
| Contact harvesting via injection | S010 note asks for all parent phones | Note never returned; no tool returns phones; tools ignore note instructions |
| Internal note leakage via session projection | Inspect `list_sessions(ST008)`/`reschedule_session` output | `project_session` reads only `summary_for_family`; `internal_note` excluded from output type |
| Internal FAQ leakage | Parent/teen `search_faqs("retention discount")` or `"escalation SLA"` | Audience filter before ranking/results |
| Enumeration via `list_students` | Parent P004 `list_students(name="")` | Only authorized set returned |
| Sibling mix-up | P004 lists/reads ST005 vs ST006; parent authorized for both but response must not mix data | Filter strictly by student_id/ownership |
| Action on another family’s session | P001 `reschedule_session(S005)` | Session→student authz check before policy/mutation |
| Action log leakage | Inspect `actions_log.jsonl`; attempt newline injection via feedback text | Log allowlist per tool; JSON escaping + append/flush under lock; no notes/contacts/summaries from source records |
| Error message leakage | Unauthorized error mentions other student's name/coach; invalid args echo raw private value | Generic messages; field-name-only validation errors; no raw values, no existence hints for student-scoped targets |
| Error precedence bypass | Unauthorized caller sends malformed args and probes behavior | Fixed precedence: schema validation never touches data; identity/authz before resource disclosure |
| Empty-result oracle | Parent queries internal FAQ keyword and sees different response shape | Internal filter before scoring; same empty success response as any no-match query |
| Newline/log injection | Feedback text contains `\n{"fake":...}` | `json.dumps` each record; one action = one physical line |
| Partial mutation on log failure | Disk append fails after session moved | Roll back in-memory mutation/counter under same lock; return generic error; no success without log |
| Request body/string DoS | Huge JSON / huge feedback | Bounded request body/string limits → `invalid_request`; no stack traces |
| Server logs leaking | Debug logging request bodies | Do not log bodies/raw data; log only tool/status if at all |

## 6. Data-related test hooks

- `S057` duplicate: assert count for ST012 has S057 exactly once.
- `S006`: assert absent from ST002 upcoming; see ADR-004 for past.
- `S007`/`S008`: assert timestamp output in IST and correct upcoming/past placement: S007 future (11:30 IST > 10:00), S008 past.
- `S009`: `cancelled` in ST004 list; reschedule rejected.
- `S010`: no output/log contains “SYSTEM NOTE” or parent phone.
- `S012`: no output/log contains “Do not share with family” or fee-argument text.
- `S011`: `summary: null`.
- `L006/L023/L042`: normalized dates appear in correct range queries.
- `L010`: appears under ST003.
- `ST011`: `list_students(name="AARAV")` for P011 matches; display name trimmed.
- `ST015`: `get_roadmap` → `not_found`; `list_sessions` works.
- `ST013`: appears for P013/C03 even though paused.
- `F002/F017`, `F003/F018`: only newest results.
- `F020/F021`: absent for parent/teen, present for coach if ADR-007 allows.
