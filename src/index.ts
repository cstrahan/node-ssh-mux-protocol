// SSH format (binary serialization)
export {SshWriter} from './ssh-format/ssh-writer.js';
export {SshReader, SshReadError} from './ssh-format/ssh-reader.js';

// Mux client
export {MuxConnection} from './mux/connection.js';
export {EstablishedSession} from './mux/session.js';
export {
  MuxError,
  MuxUnsupportedProtocolError,
  MuxPermissionDeniedError,
  MuxRequestFailureError,
  MuxUnmatchedRequestIdError,
  MuxUnmatchedSessionIdError,
  MuxInvalidResponseError,
} from './mux/errors.js';
export {
  ForwardType,
  type Socket,
  type SessionOptions,
  type SessionStatus,
} from './mux/types.js';
export type {MuxResponse} from './mux/response.js';

// Native fd-passing utilities
export {
  sendFds,
  createPipe,
  closeFd,
  openDevNull,
} from './native/fd-passing.js';

// Proxy client
export {ProxyClient} from './proxy/proxy-client.js';
export {Channel, ChannelInput, ChannelOutput} from './proxy/channel.js';
export {WindowSize} from './proxy/flow-control.js';
export {
  ProxyError,
  ChannelOpenFailureError,
  InvalidChannelStateError,
  InvalidResponseError,
} from './proxy/errors.js';
export type {
  OpenConfirmation,
  OpenFailure,
  ChannelResponse,
  ProxyResponse,
} from './proxy/types.js';
