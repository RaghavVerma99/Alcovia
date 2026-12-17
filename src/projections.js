import { formatIst } from './clock.js';

function normalizeNameForOutput(name) {
  return typeof name === 'string' ? name.trim() : name;
}

function normalizeSummary(summaryForFamily) {
  if (summaryForFamily === null || summaryForFamily === undefined) return null;
  if (typeof summaryForFamily !== 'string') return null;
  const trimmed = summaryForFamily.trim();
  return trimmed === '' ? null : summaryForFamily;
}

export function projectStudent(student) {
  return {
    student_id: student.student_id,
    name: normalizeNameForOutput(student.name),
    grade: student.grade,
    coach_id: student.coach_id,
    status: student.status,
  };
}

export function projectRoadmap(roadmap) {
  return {
    student_id: roadmap.student_id,
    updated_at: roadmap.updated_at,
    goals: (roadmap.goals || []).map((g) => ({
      goal_id: g.goal_id,
      title: g.title,
      milestones: (g.milestones || []).map((m) => ({
        milestone_id: m.milestone_id,
        title: m.title,
        status: m.status,
        due_date: m.due_date,
      })),
    })),
  };
}

export function projectSession(session) {
  return {
    session_id: session.session_id,
    student_id: session.student_id,
    type: session.type,
    mentor_name: session.mentor_name,
    start: typeof session.start === 'string' ? session.start : formatIst(session.start),
    duration_min: session.duration_min,
    status: session.status,
    summary: normalizeSummary(session.summary_for_family),
  };
}

export function projectProgressEntry(entry) {
  return {
    log_id: entry.log_id,
    student_id: entry.student_id,
    date: entry.date,
    text: entry.text,
  };
}

export function projectFaq(faq) {
  return {
    faq_id: faq.faq_id,
    question: faq.question,
    answer: faq.answer,
    updated_at: faq.updated_at,
  };
}
