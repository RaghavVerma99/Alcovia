import { validateRescheduleArgs } from '../validate.js';
import { forbidden, notFound } from '../errors.js';
import { isAuthorizedForStudent } from '../authz.js';
import { evaluateReschedule } from '../policy.js';
import { projectSession } from '../projections.js';
import { formatIst } from '../clock.js';

export function validateArgs(args) {
  return validateRescheduleArgs(args);
}

export async function execute(store, caller, validated) {
  const { session_id, newDatetime } = validated;

  return store.withLock(() => {
    const session = store.getSession(session_id);
    if (!session) {
      throw notFound('That session could not be found.');
    }

    if (!isAuthorizedForStudent(caller, session.student_id)) {
      throw forbidden("You are not allowed to access this session.");
    }

    const { monthKey, canonicalStartIso } = evaluateReschedule({
      session,
      newStart: newDatetime,
      now: store.now,
      store,
      studentId: session.student_id,
    });

    const beforeStart = new Date(session.start.getTime());
    const beforeStartIst = formatIst(beforeStart);

    // Mutate
    session.start = new Date(newDatetime.getTime());
    session.start_ist = canonicalStartIso;
    // resort student's sessions
    const arr = store.sessionsByStudentId.get(session.student_id) || [];
    arr.sort((a, b) => a.start.getTime() - b.start.getTime() || a.session_id.localeCompare(b.session_id));
    store.sessionsByStudentId.set(session.student_id, arr);
    store.incrementRescheduleCount(session.student_id, monthKey);

    try {
      store.logAction({
        callerId: caller.callerId,
        role: caller.role,
        tool: 'reschedule_session',
        args: {
          session_id: session.session_id,
          new_datetime: canonicalStartIso,
        },
        result: {
          session_id: session.session_id,
          student_id: session.student_id,
          start: canonicalStartIso,
        },
      });
    } catch (e) {
      // rollback
      session.start = beforeStart;
      session.start_ist = beforeStartIst;
      arr.sort((a, b) => a.start.getTime() - b.start.getTime() || a.session_id.localeCompare(b.session_id));
      store.sessionsByStudentId.set(session.student_id, arr);
      store.decrementRescheduleCount(session.student_id, monthKey);
      throw e;
    }

    return {
      session: projectSession(session),
    };
  });
}
