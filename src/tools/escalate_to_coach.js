import { validateEscalateArgs } from '../validate.js';
import { requireStudentAccess } from '../authz.js';
import { notFound } from '../errors.js';

export function validateArgs(args) {
  return validateEscalateArgs(args);
}

export async function execute(store, caller, validated) {
  const { student_id, reason, summary } = validated;
  const sid = requireStudentAccess(caller, student_id);

  return store.withLock(() => {
    const student = store.getStudent(sid);
    if (!student) {
      throw notFound('The requested student was not found.');
    }
    if (!student.coach_id) {
      throw notFound('No coach is assigned to this student.');
    }

    const taskId = store.nextTaskId();
    try {
      store.logAction({
        callerId: caller.callerId,
        role: caller.role,
        tool: 'escalate_to_coach',
        args: {
          student_id: sid,
          reason,
          summary,
        },
        result: {
          task_id: taskId,
          student_id: sid,
          coach_id: student.coach_id,
          reason,
        },
      });
    } catch (e) {
      // roll back counter
      store.taskSeq -= 1;
      throw e;
    }

    return {
      task: {
        task_id: taskId,
        student_id: sid,
        coach_id: student.coach_id,
        reason,
      },
    };
  });
}
