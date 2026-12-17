export const ERROR_CODES = Object.freeze([
  'forbidden',
  'not_found',
  'invalid_request',
  'needs_clarification',
]);

export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}

export function forbidden(message = "You are not allowed to access this student's information.") {
  return new ToolError('forbidden', message);
}

export function notFound(message = 'The requested resource was not found.') {
  return new ToolError('not_found', message);
}

export function invalidRequest(message = 'The request is not valid.') {
  return new ToolError('invalid_request', message);
}

export function needsClarification(message = 'More information is needed to complete this request.') {
  return new ToolError('needs_clarification', message);
}

export function ok(data) {
  return { ok: true, data };
}

export function err(code, message) {
  return { ok: false, error: { code, message } };
}

export function toErrorEnvelope(error) {
  if (error instanceof ToolError && ERROR_CODES.includes(error.code)) {
    return err(error.code, error.message);
  }
  // Never leak internal details.
  return err('invalid_request', 'Could not process the request.');
}
