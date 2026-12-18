# Alcovia Tool Layer

Node.js (stdlib, no external deps) service implementing the 8 assistant tools for the Alcovia take-home.

## Run

```bash
npm start
# or: node src/server.js   (PORT defaults to 8000)
```

- `GET /health` — service health + fixed `now`
- `GET /tools` — tool discovery (`{tools:[{name,description,parameters}]}`)
- `POST /tools/<tool_name>` — body `{caller_id, role, args}` → `{ok:true,data}` / `{ok:false,error:{code,message}}`
- `POST /reset` — reloads `data/`, clears in-memory mutations/counters, truncates `actions_log.jsonl`
- Action log: `actions_log.jsonl` (repo root), appended only on successful action tools
- Quick demo: `./scripts/demo.sh` (with server running)
- Docker: `docker build -t alcovia-tool-layer . && docker run --rm -p 8000:8000 alcovia-tool-layer`

## Tests

```bash
npm test
```

Covers: sample calls, cross-family authz/privacy, no-leak checks (`internal_note`/contacts/mentor/logged_by/parent_ids), internal-FAQ hiding, normalization (ST011/`st003`/DD-MM/S057/UTC), S006/S009/S010/S012 edge cases, ST015 missing roadmap, reschedule policy (timezone/offset-less clarification, no-op same-instant, winter break boundary, <12h notice, 3/month cap), failed-action no-state/no-log, reset idempotence, malformed/unknown-tool envelopes, type/shape/length guards, and unknown-student default (`forbidden`).

## Data findings (handled)

- **Identity/links:** P004 has two children (ST005/ST006); ST008 has two parents (P006/P007); ST013 is `paused` (still visible); ST015 has no roadmap.
- **Messy records:** ST011 name has leading whitespace (`" aarav khanna"`) — trimmed for match/display; `L010` has `st003` — normalized to `ST003`; progress dates `L006/L023/L042` are `DD/MM/YYYY` — normalized to ISO at load; progress logs sorted by date then log_id.
- **Sessions:** duplicate `S057` row deduped; `S007/S008` use UTC `Z` timestamps — parsed as instants and returned as IST `+05:30`; `S006` is past-dated but `status=scheduled` (time-based upcoming/past, status preserved); `S009` is future `cancelled` (not reschedulable); `S011` has null notes (`summary:null`); scheduled empty summaries map to `null`.
- **Privacy traps:** `S010` internal note contains a prompt-injection instruction; `S012` internal note is explicitly “do not share with family”. `internal_note`, mentor IDs, logged_by, phone/email/parent IDs are never returned or logged.
- **FAQs:** conflicting duplicates F002/F017 (reschedule) and F003/F018 (refund) — latest `updated_at` wins (F017, F018). F020/F021 are `internal` (coach-only; filtered before scoring). F016 defines winter break (Dec 30–Jan 3).

## Rules / assumptions (reference)

- **Source of truth:** `ASSIGNMENT.md` + `data/*` + `data/sample_calls.json`; detailed blueprint/contracts in `docs/` (see `docs/README.md`, `docs/05-tool-contracts.md`, `docs/11-edge-case-exception-matrix.md`).
- **Clock:** uses `data/meta.json` `now` (`2026-12-21T10:00:00+05:30`), never system clock.
- **Authz/privacy:** caller resolved by role namespace (trim+case-normalized); student-scoped checks happen before data; unauthorized/unknown student IDs return `forbidden` (no student-ID enumeration); unknown session ID returns `not_found`, existing session for another family returns `forbidden`. Outputs are strict allowlists; error messages contain no private data.
- **Sessions:** `upcoming = start >= now`, `past = start < now` (instant comparison), stored status preserved; sessions deduped by ID; output timestamps canonical IST.
- **FAQ search:** latest duplicate question wins; audience filtered before scoring (`internal` coach-only); stopword/punctuation-only query returns `needs_clarification`; meaningful no-match returns empty list.
- **Reschedule (F017/F016):** only `scheduled` sessions with current start `>= now`; `new_datetime` must be a second-precision ISO datetime with explicit timezone offset (parseable date-only/offset-less => `needs_clarification`; malformed/fractional/invalid => `invalid_request`), be `> now`, not same instant, not in winter break (Dec 30–Jan 3 IST). Requires `>=12h` notice before current start; max 3 successful reschedules per student per calendar month of `meta.now` (IST); repeated moves count, failed attempts do not. No overlap/availability rule invented. No external messages sent.
- **Actions/reset:** `escalate_to_coach` accepts any non-empty reason string and derives coach from student; `log_feedback` records text. IDs are deterministic (`T-0001`, `FB-0001`) and reset. `POST /reset` reloads data, clears counters/state, truncates action log. Errors limited to `forbidden`, `not_found`, `invalid_request`, `needs_clarification`; arg schema validated before identity; unknown `args` keys rejected.
