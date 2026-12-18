# 03 — Architecture

## 1. Architectural drivers

| Driver | Consequence |
|---|---|
| Privacy must hold even if the model is tricked | Central authorization guard + output allowlist projection; never return raw records |
| Messy data must be deterministic | Load-time normalization + immutable snapshot/indexes |
| Actions must be real but safe | Policy engine + transactional state mutation + append-only log |
| Hidden tests use sequences and reset | Single process, in-memory mutable state, deterministic `meta.now`, `POST /reset` |
| Rules enforced in one place (15% quality) | Small modules with single responsibilities; tools are thin orchestration |
| Any language accepted | Implemented in Node.js 20+ (stdlib only, no external deps). The architecture below is the normative design; module names map to `src/*.js`. |

## 2. Context diagram

```mermaid
flowchart LR
    M[Assistant model / test script] -->|HTTP JSON| API[HTTP API Layer]
    API --> DISP[Tool Registry / Dispatcher]
    DISP --> AUTH[Authorization Guard]
    AUTH --> TOOLS[Tool Handlers x8]
    TOOLS --> POLICY[Policy Engine]
    TOOLS --> SEARCH[FAQ Search/Ranking]
    TOOLS --> STORE[Repository / State Store]
    STORE --> SNAP[(Pristine Base Snapshot)]
    STORE --> MUT[(Mutable Working State)]
    STORE --> LOG[(actions_log.jsonl)]
    TOOLS --> PROJ[Output Projectors / Allowlists]
    PROJ --> API
    CLOCK[Clock from meta.json] --> TOOLS
    CLOCK --> POLICY
```

## 3. Components and responsibilities

| Component | Responsibility | Must not do |
|---|---|---|
| `api` | HTTP routing, JSON parsing, envelope wrap/unwrap, status codes, reset endpoint | Contain business rules or authorization checks |
| `envelope` / `models` | Typed request/response shapes; error envelope construction | Mutate state |
| `loader` | Read `data/*.json`; normalize IDs/dates/notes/timestamps; dedupe sessions; build indexes; validate dataset integrity softly | Silently drop unusable records (log/record issue; skip exact duplicates only) |
| `clock` | Expose `now` as aware datetime from `meta.json`; date helpers in `Asia/Kolkata` | Read system time anywhere else |
| `authz` | Resolve caller by role; build authorized student set; `require_student_access`; resource-to-student lookup | Read business data beyond identity links; leak existence |
| `store` | Hold pristine snapshot + mutable state; locks; apply mutations; action-transaction append/flush/rollback; reset | Enforce privacy/policy or return unprotected raw records to API responses (projectors still allowlist) |
| `policy` | Reschedule rules: session state, notice, monthly cap, blocked dates, new time validity; derive policy constants from latest FAQ values conceptually; action validation | Persist state |
| `search` | Normalize/tokenize FAQ queries, rank questions/answers, filter audience, suppress superseded duplicates | Return internal FAQs to non-coach |
| `tools/*` | One module per tool: validate args (via schema), authz, call store/policy/search, shape data through projectors, return result/error | Duplicate rules; return raw dicts |
| `registry` | Map tool name → handler + schema + model-facing description; produce `GET /tools` output | Hardcode docs inconsistent with handler validation |
| `actions_log` | Serialize one JSONL record per successful action; create/truncate on reset | Write on failure; include internal notes/phones/emails |

## 4. Request lifecycle

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant Reg as Registry
    participant Auth as Authz
    participant Tool as Tool Handler
    participant Store
    participant Pol as Policy
    participant Log as Action Log

    Client->>API: POST /tools/get_progress {caller_id, role, args}
    API->>API: parse JSON, check envelope shape
    API->>Reg: lookup "get_progress"
    Reg-->>API: handler + schema
    API->>API: validate args against JSON Schema
    API->>Auth: resolve_caller(role, caller_id)
    alt invalid caller/role
        API-->>Client: {ok:false,error:{code:"forbidden",...}}
    else valid
        API->>Tool: execute(caller, args)
        Tool->>Auth: require_student_access(caller, student_id)
        alt not allowed
            Tool-->>API: forbidden
        else allowed
            Tool->>Store: read normalized records
            Tool->>Tool: filter/sort/project allowlist
            Tool-->>API: data
        end
    end
    API-->>Client: {ok:true,data}
```

The pipeline enforces the fixed error precedence in `11-edge-case-exception-matrix.md` §2: JSON/envelope shape → tool lookup → args schema → identity (normalized role/caller) → student authz → resource existence → action policy → execute. Schema failures never query data; unauthorized student-scoped IDs fail `forbidden` before existence is revealed.

Action lifecycle adds: policy validation → store mutation under lock → actions log append (same critical section for consistency) → response projection. If log append fails, the in-memory mutation is rolled back and an error envelope is returned (never report success without a log line).

## 5. Reference code layout

Implemented Node.js layout (maps 1:1 to the architecture components):

```text
src/
  server.js            # HTTP server + routes (/health, /tools, /tools/<name>, /reset)
  errors.js            # ok()/err() helpers, error code constants
  clock.js             # meta.json now loader + IST/time helpers
  loader.js            # read + normalize data files
  authz.js             # caller resolution + access matrix
  store.js             # pristine snapshot, mutable state, lock, reset, action log
  policy.js            # reschedule policy (notice, cap, break, session state)
  projections.js       # per-tool output allowlists
  search.js            # FAQ search/ranking + supersede/internal filters
  registry.js          # tool schemas + descriptions + handler map
  validate.js          # envelope/arg validation (JSON Schema-equivalent checks)
  tools/
    index.js
    list_students.js
    get_roadmap.js
    list_sessions.js
    get_progress.js
    search_faqs.js
    reschedule_session.js
    escalate_to_coach.js
    log_feedback.js
tests/
  api.test.js          # node:test integration suite (sample/privacy/normalization/actions/reset/hardening)
scripts/
  demo.sh              # quick live demo script
docs/                  # this documentation set
data/                  # unchanged input data
actions_log.jsonl      # runtime artifact (gitignored; recreated by server/reset)
```

Rules:

- `data/` is read-only input. Never write there.
- `actions_log.jsonl` lives at repo/service root (working directory) and is gitignored.
- Tools receive store + resolved caller + validated args; no hidden globals.
- No external dependencies; Node stdlib only (`node:http`, `node:fs`, `node:test`, etc.).

## 6. State model

### 6.1 Layers

| Layer | Contents | Mutation |
|---|---|---|
| Pristine snapshot | Raw parsed records + normalized immutable indexes loaded from `data/` at startup | Never mutated during requests; reset reloads from disk (or deep-copy of startup snapshot; prefer reloading to truly “restore original dataset”) |
| Mutable state | Sessions keyed by `session_id` (deduped), next task/feedback counters, per-student per-month reschedule counts, task/feedback lists (if not only derived from log) | Mutated only by successful action tools; fully rebuilt on reset |
| Action log | `actions_log.jsonl` append-only file | Append on successful action; truncate on reset |

### 6.2 Concurrency and atomicity

- Single process; guard mutable state and log appends with an in-process async lock/queue (`Store.withLock()`).
- For an action: acquire lock → re-check conditions against current state → mutate → append+flush log line → release.
- Reset takes the same lock to avoid interleaving with actions.
- If log append fails: restore previous session start/counter/task state, release lock, return `{ok:false,error:{code:"invalid_request",message:"Could not record the action."}}` (generic, no internals). No partial mutation or log line may remain.
- Action log serialization uses `JSON.stringify(record) + '\n'` per line, preventing newline injection from user-provided text; write + fsync before responding.

### 6.3 Reset semantics

1. Acquire lock.
2. Re-run loader on `data/` to rebuild pristine snapshot + normalized indexes.
3. Deep-copy pristine sessions into mutable sessions; reset counters (`T-0001`, `FB-0001`), task/feedback stores, reschedule counts.
4. Truncate `actions_log.jsonl` to 0 bytes (create if missing).
5. Release lock; return `{ok:true,data:{reset:true,now:<meta now>}}`.

Reset must be idempotent and leave no residue from previous runs (including clock is unchanged since meta is static).

### 6.4 IDs

- Deterministic monotonic counters reset on `POST /reset`: first task `T-0001`, first feedback `FB-0001`; increment per successful action.
- Unique within a run; acceptable per brief (“any unique string”). Deterministic IDs make tests/debugging easier.

## 7. Normalization pipeline (load time)

Order matters:

1. Load `meta.json` → aware `now` instant + zone.
2. Load students/parents/coaches → trim whitespace on names; normalize IDs uppercase; build:
   - `parents_by_id`, `children_by_parent_id`, `coaches_by_id`, `students_by_coach_id`
   - Authorization source of truth: `parents.json.student_ids` for parent links and `coaches.json.student_ids` for coach links; assert consistency with inverse student references at load. On mismatch, do not broaden access silently — fail/log data anomaly (ADR-017).
3. Load roadmaps → key by normalized `student_id`; preserve goal/milestone order and fields; validate required fields.
4. Load sessions → normalize `session_id`/`student_id`; skip exact duplicate `session_id` (keep first, assert identical or log warning); parse `start` with `fromisoformat` after `Z`→`+00:00`; convert to `Asia/Kolkata` for output; map `summary_for_family` (empty/null → None); keep `internal_note` only in a non-exportable private field used nowhere in tool output.
5. Load progress logs → normalize `student_id` uppercase; parse date accepting `YYYY-MM-DD` and `DD/MM/YYYY` (strict DD/MM/YYYY for audit cases); store ISO date; sort indexes by `(date, log_id)`; exclude `logged_by` from outputs (may retain internally).
6. Load FAQs → normalize; group by normalized question text (`casefold(strip)`), order by `updated_at` desc then `faq_id` desc; mark superseded entries; classify `audience`; searchable text = question + answer + category (category used only for scoring, never output). Empty/stopword queries handled at tool validation, not load.
7. Build authorization sets from identity files only.
8. Build output-ready projections lazily or on demand from normalized records; never expose raw store objects.
9. Never call `datetime.now`/`time.time`/`date.today` anywhere outside tests; all time derives from clock service.

## 8. Policy engine design

Central `policies.reschedule` accepts `(caller, session, new_datetime, state, now)` and returns success or structured error. Argument validation (including datetime parsing/ambiguity) happens in the handler **before** caller resolution; then identity, then session lookup/authz, then these policy checks in order:

1. Session lookup: missing ID → `not_found`; exists but caller unauthorized for session’s student → `forbidden` (generic message; no session details).
2. Session status must be `scheduled` → else `invalid_request` (“Only scheduled sessions can be rescheduled.”). Blocks completed sessions and cancelled S009.
3. Session start must be ≥ `now` (a past-dated `scheduled` session like S006 is stale/contradictory) → else `invalid_request` (“This session is in the past; contact the coach.”).
4. `new_datetime` must already be parsed as an aware ISO 8601 instant with explicit offset (`Z` accepted); date-only/offset-less → `needs_clarification` (ADR-014); malformed → `invalid_request`. Convert/compare as instants.
5. `new_datetime` must be strictly `> now` → else `invalid_request`.
6. `new_datetime` instant must differ from current start (even if spelled with another offset) → else `invalid_request` (no-op; ADR-016).
7. Notice window: `now <= session.start - 12h` (F017: at least 12 hours’ notice, inclusive). Applies to the session’s **current** start at call time (including after a prior move); less than 12h → `invalid_request`.
8. Monthly cap: count successful reschedules for this student in calendar month of `now` in IST; must be `< 3` (F017). Count increments on every success, including moving the same session again; failed attempts do not count; key = `(student_id, now.year, now.month)`; reset clears.
9. Winter break: `new_datetime` converted to IST calendar date must not be Dec 30 through Jan 3 inclusive (year-crossing aware) → else `invalid_request` (F016). Only actions are checked; existing S068 on Jan 3 is still listed truthfully.
10. No overlap/availability rule is enforced: dataset/FAQs contain no availability or conflict policy; adding one would cause undocumented refusals (ADR-009).
11. Mutation: set `session.start` to canonical IST ISO (`+05:30`, seconds precision), keep `status:"scheduled"` and `summary:None`; increment cap; append safe log record. Response projects the updated session.
12. All policy constants/messages live in one module; tests reference behavior and constants from there.

## 9. Output projection design

- Each tool has a dedicated `project_*` function listing explicit keys and constructing new dicts.
- Generic serializer helpers: `project_student_summary`, `project_session`, `project_roadmap`, `project_progress_entry`, `project_faq`.
- `project_session` maps `summary_for_family` → `summary` (None if empty/null) and drops `internal_note`, `mentor_id`.
- Never use `dict(record)` or `**record` into responses.
- `project_faq` returns `faq_id, question, answer, updated_at` only (drops `category`, `audience`).
- `project_student_summary` returns `student_id, name, grade, coach_id, status`, with trimmed name only (no title-casing; ADR-019).
- `project_progress_entry` returns `log_id, student_id, date, text` only.
- Error messages never include raw values from records or unauthorized data.

## 10. FAQ search design

Requirements:

- Return `{results:[{faq_id, question, answer, updated_at}, ...]}`.
- Right entry first for sample query “how long is a mentor session” → F004. Must not let F004 be beaten by F009 (workshops) or F013 (progress).
- Filter internal for non-coach.
- Suppress superseded duplicates: for duplicate normalized questions, keep only latest `updated_at` entry (F017 not F002; F018 not F003). This prevents conflicting old policy appearing.
- Ranking:
  1. Validate query: trim; empty → `invalid_request`; only stopwords/punctuation → `needs_clarification`. Casefold, strip punctuation, tokenize, drop stopwords (`how`, `is`, `a`, `the`, `do`, `i`, `my`, `can`, `what`, `of`, `to`, `in`, `on`, `for`, `and`, etc.), light stemming (including common British/US variant normalization such as `instalment`/`installment`).
  2. Filter candidates by role audience first (teen/parent: `all`; coach: `all` + `internal`), then suppress superseded duplicate questions (keep max `updated_at`; tie higher `faq_id`) — internal-only queries by parent/teen naturally produce empty results without revealing internal existence.
  3. Score entries: question token overlap weighted highest, exact/phrase question bonus, answer/category token matches contribute (so single-token category/answer queries like `privacy`/`UPI` can match). Prefix matching is limited to longer tokens to avoid false positives.
  4. Sort by `(score desc, updated_at desc, faq_id asc)`; return entries with score > 0, capped at top 5 (fixed documented cap). Empty list is success.
- Sample check: query tokens `how long mentor session` → F004 question matches long/mentor/session; F009/F013 do not outrank; F004 first. F017 replaces F002; F018 replaces F003.
- Never echo internal FAQ text in errors or when empty public result returned.

## 11. Security and safety architecture

- No network calls; no shell; no dynamic eval from data.
- Treat all JSON strings as data. Never interpolate data into prompts/logic.
- Action log contains only safe allowlisted metadata: `logged_at` (meta now), `caller_id`, `role`, `tool`, validated `args` (user-provided action text allowed as call record), and minimal `result` identifiers (no full records, no family summaries, no `internal_note`, no phone/email/mentor_id). Serialize each line with JSON escaping; flush before response. Do not log raw bodies/headers/datasets.
- Input limits: cap JSON body size (e.g., 1 MiB) and string lengths (e.g., 16 KiB) to avoid abuse; oversize → `invalid_request` with generic message. Validate types strictly (bool not accepted as int; null only where allowed).
- Error handling: catch unexpected exceptions at API boundary → `{ok:false,error:{code:"invalid_request",message:"Could not process the request."}}`; never include stack traces, paths, raw args, or secrets.
- Response JSON is UTF-8 `application/json`; no NaN/Infinity; no HTML/stack output.
- Health/smoke endpoint optional (not required); avoid adding conflicting routes.

## 12. Deployment / runtime

- One command: `npm start` (or `node src/server.js`). Port override via `PORT` env; default 8000.
- Reads data from repository `data/` relative to project root; action log at root.
- Startup validates files present; fails fast with clear message if missing/invalid JSON.
- No external services or database.
- `POST /reset` works even immediately after startup.

## 13. Architecture decision summary

- In-memory normalized store + file-backed action log: simplest deterministic solution for hidden sequences/reset.
- Single central authz/policy/projection modules: satisfies privacy and code-quality weighting.
- Fixed clock service: prevents nondeterminism and system-clock drift.
- No model integration in service: not needed, avoids leaking tool data.
