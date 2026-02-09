export class ProxyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProxyError';
  }
}

export class ChannelOpenFailureError extends ProxyError {
  public readonly errorCode: number;

  constructor(errorCode: number, message: string) {
    super(`Channel open failed (code ${errorCode}): ${message}`);
    this.name = 'ChannelOpenFailureError';
    this.errorCode = errorCode;
  }
}

export class InvalidChannelStateError extends ProxyError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidChannelStateError';
  }
}

export class InvalidResponseError extends ProxyError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidResponseError';
  }
}
