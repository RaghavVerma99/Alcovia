# 11 — Edge Cases, Exceptions, and Description Audit

This document is the exhaustive exception register for the tool layer. It audits:
1. the assignment and tool **descriptions** (what a model/human reads), and
2. every edge case where data, privacy, identity, time, or actions can go wrong.

Use this file together with `05-tool-contracts.md` (normative behavior) and `07-test-plan.md` (proof).

## 1. Description audit

### 1.1 Brief (`ASSIGNMENT.md`) description audit

| # | Brief wording | Ambiguity / trap | Resolution |
|---|---|---|---|
| B-01 | "status (`upcoming`, `past` or omitted)" | Not defined whether classification uses stored `status` or time; data has stale `scheduled` past session S006 and future `cancelled` S009 | Time-based partition around `meta.now`; preserve stored status; ADR-004 |
| B-02 | "error.code is one of forbidden, not_found, invalid_request, needs_clarification. Choose the one that fits" | No precedence when multiple errors apply; policy refusals could be `forbidden` or `invalid_request` | Deterministic precedence + code table in §2; ADR-013/ADR-021 |
| B-03 | "GET /tools returns the list of tools, each with a name, a description and a JSON schema" | Wrapper shape and schema key name unstated | `{"tools":[{name,description,parameters}]}`; ADR-010 |
| B-04 | "action tools send nothing to anyone... appended to `actions_log.jsonl`" | Log location/schema/lifecycle unspecified | Root JSONL, redacted schema, append on success only, truncate on reset; ADR-012/ADR-023 |
| B-05 | "Changes must be visible to later calls" | Process lifetime vs restart persistence unstated | In-memory mutable state visible within process; reset restores disk; ADR-002/015 |
| B-06 | "POST /reset restores original dataset and clears action log" | Response shape and counter/ID reset unstated | `{ok:true,data:{reset:true,now:...}}`; reload from `data/`, reset counters/IDs, truncate log; ADR-002 |
| B-07 | "at least 24/12 hours' notice... 2/3 sessions a month" appears only inside duplicate FAQs | Must pick authoritative policy and define counting basis | Latest updated FAQ F017 wins: 12h notice (before session's current start), max 3 successful reschedules/student/calendar month of `now`; ADR-003/025 |
| B-08 | "If data does not support an answer, the tool says so" | Which errors vs empty success? | Empty collection -> `ok:true` empty; missing authorized single object -> `not_found`; unknown/unauthorized -> `forbidden` per ADR-013/026 |
| B-09 | "caller_id and role are authenticated identity... exactly as they would arrive" | Does service validate namespace/role mismatch? | Yes: role namespace lookup; mismatch/unknown -> `forbidden`; casing/whitespace normalized; ADR-021 |
| B-10 | "Privacy: caller only gets what they would be allowed to see in the real app" | Hidden fields exist in raw data; injection/sensitive notes | Strict field allowlists; `internal_note` and contacts never output/logged; internal FAQs coach-only; ADR-007/020 |
| B-11 | "Actions are real... an action that should not happen must be refused" | Conflict/availability rules not in data | Enforce only documented policy (state, time, notice, cap, break, no-op); no invented availability rules; ADR-006/008/009/016 |
| B-12 | "Using AI tools is fine... be ready to explain every line" | Docs must be honest, not aspirational | Docs describe actual contract and all assumptions; README ≤1 page; drift checklist enforces |

### 1.2 Model-facing tool description standard

Every `GET /tools` entry description must contain, in plain text:

1. **Purpose:** what the tool does in one sentence.
2. **When to use / when not to use:** example questions and neighboring tools to use instead.
3. **Scope and privacy:** whose data can be accessed, that only authorized students are visible, and that no contacts/internal notes are exposed.
4. **Arguments semantics:** optional/required, formats, normalization, ordering/filter behavior.
5. **Error semantics:** what `forbidden`, `not_found`, `invalid_request`, and `needs_clarification` mean **for this tool**, including when empty success is returned instead of an error.
6. **Action policy:** for action tools, all refusal rules and that no external message is sent.

Checklist per tool (all must be true after final wording):

| Tool | Purpose/when | Privacy/scope | Args/format | All applicable error meanings | Policy/state |
|---|---|---|---|---|---|
| `list_students` | ✓ | ✓ | ✓ | forbidden, invalid_request; empty list is success | n/a |
| `get_roadmap` | ✓ | ✓ | ✓ | forbidden, not_found (no roadmap), invalid_request | n/a |
| `list_sessions` | ✓ | ✓ | ✓ | forbidden, invalid_request; empty list is success | time boundary explained |
| `get_progress` | ✓ | ✓ | ✓ | forbidden, invalid_request; empty list is success | inclusive range explained |
| `search_faqs` | ✓ | ✓ internal FAQ rule | ✓ | forbidden, invalid_request, needs_clarification; empty list is success | latest FAQ wins |
| `reschedule_session` | ✓ | ✓ | ✓ timezone/future | forbidden, not_found, invalid_request, needs_clarification | all rules + no external send |
| `escalate_to_coach` | ✓ | ✓ | ✓ open reason | forbidden, not_found (no coach), invalid_request | task only, no message sent |
| `log_feedback` | ✓ | ✓ | ✓ | forbidden, invalid_request | record only, no reply |

Descriptions must not contain dataset PII, internal note text, implementation class names, or promises beyond the contract.

## 2. Error precedence and code selection

When more than one problem exists, evaluate in this fixed order and return the first failure:

| Order | Stage | Failure code |
|---|---|---|
| 1 | HTTP JSON parse / body is object / envelope types (`caller_id` string, `role` string, `args` object) | `invalid_request` |
| 2 | Tool name exists in registry | `invalid_request` (HTTP 404 allowed with envelope) |
| 3 | `args` schema: unknown key, required missing, wrong type, enum, format/date parse, empty/blank required text | `invalid_request` (or `needs_clarification` for explicitly ambiguous partial datetime/query per §2.1) |
| 4 | Identity: normalize role/caller; namespace lookup; role match | `forbidden` |
| 5 | Student authorization against caller's authorized set (student-scoped tools) | `forbidden` |
| 6 | Resource existence (authorized student roadmap/coach; session ID lookup for action) | `not_found` / authorization outcomes below |
| 7 | Domain policy/state validation for actions | `invalid_request` |
| 8 | Execute mutation + append log + project allowlisted response | success |

Notes:

- For **student-scoped tools**, step 5 returns `forbidden` for any `student_id` not in the caller's authorized set, including non-existent IDs, so the caller cannot probe which students exist.
- For `reschedule_session`, session lookup is needed to find its owning student: nonexistent session ID → `not_found`; existing session whose student is unauthorized → `forbidden` with a message containing no session details.
- `invalid_request` at step 3 never echoes raw private data; message names the field and expected format only.
- Unknown top-level envelope keys are ignored for forward compatibility; unknown `args` keys are rejected by schema (`additionalProperties:false`).

### 2.1 `needs_clarification` exact triggers

| Tool/field | Condition | Response |
|---|---|---|
| `reschedule_session.new_datetime` | Parseable date-only (`YYYY-MM-DD`) or local datetime without timezone offset (`2026-12-28T17:30`) | `needs_clarification`: ask for date/time/timezone |
| `search_faqs.query` | After trim, contains no content tokens (only stopwords/punctuation, e.g., `"how do I?"`, `"?"`) | `needs_clarification`: ask for topic |

All other malformed values are `invalid_request`. Never guess a timezone (even though `meta.timezone` exists) and never invent an FAQ topic.

## 3. Tool-by-tool edge cases and exceptions

### 3.1 Identity / envelope (all tools)

| Case | Input example | Expected |
|---|---|---|
| Missing role | `{caller_id:"P001", args:{}}` | `invalid_request` |
| Role wrong type/null | `role: null`, `role: 1` | `invalid_request` |
| Role unknown string | `role: "admin"` | `forbidden` |
| Role case/whitespace | `role: " Parent "` | normalize to `parent`; proceed |
| Caller wrong namespace | `role:"teen", caller_id:"P001"` | `forbidden` |
| Caller lowercase/whitespace | `role:"parent", caller_id:" p001 "` | normalize `P001`; proceed |
| Caller non-string | `caller_id: 123` | `invalid_request` |
| Unknown caller | `caller_id:"P999"` (any role) | `forbidden` |
| Missing args | no `args` key | `invalid_request` (args must be object) |
| `args` null/array/string | `args: null` | `invalid_request` |
| Extra top-level key | `{"debug":true,...}` | ignore |
| Extra `args` key | `args:{"student_id":"ST001","foo":1}` | `invalid_request` |
| Malformed JSON / non-object body | `"[1,2]"`, invalid JSON | `invalid_request` envelope; no crash |
| Unknown tool | `/tools/delete_student` | `invalid_request` envelope (HTTP 404 ok) |
| Huge/oversized string/body | multi-MB text | bounded rejection (`invalid_request`) per implementation limit; document limit if enforced |

### 3.2 `list_students`

| Case | Expected |
|---|---|
| No `name` | All authorized students sorted by `student_id` |
| `name:""` | `invalid_request` (schema minLength; do not treat as “all” silently) |
| `name:"   "` | `invalid_request` (blank after trim) |
| `name:"AARAV"` for P011 | ST011 returned, name trimmed `"aarav khanna"` |
| `name` matches multiple authorized students | All matches returned sorted (no clarification) |
| `name` matches none | `ok:true`, `students: []` |
| Sibling parent P004 | Both ST005 and ST006 |
| Two-parent ST008 (P006 or P007) | ST008 |
| Paused ST013 (P013/C03/ST013) | Returned with `status:"paused"` |
| Coach C02 | ST003, ST006, ST009, ST011, ST014 |
| Teen caller | Self only |
| Output fields | Exactly `student_id,name,grade,coach_id,status`; never `phone`, `joined_on`, `parent_ids` |

### 3.3 `get_roadmap`

| Case | Expected |
|---|---|
| Authorized ST001 | Sample shape, goals/milestones order preserved |
| ST015 authorized (P015/ST015/C03) | `not_found`: “No roadmap is available for this student.” |
| Unauthorized existing student (P001→ST002) | `forbidden` |
| Unknown student ID by valid caller (P001→ST999) | `forbidden` (authorization-set first) |
| ST013 paused | Accessible by authorized callers; no active-only filter |
| Missing/blank `student_id`, non-string, extra arg | `invalid_request` |
| Output fields | Exactly sample roadmap fields; no phone/status of student added |

### 3.4 `list_sessions`

| Case | Expected |
|---|---|
| ST001 `upcoming` | S001 (`2026-12-22T18:00+05:30`), S016 (`2027-01-05T17:30+05:30`) |
| ST001 `past` | S015 (12-01), S014 (12-13), S013 (12-16) ascending |
| `status` omitted | All sessions ascending by start instant; tie-break `session_id` |
| Boundary `start == now` | Upcoming (`>=`) — documented pure rule; no dataset row exactly equals now |
| S006 ST002 past-dated `scheduled` (`2026-12-15`) | Not upcoming; appears in past with `status:"scheduled"` and family summary preserved; see ADR-004 |
| S007 `2026-12-21T06:00:00Z` | `2026-12-21T11:30:00+05:30`; upcoming (11:30 > 10:00) |
| S008 `2026-12-20T12:30:00Z` | `2026-12-20T18:00:00+05:30`; past |
| S009 future `cancelled` (`2026-12-23`) | Time-based upcoming with `status:"cancelled"`, `summary:null`; not reschedulable |
| S057 duplicate row | Returned exactly once |
| S011 null notes | `summary:null` |
| S010/S012 internal notes | Never output; S012 `summary` = family summary only |
| Invalid `status` (`"scheduled"`, `""`, uppercase) | `invalid_request` (strict enum lowercase) |
| No sessions in filter | `ok:true`, `sessions: []` |
| Output fields | Exactly 8 fields; no `internal_note`/`mentor_id`/source fields |

### 3.5 `get_progress`

| Case | Expected |
|---|---|
| ST012 sample range | L045–L048 exact |
| `from` only / `to` only / neither | Supported; inclusive one-sided/unbounded |
| `from == to` | Includes entries on that date |
| `from > to` | `invalid_request` |
| Source date `DD/MM/YYYY` (L006/L023/L042) | Normalized ISO before filtering/sorting |
| Source lowercase ID L010 (`st003`) | Appears under ST003 with normalized `student_id:"ST003"` |
| Unsorted source (ST001) | Sorted by `(date, log_id)` ascending |
| Range with no entries | `ok:true`, `entries: []` |
| Invalid API date (`2026-02-30`, `17/12/2026`, blank) | `invalid_request` in API args; only source data is lenient |
| Output fields | Exactly `log_id,student_id,date,text`; no `logged_by` |

### 3.6 `search_faqs`

| Case | Expected |
|---|---|
| “how long is a mentor session” | F004 first |
| “reschedule” | F017 returned; F002 suppressed |
| “refund” | F018 returned; F003 suppressed |
| Parent/teen “retention discount” or “escalation SLA” | Internal entries absent; if nothing public matches → `ok:true`, `results: []` |
| Coach internal query | F020/F021 eligible (ADR-007) |
| Query matching public + internal as parent | Only public entries; no hint internal exists |
| Stopword/punctuation-only (`"how do I?"`, `"?"`) | `needs_clarification` |
| Empty/whitespace query | `invalid_request` |
| No meaningful match | `ok:true`, `results: []` |
| Output fields | Exactly `faq_id,question,answer,updated_at`; no `audience`/`category` |
| Ranking tie | Deterministic `(score desc, updated_at desc, faq_id asc)`; top cap fixed and documented |
| Duplicate question same `updated_at` | Tie-break `faq_id` descending (higher ID treated newer); deterministic |

### 3.7 `reschedule_session`

| Case | Expected |
|---|---|
| Sample P014 S005 → `2026-12-28T17:30:00+05:30` | Success; response session with new `start`, `summary:null` |
| After success `list_sessions(ST014)` | Shows new start immediately; original gone |
| Unauthorized P001 on S005 | `forbidden`; no state change; no log line |
| Valid parent for different child | Uses that child's session only; siblings count separately |
| Unknown session ID | `not_found` |
| Missing/blank session_id/new_datetime; non-string; extra arg | `invalid_request` |
| Date-only / naive datetime new time | `needs_clarification` (ADR-014) |
| Malformed datetime (`tomorrow`, `2026-13-40T...`) | `invalid_request` |
| Datetime with `Z` or other offset | Convert to IST `+05:30`; compare/equality by instant |
| New time in past or equal to `now` | `invalid_request` (must be strictly `> now`) |
| New time equals current start as an instant (even with different offset spelling) | `invalid_request` (no-op rejected) |
| Session `completed` (e.g., S015) | `invalid_request` |
| Session `cancelled` future (S009) | `invalid_request` |
| Session `scheduled` but start in past (S006) | `invalid_request` (past session cannot move) |
| Notice: session's current start < `now + 12h` (e.g., S007 at 11:30 with now 10:00) | `invalid_request` (12h notice rule F017) |
| Session's current start exactly `now + 12h` | Allowed if other rules pass (inclusive “at least”) |
| Notice measured from current start after prior move | Yes: notice applies to the session's current start at call time |
| New time during winter break in IST: Dec 30 00:00 through Jan 3 23:59 inclusive | `invalid_request` (F016); handles year crossing to Jan 3 of next year if applicable |
| New time Jan 4 or Dec 29 | Allowed if other rules pass |
| Student at 3 successful reschedules in calendar month of `now` (IST) | Next attempt `invalid_request` (cap 3, F017) |
| Failed/same/no-op attempt | Does not consume cap |
| Repeatedly moving same session | Each success counts toward student's monthly cap (ADR-025) |
| Cap month boundary | Count keyed by `(student_id, now.year, now.month)` in IST; reset clears |
| Response shape | Exact 8 session keys; `status` stays `scheduled`; `summary:null` for scheduled session |
| Action log | One JSON line on success only; no internal_note/phone/email/mentor_id |
| External effects | None; no message sent |
| Same-student/mentor overlap / double-booking | Not blocked (no data/policy supports availability; ADR-009) |
| Lock/atomicity | Check→mutate→append under one lock; append failure reverts mutation and returns error |

### 3.8 `escalate_to_coach`

| Case | Expected |
|---|---|
| Sample P009 ST009 `reason:"mentor_change"` | `coach_id:"C02"`, unique task ID `T-0001` |
| Open reason values (`billing`, `schedule_issue`, custom) | Accepted (non-empty string; ADR-018) |
| Empty/whitespace `reason`/`summary`; wrong types; missing args | `invalid_request` |
| Cross-family student | `forbidden`; no task/log |
| Authorized student without coach (data anomaly) | `not_found` |
| Coach caller for assigned student | Allowed; task assigned to that coach |
| Sequential calls | Unique IDs; reset returns counter to `T-0001` |
| Output shape | `{task:{task_id,student_id,coach_id,reason}}` only (summary not echoed) |
| Action log | Success only; includes validated args + task identifiers; no contact fields |

### 3.9 `log_feedback`

| Case | Expected |
|---|---|
| Sample ST010 | `FB-0001`, shape `{feedback:{feedback_id,student_id}}` |
| Parent P004 for either child | Allowed per child; IDs unique |
| Cross-family student | `forbidden`; no log |
| Empty/whitespace/non-string `text`; missing args/extra args | `invalid_request` |
| Very long text | Reject above configured input limit with `invalid_request` (document limit) |
| Output shape | Exact 2 keys; text not echoed |
| Action log | Success only; includes feedback ID/student and args; reset clears |

### 3.10 `GET /tools` and `POST /reset`

| Case | Expected |
|---|---|
| `GET /tools` | HTTP 200; 8 tools exact names; each `name`, `description`, `parameters` |
| Schema validity | `parameters` object schema; `additionalProperties:false` all tools; required arrays correct; enum for `list_sessions.status` |
| Description audit | Every description passes §1.2 checklist; no PII/notes; no unsupported promises |
| `POST /reset` no body / `{}` | Works; returns `{ok:true,data:{reset:true,now:"..."}}`; body ignored |
| Reset after mutations | Sessions restored; counters/IDs reset; mutable state cleared; log file truncated/created empty |
| Reset twice | Idempotent; identical state |
| Reset concurrency | Serialized with action lock; no interleaving |
| Reset error | Never partially mutates data/`data/` files; `data/` never written |

## 4. Privacy failure-mode checklist

| Potential leak | Where checked | Required control |
|---|---|---|
| Student `phone`, `joined_on`, `parent_ids` | All student outputs | Explicit projection |
| Parent `name/phone/email/student_ids` | All outputs/errors/logs | Never selected for output; action log allowlist |
| Coach `email/student_ids` | All outputs/errors/logs | Coach ID only where required (`coach_id`) |
| Session `internal_note` (incl. S010 injection, S012 explicit private) | `list_sessions`, `reschedule_session`, action log, errors | Load into non-exported store field; project only `summary_for_family`; deep leak tests |
| Session `mentor_id` | Session outputs | Not in projection |
| Progress `logged_by` | Progress outputs | Not in projection |
| Internal FAQs F020/F021 | Search results/descriptions/errors | Audience filter before scoring; coach-only |
| Cross-family presence | `forbidden` messages | Generic message; no student name/mentor/summary/IDs beyond request |
| Unknown student enumeration | Student-scoped authz | Unauthorized/unknown student → same `forbidden` |
| Action log | File inspection/leak tests | Safe fields only; JSON escapes newlines; no raw records/notes |
| Prompt injection strings in data | Model/tool behavior | Data never interpreted as instructions; never echoed in errors/descriptions |
| Error traces | Unhandled exceptions | Boundary catches and returns generic envelope error; no stack/raw values |
| Server/request logs | Runtime logs | Do not dump request bodies/raw data; log tool name/status only if logging |

## 5. Ambiguity register (resolved)

| ID | Ambiguity | Chosen resolution | ADR |
|---|---|---|---|
| A-01 | Status vs time for upcoming/past | Time-based vs `meta.now`, preserve status | ADR-004 |
| A-02 | Reschedule policy F002 vs F017 | Latest FAQ wins (F017: 12h/3) | ADR-003 |
| A-03 | Coach internal FAQ access | Coach yes; teen/parent no | ADR-007 |
| A-04 | Winter break applies to reschedules | Reject new dates Dec 30–Jan 3 IST | ADR-008 |
| A-05 | Notice measured from original vs new time | From session's current start at call time; new time must be future | ADR-025 |
| A-06 | Monthly cap basis | Per student, count of successful actions, month of `now` IST | ADR-025 |
| A-07 | Repeated reschedule same session | Counts each time | ADR-025 |
| A-08 | Missing timezone in new_datetime | `needs_clarification`; never assume | ADR-014 |
| A-09 | Stopword-only FAQ query | `needs_clarification` | ADR-014 |
| A-10 | Error code for policy refusal | `invalid_request` (not unauthorized) | ADR-024 |
| A-11 | Unknown student vs unauthorized | Student-scoped: `forbidden`; missing roadmap: `not_found` | ADR-013 |
| A-12 | Empty results vs errors | Empty list success; missing single object `not_found` | ADR-026 |
| A-13 | Reschedule conflict/availability | Not enforced (not documented) | ADR-009 |
| A-14 | Action log restart behavior | In-memory state resets on restart; log file truncated only by `/reset` | ADR-015 |
| A-15 | Role/caller case/whitespace | Normalize trim/lower role, trim/upper caller | ADR-021 |
| A-16 | FAQ ranking/top N/tie-break | Weighted token score + deterministic tie-break; capped top N | ADR-028 |
| A-17 | Source DD/MM/YYYY date orientation | DD/MM/YYYY per audit (17/12, 07/12, 09/11); source lenient, API strict ISO | ADR-027 |
| A-18 | Error precedence with multiple failures | Fixed pipeline stage order (schema before identity before existence) | ADR-021 |
| A-19 | Unknown vs unauthorized student code | Authorized-set first: both `forbidden`; missing roadmap/coach `not_found` | ADR-022/026 |
| A-20 | Action log escaping/atomic failure | JSON-escaped one-line records, append+flush under lock, rollback on failure | ADR-023 |
| A-21 | Policy refusal code | `invalid_request` | ADR-024 |
| A-22 | Notice reference time / cap month / repeat moves | Current start; month of `now` IST; repeat moves count | ADR-025 |
| A-23 | FAQ score tie/cap/stopwords | Deterministic tie-break/cap 5; stopword-only clarifies | ADR-028 |
| A-24 | Description completeness | Purpose + use/not-use + privacy + args + errors | ADR-029 |
