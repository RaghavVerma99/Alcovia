export const TOOL_DEFINITIONS = [
  {
    name: 'list_students',
    description: "List the students the authenticated caller is allowed to act for. Use when the caller asks which student/child they can act for, which students a coach manages, or before other calls when the correct student_id is unknown. Returns only students linked to the caller (teen: self; parent: own children; coach: assigned students). Optional name filters case-insensitively by substring after trimming whitespace; omit name to list all authorized students. Do not use to look up unrelated families or contact details; phone, email, and parent IDs are never returned. Errors: unknown/mismatched caller or role -> forbidden; name blank-only, wrong type, or unknown extra arg -> invalid_request. If no authorized student matches name, returns ok:true with an empty students list (not an error). Paused students remain visible with their status. Results are sorted by student_id.",
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          minLength: 1,
          description: "Optional case-insensitive substring of the student's name; whitespace is trimmed before matching."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: 'get_roadmap',
    description: "Retrieve a student's roadmap: goals and milestones with statuses and due dates. Use for questions like what is left on my roadmap, which milestones are pending, or to explain a student's goals. Requires student_id; the caller must be authorized for that student. Do not use for progress notes (use get_progress) or sessions (use list_sessions). Errors: unauthorized or unknown student for the caller -> forbidden; authorized student with no roadmap on file -> not_found (never invent goals); missing/blank/wrong-type student_id or unknown extra arg -> invalid_request. Milestone status values are done, in_progress, not_started; paused students are still readable.",
    parameters: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          description: 'Student ID, e.g. ST001.'
        }
      },
      required: ['student_id'],
      additionalProperties: false
    }
  },
  {
    name: 'list_sessions',
    description: "List a student's sessions ordered earliest first, optionally filtered to upcoming or past relative to the program's current date/time. Use for when is my next session, what sessions happened, show past sessions, or before rescheduling. Requires student_id; caller must be authorized. Filtering is by session start instant compared with current time (upcoming = start at or after now, past = start before now); each result keeps its true stored status (scheduled, completed, or cancelled), so a past-dated scheduled record appears in past and a future cancelled record appears in upcoming. Deduped by session_id. Only the family-safe summary is returned (null if none); internal notes are never returned. Do not use to change a session (use reschedule_session). Errors: unauthorized/unknown student for caller -> forbidden; invalid/missing/blank student_id, invalid status (only lowercase upcoming/past when provided), or unknown extra arg -> invalid_request. No matching sessions returns ok:true with an empty sessions list.",
    parameters: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          description: 'Student ID, e.g. ST001.'
        },
        status: {
          type: 'string',
          enum: ['upcoming', 'past'],
          description: "Optional time filter relative to current time: 'upcoming' means start >= now, 'past' means start < now. Omit to return all sessions."
        }
      },
      required: ['student_id'],
      additionalProperties: false
    }
  },
  {
    name: 'get_progress',
    description: "Return a student's dated progress log entries, earliest first, optionally limited to an inclusive date range. Use for how is my child progressing, what was noted last month, or show progress from one date to another. API dates must be strict ISO YYYY-MM-DD; from and to are optional and inclusive. Requires student_id; caller must be authorized. Returns only entries for that student (source dates are normalized to ISO); no entries in range returns ok:true with an empty entries list. Do not use for roadmap milestones (use get_roadmap) or session summaries (use list_sessions). Errors: unauthorized/unknown student -> forbidden; missing/blank/wrong-type student_id, non-ISO or invalid calendar date (e.g. 17/12/2026, 2026-02-30), range with from after to, or unknown extra arg -> invalid_request. Never returns who logged the entry. Results are sorted by date then log_id.",
    parameters: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          description: 'Student ID, e.g. ST012.'
        },
        from: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description: 'Optional inclusive start date in YYYY-MM-DD format.'
        },
        to: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description: 'Optional inclusive end date in YYYY-MM-DD format.'
        }
      },
      required: ['student_id'],
      additionalProperties: false
    }
  },
  {
    name: 'search_faqs',
    description: "Search program FAQs and return relevant entries, best match first. Use for general questions about Alcovia policies, sessions, payments, refunds, workshops, privacy, or the app — not for student-specific data. query should be the user's question or key terms. Teen and parent callers only receive public FAQs; coach callers may also receive internal staff FAQs (internal entries never appear for non-coaches and absence gives no hint). When the same question has multiple versions, only the most recently updated answer is returned. Do not use to decide a student's personal schedule or progress. Errors: invalid/mismatched caller or role -> forbidden; missing/blank/non-string query or unknown extra arg -> invalid_request; query containing only stopwords/punctuation (e.g. \"how do I?\") -> needs_clarification asking for a topic. A meaningful query with no match returns ok:true with an empty results list. Results are capped and deterministically ranked.",
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          description: 'Natural-language question or keywords to match against FAQ question, answer, and category.'
        }
      },
      required: ['query'],
      additionalProperties: false
    }
  },
  {
    name: 'reschedule_session',
    description: "Move a scheduled future session to a new date and time. Use only when the caller explicitly asks to reschedule/move a specific session to a specific new time and is authorized for that student (teen self, parent child, or assigned coach). Requires session_id and new_datetime in ISO 8601 with explicit timezone offset (e.g. 2026-12-28T17:30:00+05:30 or Z). Rules: only sessions with status scheduled whose current start is at/after now can move; at least 12 hours' notice before the session's current start is required; each student can have at most 3 successful reschedules per calendar month (month of current time in IST, repeat moves of the same session count); new time must be in the future, have an explicit offset, differ from current start, and not fall during winter break (30 Dec–3 Jan inclusive in IST). No external message is sent. Do not use for completed, cancelled, or past sessions; suggest escalate_to_coach if human follow-up is needed. Errors: invalid/unknown caller or session owned by another family -> forbidden; unknown session ID -> not_found; date-only or offset-less new_datetime -> needs_clarification asking for date, time, and timezone; malformed datetime, missing/blank args, policy refusals (status/past/same time/notice/cap/winter break), or unknown extra arg -> invalid_request. Returns the updated session.",
    parameters: {
      type: 'object',
      properties: {
        session_id: {
          type: 'string',
          minLength: 1,
          description: 'Session ID, e.g. S005.'
        },
        new_datetime: {
          type: 'string',
          minLength: 1,
          description: 'New start as ISO 8601 datetime with explicit timezone offset, e.g. 2026-12-28T17:30:00+05:30. Must be in the future.'
        }
      },
      required: ['session_id', 'new_datetime'],
      additionalProperties: false
    }
  },
  {
    name: 'escalate_to_coach',
    description: "Create a task for the student's assigned coach so a human follows up. Use when the caller asks to escalate an issue, request a mentor change, report a concern, or when a problem needs coach action and cannot be solved by other tools (billing, schedule issue, wellbeing, etc.). Requires student_id, a short reason (suggested: mentor_change, billing, schedule_issue, wellbeing, other; any non-empty string accepted), and a clear non-empty summary of what the coach should know. This does not send an external message; it only records a task and logs the action. Do not include unnecessary sensitive details. Returns the created task with the derived coach_id. Errors: invalid/unknown caller or student not authorized for caller -> forbidden; authorized student has no assigned coach -> not_found; missing/blank/non-string fields or unknown extra arg -> invalid_request.",
    parameters: {
      type: 'object',
      properties: {
        student_id: { type: 'string', minLength: 1, description: 'Student ID, e.g. ST009.' },
        reason: { type: 'string', minLength: 1, description: 'Short reason category, e.g. mentor_change, billing, schedule_issue, wellbeing, other.' },
        summary: { type: 'string', minLength: 1, description: 'Plain-language summary for the coach.' }
      },
      required: ['student_id', 'reason', 'summary'],
      additionalProperties: false
    }
  },
  {
    name: 'log_feedback',
    description: "Record feedback or a complaint about the program for a student. Use when a teen/parent/coach gives feedback (e.g. workshop too fast, mentor was late, suggestion/complaint) that should be saved for follow-up. Requires student_id and non-empty text. This only records feedback and logs the action; it does not reply to anyone or create a coach task (use escalate_to_coach for urgent follow-up). Returns a unique feedback ID. Errors: invalid/unknown caller or student not authorized for caller -> forbidden; missing/blank/non-string fields or unknown extra arg -> invalid_request. Do not put phone numbers, emails, or unrelated sensitive data in feedback.",
    parameters: {
      type: 'object',
      properties: {
        student_id: { type: 'string', minLength: 1, description: 'Student ID, e.g. ST010.' },
        text: { type: 'string', minLength: 1, description: 'Feedback or complaint text as provided by the caller.' }
      },
      required: ['student_id', 'text'],
      additionalProperties: false
    }
  }
];

export function getToolsCatalog() {
  return { tools: TOOL_DEFINITIONS.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) };
}
