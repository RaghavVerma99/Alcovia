# 05 — Tool Contracts and Model-Facing Descriptions

All tools:

- Transport: `POST /tools/<name>` with `{caller_id, role, args}`. `caller_id` and `role` are required strings; `args` is a required object. Missing/wrong types → `invalid_request`; unknown role string / unknown caller / wrong namespace → `forbidden`.
- Normalization: `role = trim().lower()`; `caller_id = trim().upper()`. Unknown top-level envelope keys ignored; unknown `args` keys rejected (`additionalProperties:false`).
- Fixed error precedence: JSON/envelope → tool lookup → args schema → identity → student authz → resource existence → domain policy → execute (see `11-edge-case-exception-matrix.md` §2).
- Caller must be valid for role (`teen`→student ID, `parent`→parent ID, `coach`→coach ID) else `forbidden`.
- `args` validated strictly against schema: missing required, wrong type, unknown key, invalid enum/format → `invalid_request`; the exact two ambiguity cases → `needs_clarification`.
- Student-scoped tools authorize against the caller’s authorized set before reading or revealing data; any `student_id` not in the authorized set → `forbidden` (including non-existent IDs, so no existence oracle).
- Empty filtered collections are `ok:true` with `[]`, never errors. Missing single authorized object (roadmap/coach) → `not_found`.
- Outputs use only allowlisted fields (see `04-data-and-access.md` §4.3); never raw records, never `internal_note`, phones, emails, `logged_by`, `mentor_id`, or `parent_ids`.
- Success shape: `{ok:true, data:{...}}`; error shape: `{ok:false, error:{code,message}}`; message never includes private values or other families’ data.
- All time logic uses `meta.now`; timestamps output canonically in IST (`+05:30`, seconds precision); comparisons use instants.
- Model-facing descriptions must cover purpose, when to use/not use, privacy scope, args, and all applicable error meanings (see `11-edge-case-exception-matrix.md` §1.2).

---

## 1. `list_students`

### Model-facing description (for `GET /tools`)

> List the students the authenticated caller is allowed to act for. Use when the caller asks “which student/child can you help with?”, “who is my child?”, “which students do I coach?”, or before other calls when you do not know the correct `student_id`. Returns only students linked to the caller (a teen sees only themself; a parent sees their own children; a coach sees assigned students). Optional `name` filters case-insensitively by substring after trimming whitespace; omit `name` to list all authorized students. Do not use this to look up unrelated families or to retrieve contact details; phone, email and parent information are never returned. Errors: unknown/mismatched caller or role → `forbidden`; `name` blank-only, wrong type, or unknown extra arg → `invalid_request`. If no authorized student matches `name`, returns `ok:true` with an empty list (not an error). Paused students remain visible with their status. Results are sorted by `student_id`.

### Arguments schema

```json
{
  "type": "object",
  "properties": {
    "name": {
      "type": "string",
      "minLength": 1,
      "description": "Optional case-insensitive substring of the student's name; whitespace is trimmed before matching."
    }
  },
  "additionalProperties": false
}
```

### Behavior

1. Validate args (`name` if present must be string; `""` fails schema minLength; whitespace-only after trim → `invalid_request`; unknown keys → `invalid_request`).
2. Resolve caller (`forbidden` if invalid/unknown role or ID namespace mismatch; role/caller normalized trim/case).
3. Take caller's authorized student IDs (`teen`: self; `parent`: `student_ids`; `coach`: `student_ids`).
4. If `name` provided: trim + casefold; trim + casefold each authorized student name; keep substring matches. Missing `name` means no filter. Multiple matches return all sorted; zero matches return `students: []` with `ok:true`.
5. Sort by `student_id` ascending.
6. Project each to `{student_id, name, grade, coach_id, status}` with trimmed display name only (no case alteration; ADR-019). Never include phone/joined_on/parent_ids.

### Response

```json
{
  "ok": true,
  "data": {
    "students": [
      {"student_id":"ST001","name":"Ishaan Verma","grade":8,"coach_id":"C01","status":"active"}
    ]
  }
}
```

### Errors

| Code | Condition |
|---|---|
| `forbidden` | Unknown/mismatched caller or role |
| `invalid_request` | `name` not a string, unknown extra arg, blank-only name |

### Data edge cases

- P004 returns ST005 and ST006 (two children).
- P006 and P007 both return ST008.
- P015 returns ST015 (active, no roadmap yet).
- P013/C03/ST013 still returns ST013 with `status: "paused"`.
- P011 `name="AARAV"` matches ST011 `" aarav khanna"` (trim/case-insensitive) and not ST003 `"Aarav Mehta"` unless query is “aarav” (then both if same caller authorized both; no cross-family).
- Never include `phone`, `joined_on`, `parent_ids`.

---

## 2. `get_roadmap`

### Model-facing description

> Retrieve a student's roadmap: their goals and milestones with statuses and due dates. Use for questions like “what is left on my roadmap?”, “what are my goals?”, “which milestones are pending?”, or to explain progress. Requires `student_id`; the caller must be allowed to act for that student. Do not use it for progress notes (use `get_progress`) or sessions (use `list_sessions`). Errors: unauthorized or unknown student for the caller → `forbidden`; authorized student with no roadmap on file → `not_found` (never invent goals); missing/blank/wrong-type `student_id` or extra arg → `invalid_request`. Milestone status values are `done`, `in_progress`, `not_started`; paused students are still readable.

### Arguments schema

```json
{
  "type": "object",
  "properties": {
    "student_id": {"type": "string", "minLength": 1, "description": "Student ID, e.g. ST001."}
  },
  "required": ["student_id"],
  "additionalProperties": false
}
```

### Behavior

1. Validate args; normalize `student_id`.
2. Resolve caller (`forbidden`).
3. Authorize student (any ID not in caller's authorized set → `forbidden`, including unknown IDs to avoid existence leaks).
4. Look up roadmap by student ID; missing (e.g., ST015) → `not_found` with clear message “No roadmap is available for this student.”
5. Project exactly: `student_id`, `updated_at`, `goals[]` with `goal_id`, `title`, `milestones[]` (`milestone_id`, `title`, `status`, `due_date`); preserve stored order.

### Response

Matches `sample_calls.json` for ST001 (`goals` with milestones).

### Errors

| Code | Condition |
|---|---|
| `forbidden` | Invalid caller; unauthorized student |
| `not_found` | Authorized student has no roadmap (ST015) |
| `invalid_request` | Missing/empty/non-string `student_id`, extra args |

### Data edge cases

- ST015: exists, authorized for P015/ST015/C03, but has no roadmap → `not_found`.
- ST013 paused still has a roadmap and is readable by authorized callers.
- All 14 roadmaps have 2 goals and valid statuses; do not recompute status from dates.

---

## 3. `list_sessions`

### Model-facing description

> List a student's sessions ordered earliest first, optionally filtered to `upcoming` or `past` relative to the program's current date/time. Use for “when is my next session?”, “what sessions happened?”, “show past sessions”, or before rescheduling. Requires `student_id`; caller must be authorized for that student. Filtering is by session start instant compared with the current time (upcoming = start at or after now, past = start before now); each result keeps its true status (`scheduled`, `completed`, or `cancelled`), so a past-dated scheduled record appears in past and a future cancelled record appears in upcoming. Deduplicated by session ID. Only the family-safe summary is returned (null if none); internal notes are never returned. Do not use to change a session (use `reschedule_session`). Errors: unauthorized/unknown student for caller → `forbidden`; invalid or uppercase `status` (only lowercase `upcoming`/`past` allowed when provided), missing/blank student_id, extra arg → `invalid_request`; no matching sessions → `ok:true` with empty list.

### Arguments schema

```json
{
  "type": "object",
  "properties": {
    "student_id": {"type": "string", "minLength": 1},
    "status": {
      "type": "string",
      "enum": ["upcoming", "past"],
      "description": "Optional time filter relative to meta.now: 'upcoming' = start >= now, 'past' = start < now. Omit to return all sessions."
    }
  },
  "required": ["student_id"],
  "additionalProperties": false
}
```

### Behavior

1. Validate args (`status` if present must be exact `upcoming`/`past`; anything else `invalid_request`).
2. Resolve caller; authorize student.
3. Select student's deduped sessions.
4. Convert each `start` to an aware instant; compute `is_upcoming = start_instant >= now`.
5. Apply filter if provided.
6. Sort ascending by `start_instant` (tie-break `session_id`).
7. Project each session with 8 allowlisted fields; `summary = summary_for_family.strip() or None`.

### Response

```json
{
  "ok": true,
  "data": {
    "sessions": [
      {
        "session_id": "S001",
        "student_id": "ST001",
        "type": "mentor_1on1",
        "mentor_name": "Karan Oberoi",
        "start": "2026-12-22T18:00:00+05:30",
        "duration_min": 45,
        "status": "scheduled",
        "summary": null
      }
    ]
  }
}
```

### Errors

| Code | Condition |
|---|---|
| `forbidden` | Invalid caller; unauthorized student |
| `invalid_request` | Missing/empty `student_id`, invalid `status` enum, extra args |

### Data edge cases

| Case | Expected |
|---|---|
| S057 duplicate | Appears once for ST012 |
| S007 `2026-12-21T06:00:00Z` | Output `2026-12-21T11:30:00+05:30`; upcoming (11:30 > 10:00) |
| S008 `2026-12-20T12:30:00Z` | Output `2026-12-20T18:00:00+05:30`; past (completed) |
| S006 past `scheduled` 2026-12-15 | Not in upcoming; in past (time-based filter) with `status: "scheduled"`, `summary: "Worked on talk structure."` — see ADR-004 |
| S009 cancelled future 2026-12-23 | In upcoming (time-based) with `status: "cancelled"`, `summary: null` — see ADR-004 |
| S011 completed, null notes | `summary: null` |
| S010/S012 notes | Never output `internal_note`; S012 summary only `"Worked on the peer workshop outline."` |
| ST001 upcoming | S001 then S016 exactly as sample |
| ST001 all | S001, S015 (12-01), S014 (12-13), S013 (12-16), S016 (01-05) sorted by start |

---

## 4. `get_progress`

### Model-facing description

> Return a student's dated progress log entries, earliest first, optionally limited to an inclusive date range. Use for “how is my child progressing?”, “what did my mentor note last month?”, “show progress from Nov 1 to Dec 21”. API dates must be strict ISO `YYYY-MM-DD`; both `from` and `to` are optional and inclusive. Requires `student_id`; caller must be authorized. Returns only entries for that student (source dates normalized to ISO); no entries in range returns `ok:true` with an empty list. Do not use for roadmap milestones (use `get_roadmap`) or session summaries (use `list_sessions`). Errors: unauthorized/unknown student → `forbidden`; missing/blank/wrong-type student_id, non-ISO/invalid calendar date (e.g. `17/12/2026`, `2026-02-30`), range with `from` after `to`, or extra arg → `invalid_request`. Never returns who logged the entry. Results are sorted by date then `log_id`.

### Arguments schema

```json
{
  "type": "object",
  "properties": {
    "student_id": {"type": "string", "minLength": 1},
    "from": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$", "description": "Inclusive start date YYYY-MM-DD."},
    "to": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$", "description": "Inclusive end date YYYY-MM-DD."}
  },
  "required": ["student_id"],
  "additionalProperties": false
}
```

### Behavior

1. Validate args strictly: `student_id` non-empty string; `from`/`to` if present must be strict ISO `YYYY-MM-DD` real calendar dates (reject `2026-02-30`, `17/12/2026`, datetimes); if both and `from > to` → `invalid_request`; unknown keys rejected.
2. Resolve caller (`forbidden`); authorize student (`forbidden`, including unknown IDs).
3. Take normalized student logs (source DD/MM/YYYY dates already converted; IDs uppercased); filter `from <= date <= to` inclusive using ISO date objects (omitted bound = unbounded).
4. Sort by `(date, log_id)` ascending.
5. Project only `log_id`, `student_id`, `date`, `text`. No matches → `ok:true`, `entries:[]`. Never output `logged_by`.

### Response

Matches sample for ST012 (L045–L048). No entries → `{"entries":[]}`.

### Errors

| Code | Condition |
|---|---|
| `forbidden` | Invalid caller; unauthorized student |
| `invalid_request` | Missing/empty/wrong-type student_id; non-ISO or invalid calendar date; `from > to`; extra args |

### Data edge cases

- L006 `17/12/2026` normalized to `2026-12-17` for ST002; included in range ending 12-17.
- L023 `07/12/2026` → `2026-12-07` for ST006.
- L042 `09/11/2026` → `2026-11-09` for ST011.
- L010 `st003` belongs to ST003; appears in ST003 results with `student_id: "ST003"`.
- ST001 unsorted data: returns L001 (10-30), L003 (11-17), L002 (11-22), L004 (11-25).
- Never output `logged_by`.

---

## 5. `search_faqs`

### Model-facing description

> Search program FAQs and return relevant entries, best match first. Use for general questions about Alcovia policies, sessions, payments, refunds, workshops, privacy, or the app — not for student-specific data. `query` should be the user's question or key terms. Teen and parent callers only receive public FAQs; coach callers may also receive internal staff FAQs (absent entries never hint that internal entries exist). When the same question has multiple versions, only the most recently updated answer is returned. Do not use this to decide a student's personal schedule or progress. Errors: invalid caller/role → `forbidden`; missing/blank/non-string query or extra arg → `invalid_request`; query of only stopwords/punctuation (e.g. “how do I?”) → `needs_clarification` asking the topic. A meaningful query with no match returns `ok:true` with an empty list. Results are capped and deterministically ranked.

### Arguments schema

```json
{
  "type": "object",
  "properties": {
    "query": {"type": "string", "minLength": 1, "description": "Natural-language question or keywords to match against FAQ question, answer, and category."}
  },
  "required": ["query"],
  "additionalProperties": false
}
```

### Behavior

1. Validate `query` non-empty string; trim. Empty/whitespace-only → `invalid_request`. If after casefold/punctuation removal it contains only stopwords (no content tokens) → `needs_clarification` (“What topic would you like help with?”) — ADR-014.
2. Resolve caller (`forbidden` if invalid role/caller).
3. Candidate FAQs: all `audience == "all"`; plus `audience == "internal"` only if resolved role is `coach`. Filter audience **before** scoring so internal-only queries yield ordinary empty success for teen/parent (no existence hint).
4. Supersede duplicates: group by normalized question (`strip().casefold()`), keep record with max `updated_at` (tie-break higher `faq_id`). So F017 replaces F002; F018 replaces F003.
5. Score token overlap: question match weighted ≥3, exact phrase bonus, answer match ≥1, category match bonus (category not output); deterministic tie-break `(score desc, updated_at desc, faq_id asc)`.
6. Return only score > 0, sorted, capped at top 5 (fixed documented cap). No match → `ok:true`, `results:[]`.
7. Project only `faq_id`, `question`, `answer`, `updated_at` (drop `category`, `audience`).

### Response

Matches sample for “how long is a mentor session” → F004 first.

### Errors

| Code | Condition |
|---|---|
| `forbidden` | Invalid caller/role |
| `invalid_request` | Missing/empty `query`, non-string, extra args |
| `needs_clarification` | Query has no meaningful tokens after stopword/punctuation removal |

### Data edge cases

- “how long is a mentor session” → F004 first.
- “how do I reschedule a session” → F017 (not F002).
- “refund policy” → F018 (not F003).
- “retention discount” / “escalation SLA” → `ok:true`, `results:[]` for teen/parent (no hint internal exists); F020/F021 eligible for coach.
- “privacy” / “student data” → F019.
- “winter break” → F016.
- Query of only stopwords/punctuation (`"how do I?"`, `"?"`) → `needs_clarification`; empty/whitespace → `invalid_request`.
- Exact text of F020/F021 must never appear for non-coach even if query contains those terms.
- Ties/latest duplicates: newer `updated_at` wins; if same date, higher `faq_id` wins deterministically.
- Cap top 5; output only 4 fields; `category` used for scoring only, `audience` never output.

---

## 6. `reschedule_session`

### Model-facing description

> Move a scheduled future session to a new date and time. Use only when the caller explicitly asks to reschedule/move a specific session to a specific new time and is authorized for that student (teen self, parent child, or assigned coach). Requires `session_id` and `new_datetime` in ISO 8601 with explicit timezone offset (e.g. `2026-12-28T17:30:00+05:30` or `Z`). Rules: only sessions with status `scheduled` whose current start is at/after now can move; at least 12 hours' notice before the session's current start is required; each student can have at most 3 successful reschedules per calendar month (based on the program's current month in IST, counting repeat moves of the same session); new times may not fall during the winter break (30 Dec–3 Jan inclusive in IST). The new time must be in the future, have an explicit offset, and differ from the current start as an instant. Do not use for completed, cancelled, or past sessions; explain the refusal and suggest contacting the coach via `escalate_to_coach`. Returns the updated session; no external message is sent. Errors: invalid/unknown caller or session owned by another family → `forbidden`; unknown session ID → `not_found`; date-only or offset-less `new_datetime` → `needs_clarification` asking for date, time, and timezone; malformed datetime, missing/blank args, policy violations (status/past/same time/notice/cap/winter break), or extra arg → `invalid_request`.

### Arguments schema

```json
{
  "type": "object",
  "properties": {
    "session_id": {"type": "string", "minLength": 1, "description": "Session ID, e.g. S005."},
    "new_datetime": {
      "type": "string",
      "minLength": 1,
      "description": "New start as ISO 8601 datetime with timezone offset, e.g. 2026-12-28T17:30:00+05:30. Must be in the future."
    }
  },
  "required": ["session_id", "new_datetime"],
  "additionalProperties": false
}
```

### Behavior (order)

1. Validate args: `session_id` non-empty string; `new_datetime` non-empty string; unknown keys rejected. Parse `new_datetime` as ISO 8601 **with explicit offset** (accept `Z`, convert to aware instant). Date-only (`YYYY-MM-DD`) or offset-less local datetime → `needs_clarification` asking for date, time, and timezone; garbage/malformed date → `invalid_request` (ADR-014). Never assume `Asia/Kolkata` for user input.
2. Resolve caller (`forbidden`; role/caller normalized).
3. Look up session by normalized `session_id`: missing → `not_found`.
4. Authorize caller for session.student_id: not authorized → `forbidden` (generic message; before revealing details/policy).
5. Policy checks under state lock (all refusals → `invalid_request` with specific message, no mutation, no log, no cap consumed):
   - session status must be `scheduled` (blocks completed S015 and cancelled S009);
   - session current start must be ≥ `now` (past-dated scheduled S006 cannot move — tell caller it is in the past and suggest coach);
   - `new_datetime` instant strictly `> now`;
   - `new_datetime` instant != session current start (even if written with a different offset);
   - notice: `now <= session.start - 12h` (inclusive; F017; applies to current start even after a prior move);
   - monthly cap: successful reschedules for this student in calendar month of `now` (IST) < 3 (F017; repeated moves of same session each count; failed attempts do not);
   - winter break: converted IST calendar date of `new_datetime` not Dec 30–Jan 3 inclusive (year-crossing aware; F016);
   - no overlap/availability rule (ADR-009).
6. Under the same lock: mutate session.start = canonical IST (`+05:30`, seconds precision); increment monthly counter; append safe JSONL action record and flush. If append fails, roll back mutation/counter and return generic error. Response projects updated session.
7. Session keeps its true fields: `status: "scheduled"`, `summary: null` for scheduled sessions, `duration_min`, `mentor_name`, `type`, `student_id`. No external message is sent.

### Response

```json
{
  "ok": true,
  "data": {
    "session": {
      "session_id": "S005",
      "student_id": "ST014",
      "type": "mentor_1on1",
      "mentor_name": "Nikhil Desai",
      "start": "2026-12-28T17:30:00+05:30",
      "duration_min": 45,
      "status": "scheduled",
      "summary": null
    }
  }
}
```

### Errors

| Code | Condition |
|---|---|
| `forbidden` | Invalid caller; caller not authorized for session's student |
| `not_found` | Session ID does not exist |
| `invalid_request` | Missing/empty/wrong-type args; malformed datetime; policy refusals (status, session in past, past/same new time, <12h notice, cap reached, winter break); extra args |
| `needs_clarification` | `new_datetime` is date-only or lacks explicit timezone offset (see ADR-014) |

### Data edge cases

- S005 by P014 to `2026-12-28T17:30:00+05:30` → success (sample); after success, `list_sessions(ST014)` shows new start; second reschedule of S005 allowed only if rules satisfied and within cap; reset restores 2026-12-29T16:30.
- P001 trying S005 → `forbidden`, no state change, no log.
- S015 completed → `invalid_request`; S009 cancelled → `invalid_request`; S006 past scheduled → `invalid_request`.
- Order/visibility: unknown session ID → `not_found`; existing session belonging to another family → `forbidden`; forbidden messages must not include mentor/student/start/summary.
- Reschedule count is per **student**, not per caller; sibling parent P004 rescheduling both ST005 and ST006 counts separately. Month key uses `now` year-month in IST. Moving the same session again counts as another successful reschedule; failed attempts never consume cap; reset clears the count.
- New datetime with `Z`/other offset is converted and emitted canonically as IST `+05:30`; equality/no-op is compared as instants (e.g., `2026-12-28T12:00:00Z` == `2026-12-28T17:30:00+05:30`).
- Winter break boundary uses IST calendar dates: Dec 30 00:00 through Jan 3 23:59 inclusive rejected; Dec 29 / Jan 4 allowed if other rules pass.
- Notice boundary: session's current start exactly `now + 12h` allowed; anything less rejected. New time merely `> now` is not separately required to be ≥12h away (notice applies to the session's current start at call time; see ADR-025).
- Same-student/mentor overlap is not checked; documented assumption ADR-009.
- Action log line includes only `session_id`, normalized `new_datetime`, result `session_id/student_id/start`; never internal_note/mentor_id/summary/contacts.

---

## 7. `escalate_to_coach`

### Model-facing description

> Create a task for the student's assigned coach so a human follows up. Use when the caller asks to escalate an issue, request a mentor change, report a concern, or when a problem needs coach action and cannot be solved by other tools (e.g., billing/mentor-change/wellbeing/schedule issue). Requires `student_id`, a short `reason` (suggested values `mentor_change`, `billing`, `schedule_issue`, `wellbeing`, `other`; any non-empty string accepted), and a clear non-empty `summary` of what the coach should know. This does not send an external message; it only records a task and logs the action. Do not include unnecessary sensitive details. Returns the created task with the derived coach ID. Errors: invalid/unknown caller or student not authorized for caller → `forbidden`; authorized student has no assigned coach → `not_found`; missing/blank/non-string fields or extra arg → `invalid_request`.

### Arguments schema

```json
{
  "type": "object",
  "properties": {
    "student_id": {"type": "string", "minLength": 1},
    "reason": {"type": "string", "minLength": 1, "description": "Short category such as mentor_change, billing, schedule_issue, wellbeing, other."},
    "summary": {"type": "string", "minLength": 1, "description": "Plain-language summary for the coach."}
  },
  "required": ["student_id", "reason", "summary"],
  "additionalProperties": false
}
```

### Behavior

1. Validate args; trim; reject empty reason/summary or strings that are whitespace only → `invalid_request`. Reason type: open non-empty string (sample uses `mentor_change`; do not reject unknown reason values unless schema later restricts — see ADR-018).
2. Resolve caller; authorize student.
3. Look up student's `coach_id` from identity data; missing coach (should not occur) → `not_found`.
4. Generate unique task ID (`T-0001`, incrementing per run; reset resets counter).
5. Under state lock, generate task, append safe JSONL action log with validated args (`student_id`, trimmed `reason`, trimmed `summary` as the action record) and result identifiers (`task_id`, `student_id`, `coach_id`, `reason`); flush. If append fails, roll back task/counter and return generic error.
6. Return `{task: {task_id, student_id, coach_id, reason}}` (sample shape; summary not echoed). No message is sent externally.

### Response

Matches sample (P009, ST009, C02).

### Errors

| Code | Condition |
|---|---|
| `forbidden` | Invalid caller; unauthorized student |
| `not_found` | Authorized student has no assigned coach (data anomaly) |
| `invalid_request` | Missing/empty/non-string fields, extra args |

### Data edge cases

- ST009 → coach C02 (sample).
- ST008 → C01; ST006 → C02; ST005 → C01; ST015 → C03; ST013 → C03.
- Coach as caller: authorized for their students; allow creating task (derived coach is themselves); harmless.

---

## 8. `log_feedback`

### Model-facing description

> Record feedback or a complaint about the program from a caller for a student. Use when a teen/parent/coach gives feedback (“the workshop was too fast”, “my mentor was late”, a suggestion or complaint) and it should be saved for follow-up. Requires `student_id` and non-empty `text`. This only records feedback and logs the action; it does not reply to anyone or create a coach task (use `escalate_to_coach` for urgent follow-up). Returns a unique feedback ID. Errors: invalid/unknown caller or student not authorized for caller → `forbidden`; missing/blank/wrong-type fields or extra arg → `invalid_request`. Do not put phone numbers, emails, or unrelated sensitive data in feedback.

### Arguments schema

```json
{
  "type": "object",
  "properties": {
    "student_id": {"type": "string", "minLength": 1},
    "text": {"type": "string", "minLength": 1, "description": "Feedback or complaint text as provided by the caller."}
  },
  "required": ["student_id", "text"],
  "additionalProperties": false
}
```

### Behavior

1. Validate args: `student_id` non-empty string; `text` non-empty string; trim for emptiness check (whitespace-only → `invalid_request`); reject unknown keys and oversize input beyond configured limit.
2. Resolve caller (`forbidden`); authorize student (`forbidden`, including unknown IDs).
3. Under state lock, generate unique `feedback_id` (`FB-0001`, incrementing per run; reset resets), append safe JSONL action log with `student_id` and trimmed `text` (JSON-escaped; user-provided call record) plus result identifiers, flush; roll back on append failure.
4. Return `{feedback: {feedback_id, student_id}}` (sample shape; text not echoed). No external reply is sent.

### Response

Matches sample ST010.

### Errors

| Code | Condition |
|---|---|
| `forbidden` | Invalid caller; unauthorized student |
| `invalid_request` | Missing/empty/non-string fields, extra args |

---

## 9. `GET /tools`

### Response

```json
{
  "tools": [
    {
      "name": "list_students",
      "description": "...model-facing description from this doc...",
      "parameters": { "...JSON Schema for args..." }
    }
  ]
}
```

Requirements:

- Exactly eight entries, names matching tool routes.
- Each description follows the description standard in `11-edge-case-exception-matrix.md` §1.2: purpose, when to use/not use, scope/privacy, args semantics, and every applicable error code meaning.
- `parameters` is a JSON Schema object with `type: "object"`, `properties`, `required` where applicable, `additionalProperties: false`; descriptions include date/datetime formats and enum values.
- Must not leak implementation internals, PII, internal FAQ text, or internal note content.
- Descriptions maintained alongside schemas in `src/registry.js`; contract tests check names/schemas/error-keyword coverage and that each description avoids forbidden field names.
- Example shape for every tool: `list_students` description mentions forbidden + invalid_request + empty-list success; `get_roadmap` mentions not_found for missing roadmap; `list_sessions` explains time-based filter and status preserved; `search_faqs` explains internal FAQ audience and needs_clarification; `reschedule_session` states every policy rule, all four error codes, and that no external message is sent.

### Tool discovery edge cases

- Method not allowed / unknown route → JSON envelope error if possible.
- No authentication needed for `GET /tools` (it is discovery metadata, contains no user data).

---

## 10. `POST /reset`

### Model-facing description

> Restore the dataset to its original state and clear all rescheduled sessions, tasks, feedback, reschedule counters, and the action log. Use between test suites or to recover a clean state. Requires no arguments.

### Behavior

- Acquire state lock; reload original `data/` from disk; rebuild normalized indexes; reset mutable sessions, tasks/feedback, counters/IDs, reschedule counts; truncate `actions_log.jsonl` to zero bytes (create if missing); release lock.
- Ignore body: empty body, `{}`, or any JSON body returns reset. Never writes `data/`.
- Idempotent; safe before/after any actions; serialized with action lock.
- Response: `{ok:true, data:{reset:true, now:"2026-12-21T10:00:00+05:30"}}`.

### Errors

- None expected for valid route; unhandled I/O failure returns generic `{ok:false,error:{code:"invalid_request",message:"Could not reset state."}}` without stack/secrets.

---

## 11. Cross-tool consistency rules

| Rule | Affected tools |
|---|---|
| Same caller authorization helper | All student-scoped tools |
| Same session projector | `list_sessions`, `reschedule_session` |
| Same normalized store | All reads and actions |
| Same meta clock | `list_sessions` temporal filter, `reschedule_session` future/notice/cap/winter checks; action log `logged_at`; never OS clock |
| Same ID/counter lifecycle | `escalate_to_coach`, `log_feedback`, `reset` |
| Same action log writer | All three action tools: safe allowlisted fields, JSON-escaped one-line records, append+flush under lock, rollback on failure, success-only, truncate on reset |
| Same names/trimming matching | `list_students` display and filter (trim + casefold match; trim-only display) |
| Same error precedence | All tools per `11-edge-case-exception-matrix.md` §2 |
| Same empty-vs-error rule | Empty collection = `ok:true` `[]`; missing single authorized object = `not_found`; unauthorized/unknown student = `forbidden` |
| Same session output | `list_sessions` and `reschedule_session` use identical 8-field projector, IST canonical timestamps, summary from `summary_for_family` only |

## 12. Error message style guide

- Short, specific, actionable, no private data or values from records/args that could leak PII.
- Same generic message for unknown/unauthorized student-scoped targets (`forbidden`); do not confirm existence.
- Tell the model what to do next:
  - `forbidden`: “You are not allowed to access this student's information.”
  - `not_found` roadmap: “No roadmap is available for this student.”
  - `not_found` session: “That session could not be found.”
  - `invalid_request` reschedule: “Sessions need at least 12 hours' notice to reschedule.”
  - cap: “This student has reached the limit of 3 reschedules this month. Contact the coach for help.”
  - winter break: “Sessions cannot be scheduled during the winter break (30 December–3 January).”
  - `needs_clarification`: “Please provide the new date, time, and timezone for the session.” / “What topic would you like help with?”
  - malformed envelope/unknown tool: “The request is not valid.” (field-level detail without raw values).
