export class MuxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MuxError';
  }
}

export class MuxUnsupportedProtocolError extends MuxError {
  constructor() {
    super('Unsupported mux protocol version');
    this.name = 'MuxUnsupportedProtocolError';
  }
}

export class MuxPermissionDeniedError extends MuxError {
  public readonly reason: string;
  constructor(reason: string) {
    super(`Permission denied: ${reason}`);
    this.name = 'MuxPermissionDeniedError';
    this.reason = reason;
  }
}

export class MuxRequestFailureError extends MuxError {
  public readonly reason: string;
  constructor(reason: string) {
    super(`Request failed: ${reason}`);
    this.name = 'MuxRequestFailureError';
    this.reason = reason;
  }
}

export class MuxUnmatchedRequestIdError extends MuxError {
  constructor() {
    super('Response ID does not match request ID');
    this.name = 'MuxUnmatchedRequestIdError';
  }
}

export class MuxUnmatchedSessionIdError extends MuxError {
  constructor() {
    super('Session ID does not match expected session ID');
    this.name = 'MuxUnmatchedSessionIdError';
  }
}

export class MuxInvalidResponseError extends MuxError {
  constructor(expected: string, actual: string) {
    super(`Invalid server response: expected ${expected}, got ${actual}`);
    this.name = 'MuxInvalidResponseError';
  }
}
