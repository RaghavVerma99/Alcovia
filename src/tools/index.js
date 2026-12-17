import { invalidRequest } from '../errors.js';
import { resolveCaller } from '../authz.js';
import * as listStudents from './list_students.js';
import * as getRoadmap from './get_roadmap.js';
import * as listSessions from './list_sessions.js';
import * as getProgress from './get_progress.js';
import * as searchFaqs from './search_faqs.js';
import * as rescheduleSessionTool from './reschedule_session.js';
import * as escalateToCoachTool from './escalate_to_coach.js';
import * as logFeedbackTool from './log_feedback.js';
import {
  validateListStudentsArgs,
  validateStudentIdArgs,
  validateListSessionsArgs,
  validateGetProgressArgs,
  validateSearchFaqsArgs,
} from '../validate.js';

const TOOLS = {
  list_students: {
    validateArgs: validateListStudentsArgs,
    execute: listStudents.execute,
  },
  get_roadmap: {
    validateArgs: validateStudentIdArgs,
    execute: getRoadmap.execute,
  },
  list_sessions: {
    validateArgs: validateListSessionsArgs,
    execute: listSessions.execute,
  },
  get_progress: {
    validateArgs: validateGetProgressArgs,
    execute: getProgress.execute,
  },
  search_faqs: {
    validateArgs: validateSearchFaqsArgs,
    execute: searchFaqs.execute,
  },
  reschedule_session: {
    validateArgs: rescheduleSessionTool.validateArgs,
    execute: rescheduleSessionTool.execute,
  },
  escalate_to_coach: {
    validateArgs: escalateToCoachTool.validateArgs,
    execute: escalateToCoachTool.execute,
  },
  log_feedback: {
    validateArgs: logFeedbackTool.validateArgs,
    execute: logFeedbackTool.execute,
  },
};

export function getTool(name) {
  return TOOLS[name] || null;
}

export async function dispatchTool(store, toolName, envelope) {
  const tool = getTool(toolName);
  if (!tool) {
    throw invalidRequest(`Unknown tool: ${toolName}`);
  }

  // Precedence: args validation before identity/authz.
  const validatedArgs = tool.validateArgs(envelope.args);
  const caller = resolveCaller({ role: envelope.role, callerId: envelope.caller_id }, store);
  return tool.execute(store, caller, validatedArgs);
}
