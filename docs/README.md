# Alcovia Tool Layer — Documentation Index

This directory is the implementation blueprint, architecture, operating procedure, and drift-control record for the Alcovia SDE Intern take-home assignment.

It is written to be usable **before implementation, during implementation, during review, and after submission**. Every requirement has an ID so code, tests, and docs can be traced to the same source of truth.

## Source of truth

Read in this order; higher wins on conflict:

1. `../ASSIGNMENT.md` — the brief and non-negotiables.
2. `../data/*.json` — the actual dataset, including its messiness.
3. `../data/sample_calls.json` — expected request/response shapes.
4. `02-blueprint.md` and `05-tool-contracts.md` — derived product/tool contract.
5. `03-architecture.md`, `04-data-and-access.md`, `06-procedures.md` — implementation guidance.
6. `07-test-plan.md`, `08-decisions.md`, `09-drift-control.md` — verification and change control.

If a lower document conflicts with a higher one, the lower document is wrong. Record the correction as an ADR in `08-decisions.md` before changing the contract.

## Documents

| File | Purpose | Primary reader |
|---|---|---|
| `01-assignment-audit.md` | Audit of the brief, dataset, sample calls, ambiguities, and risks | Reviewer, implementer |
| `02-blueprint.md` | Product/tool blueprint, requirement IDs, API contract, invariants | Implementer, tester |
| `03-architecture.md` | System architecture, components, state, request lifecycle, code layout | Implementer |
| `04-data-and-access.md` | Data dictionary, normalization rules, authorization matrix, privacy model | Implementer, reviewer |
| `05-tool-contracts.md` | Exact per-tool schemas, behavior, errors, edge cases, model-facing descriptions | Implementer |
| `06-procedures.md` | Run, change, reset, incident, testing, and submission procedures | Everyone |
| `07-test-plan.md` | Test strategy, traceability matrix, detailed test cases | Tester, reviewer |
| `08-decisions.md` | ADR-style decision and assumption log | Everyone |
| `09-drift-control.md` | Invariants, change-impact matrix, review checklist, drift tripwires | Maintainer, reviewer |
| `10-submission-readme-template.md` | One-page submission README skeleton | Submitter |
| `11-edge-case-exception-matrix.md` | Description audit, error precedence, exhaustive tool edge cases, privacy failure modes, resolved ambiguities | Implementer, tester, reviewer |

## Baseline inspected

- Repository commit: `ac53552` (`Move deadline to Saturday noon`)
- Assignment: `ASSIGNMENT.md`
- Data snapshot: `data/` — 9 JSON files, 15 students, 15 parents, 3 coaches, 14 roadmaps, 68 unique sessions (69 rows), 57 progress logs, 24 FAQs
- Fixed clock: `meta.json` → `2026-12-21T10:00:00+05:30` (`Asia/Kolkata`)

## How to keep these docs from drifting

1. Change a rule in one place first: requirement ID in `02-blueprint.md`, edge-case behavior in `11-edge-case-exception-matrix.md`, then propagate to tool contract, code, and tests.
2. Update `08-decisions.md` for every ambiguity resolution or contract change.
3. Run the checklist in `09-drift-control.md` before every commit that touches behavior.
4. Never edit `data/` to make tests pass. Fix normalization or policy logic instead.
5. Do not let documentation describe behavior that no test asserts; add or update a test ID in `07-test-plan.md`.
6. Run the `GET /tools` description audit checklist in `11-edge-case-exception-matrix.md` §1.2 whenever a description changes.

## Status legend

- **Decision** — implemented rule or contract.
- **Assumption** — reasonable reading of ambiguity; must appear in submission README.
- **Open** — requires confirmation before/at submission; listed in `08-decisions.md`.
