export class AppError extends Error {
  constructor(message, status = 400, code = 'invalid_request') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function requireThat(condition, message, status, code) {
  if (!condition) throw new AppError(message, status, code);
}

export function publicError(error) {
  if (error instanceof AppError) return { message: error.message, code: error.code };
  if (error?.name === 'ZodError') {
    const field = error.issues[0]?.path?.join('.') || 'request';
    return { message: 'Invalid value for ' + field, code: 'invalid_input' };
  }
  if (error?.name === 'AbortError') return { message: 'Stopped', code: 'cancelled' };
  if (error?.name === 'TimeoutError') return { message: 'Timed out', code: 'timeout' };
  const known = {
    ENOENT: 'File not found',
    EACCES: 'Permission denied',
    EEXIST: 'Name already exists',
    ENOSPC: 'Disk full',
    EBUSY: 'File is busy',
    EPERM: 'Access denied',
  };
  return { message: known[error?.code] || 'Operation failed', code: 'failed' };
}
