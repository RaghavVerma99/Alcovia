import fs from 'node:fs';
import path from 'node:path';
import { parseIsoDateTime, formatIst, parseFlexibleDateToIso, parseIsoDate } from './clock.js';

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function asTrimmedString(value) {
  return typeof value === 'string' ? value.trim() : value;
}

function normalizeId(value) {
  if (typeof value !== 'string') return value;
  return value.trim().toUpperCase();
}

function normalizeName(value) {
  if (typeof value !== 'string') return value;
  return value.trim(); // preserve casing, trim whitespace (ST011)
}

function normalizeSummary(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : value; // preserve original content but empty -> null
}

function normalizeSession(raw, seenIds) {
  const sessionId = normalizeId(raw.session_id);
  if (seenIds.has(sessionId)) {
    return { duplicate: true, sessionId };
  }
  seenIds.add(sessionId);
  const start = parseIsoDateTime(raw.start, `session ${sessionId} start`);
  return {
    duplicate: false,
    session: {
      session_id: sessionId,
      student_id: normalizeId(raw.student_id),
      mentor_id: typeof raw.mentor_id === 'string' ? raw.mentor_id.trim() : raw.mentor_id,
      mentor_name: asTrimmedString(raw.mentor_name),
      type: asTrimmedString(raw.type),
      start,
      start_ist: formatIst(start),
      duration_min: raw.duration_min,
      status: asTrimmedString(raw.status),
      internal_note: raw.internal_note ?? null, // private, never project
      summary_for_family: normalizeSummary(raw.summary_for_family),
    },
  };
}

function normalizeStudent(raw) {
  return {
    student_id: normalizeId(raw.student_id),
    name: normalizeName(raw.name),
    grade: raw.grade,
    coach_id: normalizeId(raw.coach_id),
    parent_ids: Array.isArray(raw.parent_ids) ? raw.parent_ids.map(normalizeId) : [],
    status: asTrimmedString(raw.status),
    joined_on: asTrimmedString(raw.joined_on),
    phone: raw.phone ?? null, // sensitive, never project
  };
}

function normalizeParent(raw) {
  return {
    parent_id: normalizeId(raw.parent_id),
    name: normalizeName(raw.name),
    student_ids: Array.isArray(raw.student_ids) ? raw.student_ids.map(normalizeId) : [],
    phone: raw.phone ?? null,
    email: raw.email ?? null,
  };
}

function normalizeCoach(raw) {
  return {
    coach_id: normalizeId(raw.coach_id),
    name: normalizeName(raw.name),
    email: raw.email ?? null,
    student_ids: Array.isArray(raw.student_ids) ? raw.student_ids.map(normalizeId) : [],
  };
}

function normalizeRoadmap(raw) {
  return {
    student_id: normalizeId(raw.student_id),
    updated_at: asTrimmedString(raw.updated_at),
    goals: Array.isArray(raw.goals) ? raw.goals.map((g) => ({
      goal_id: asTrimmedString(g.goal_id),
      title: asTrimmedString(g.title),
      milestones: Array.isArray(g.milestones) ? g.milestones.map((m) => ({
        milestone_id: asTrimmedString(m.milestone_id),
        title: asTrimmedString(m.title),
        status: asTrimmedString(m.status),
        due_date: asTrimmedString(m.due_date),
      })) : [],
    })) : [],
  };
}

function normalizeProgressLog(raw) {
  const dateIso = parseFlexibleDateToIso(raw.date, `progress_log ${raw.log_id} date`);
  return {
    log_id: asTrimmedString(raw.log_id),
    student_id: normalizeId(raw.student_id),
    date: dateIso,
    text: typeof raw.text === 'string' ? raw.text : String(raw.text ?? ''),
    logged_by: asTrimmedString(raw.logged_by), // private, never project
  };
}

function normalizeFaq(raw) {
  return {
    faq_id: asTrimmedString(raw.faq_id),
    question: typeof raw.question === 'string' ? raw.question : '',
    answer: typeof raw.answer === 'string' ? raw.answer : '',
    category: asTrimmedString(raw.category),
    updated_at: asTrimmedString(raw.updated_at),
    audience: asTrimmedString(raw.audience),
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function buildIndexes(data) {
  const studentsById = new Map(data.students.map((s) => [s.student_id, s]));
  const parentsById = new Map(data.parents.map((p) => [p.parent_id, p]));
  const coachesById = new Map(data.coaches.map((c) => [c.coach_id, c]));
  const roadmapsByStudentId = new Map(data.roadmaps.map((r) => [r.student_id, r]));

  // Consistency checks (do not broaden access)
  for (const student of data.students) {
    const parentIdsFromStudent = new Set(student.parent_ids);
    const parentIdsFromParents = new Set(
      data.parents.filter((p) => p.student_ids.includes(student.student_id)).map((p) => p.parent_id)
    );
    assert(setsEqual(parentIdsFromStudent, parentIdsFromParents),
      `Parent linkage mismatch for ${student.student_id}`);
    const coach = coachesById.get(student.coach_id);
    assert(coach, `Coach missing for ${student.student_id}`);
    assert(coach.student_ids.includes(student.student_id), `Coach linkage mismatch for ${student.student_id}`);
  }
  for (const parent of data.parents) {
    for (const sid of parent.student_ids) {
      const student = studentsById.get(sid);
      assert(student, `Parent ${parent.parent_id} references missing student ${sid}`);
      assert(student.parent_ids.includes(parent.parent_id), `Student linkage mismatch for ${parent.parent_id}/${sid}`);
    }
  }
  for (const coach of data.coaches) {
    for (const sid of coach.student_ids) {
      const student = studentsById.get(sid);
      assert(student, `Coach ${coach.coach_id} references missing student ${sid}`);
      assert(student.coach_id === coach.coach_id, `Coach/student mismatch for ${coach.coach_id}/${sid}`);
    }
  }

  const sessionsById = new Map(data.sessions.map((s) => [s.session_id, s]));
  const sessionsByStudentId = new Map();
  for (const session of data.sessions) {
    const arr = sessionsByStudentId.get(session.student_id) || [];
    arr.push(session);
    sessionsByStudentId.set(session.student_id, arr);
  }
  for (const [sid, arr] of sessionsByStudentId) {
    arr.sort((a, b) => a.start.getTime() - b.start.getTime() || a.session_id.localeCompare(b.session_id));
    sessionsByStudentId.set(sid, arr);
  }

  const progressByStudentId = new Map();
  for (const log of data.progressLogs) {
    const arr = progressByStudentId.get(log.student_id) || [];
    arr.push(log);
    progressByStudentId.set(log.student_id, arr);
  }
  for (const [sid, arr] of progressByStudentId) {
    arr.sort((a, b) => a.date.localeCompare(b.date) || a.log_id.localeCompare(b.log_id));
    progressByStudentId.set(sid, arr);
  }

  return {
    studentsById,
    parentsById,
    coachesById,
    roadmapsByStudentId,
    sessionsById,
    sessionsByStudentId,
    progressByStudentId,
  };
}

function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

function dedupeFaqs(faqs) {
  // Latest updated_at wins for same normalized question; tie higher faq_id.
  const groups = new Map();
  for (const faq of faqs) {
    const key = faq.question.trim().toLowerCase();
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, faq);
      continue;
    }
    if (faq.updated_at > existing.updated_at || (faq.updated_at === existing.updated_at && faq.faq_id > existing.faq_id)) {
      groups.set(key, faq);
    }
  }
  // Keep only winners; preserve a deterministic full list (not used directly for search, but helpful)
  const winners = new Set(groups.values());
  return faqs.filter((f) => winners.has(f));
}

export function loadData(dataDir) {
  const students = readJson(path.join(dataDir, 'students.json')).map(normalizeStudent);
  const parents = readJson(path.join(dataDir, 'parents.json')).map(normalizeParent);
  const coaches = readJson(path.join(dataDir, 'coaches.json')).map(normalizeCoach);
  const roadmaps = readJson(path.join(dataDir, 'roadmaps.json')).map(normalizeRoadmap);

  const seenSessionIds = new Set();
  const sessions = [];
  for (const raw of readJson(path.join(dataDir, 'sessions.json'))) {
    const normalized = normalizeSession(raw, seenSessionIds);
    if (!normalized.duplicate) sessions.push(normalized.session);
    // duplicate exact-ID rows are skipped (S057)
  }

  const progressLogs = readJson(path.join(dataDir, 'progress_logs.json')).map(normalizeProgressLog);
  const faqsRaw = readJson(path.join(dataDir, 'faqs.json')).map(normalizeFaq);
  const faqs = dedupeFaqs(faqsRaw);
  const faqsAll = faqsRaw; // keep raw if needed for audit; search uses deduped winners

  const data = { students, parents, coaches, roadmaps, sessions, progressLogs, faqs, faqsAll };
  const indexes = buildIndexes(data);
  return { ...data, ...indexes };
}
