import { validateLogFeedbackArgs } from '../validate.js';
import { requireStudentAccess } from '../authz.js';
import { notFound } from '../errors.js';

export function validateArgs(args) {
  return validateLogFeedbackArgs(args);
}

export async function execute(store, caller, validated) {
  const { student_id, text } = validated;
  const sid = requireStudentAccess(caller, student_id);

  return store.withLock(() => {
    const student = store.getStudent(sid);
    if (!student) {
      throw notFound('The requested student was not found.');
    }

    const feedbackId = store.nextFeedbackId();
    try {
      store.logAction({
        callerId: caller.callerId,
        role: caller.role,
        tool: 'log_feedback',
        args: {
          student_id: sid,
          text,
        },
        result: {
          feedback_id: feedbackId,
          student_id: sid,
        },
      });
    } catch (e) {
      store.feedbackSeq -= 1;
      throw e;
    }

    return {
      feedback: {
        feedback_id: feedbackId,
        student_id: sid,
      },
    };
  });
}
