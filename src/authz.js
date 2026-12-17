import { forbidden } from './errors.js';

function normalizeRole(role) {
  if (typeof role !== 'string') return null;
  const r = role.trim().toLowerCase();
  return r || null;
}

function normalizeCallerId(callerId) {
  if (typeof callerId !== 'string') return null;
  const c = callerId.trim().toUpperCase();
  return c || null;
}

export function resolveCaller({ role, callerId }, store) {
  const normalizedRole = normalizeRole(role);
  const normalizedCallerId = normalizeCallerId(callerId);

  if (!normalizedRole || !normalizedCallerId) {
    throw forbidden('Caller identity is not valid.');
  }

  if (normalizedRole === 'teen') {
    const student = store.studentsById.get(normalizedCallerId);
    if (!student || !normalizedCallerId.startsWith('ST')) {
      throw forbidden('Caller identity is not valid.');
    }
    return {
      callerId: normalizedCallerId,
      role: 'teen',
      authorizedStudentIds: new Set([student.student_id]),
    };
  }

  if (normalizedRole === 'parent') {
    const parent = store.parentsById.get(normalizedCallerId);
    if (!parent) {
      throw forbidden('Caller identity is not valid.');
    }
    return {
      callerId: normalizedCallerId,
      role: 'parent',
      authorizedStudentIds: new Set(parent.student_ids),
    };
  }

  if (normalizedRole === 'coach') {
    const coach = store.coachesById.get(normalizedCallerId);
    if (!coach) {
      throw forbidden('Caller identity is not valid.');
    }
    return {
      callerId: normalizedCallerId,
      role: 'coach',
      authorizedStudentIds: new Set(coach.student_ids),
    };
  }

  throw forbidden('Caller identity is not valid.');
}

export function requireStudentAccess(caller, studentId) {
  const sid = typeof studentId === 'string' ? studentId.trim().toUpperCase() : studentId;
  if (!sid || !caller.authorizedStudentIds.has(sid)) {
    throw forbidden("You are not allowed to access this student's information.");
  }
  return sid;
}

export function isAuthorizedForStudent(caller, studentId) {
  const sid = typeof studentId === 'string' ? studentId.trim().toUpperCase() : studentId;
  return !!sid && caller.authorizedStudentIds.has(sid);
}
