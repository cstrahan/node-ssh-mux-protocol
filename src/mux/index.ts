export {MuxConnection} from './connection.js';
export {EstablishedSession} from './session.js';
export {
  MuxError,
  MuxUnsupportedProtocolError,
  MuxPermissionDeniedError,
  MuxRequestFailureError,
  MuxUnmatchedRequestIdError,
  MuxUnmatchedSessionIdError,
  MuxInvalidResponseError,
} from './errors.js';
export {
  ForwardType,
  type Socket,
  type SessionOptions,
  type SessionStatus,
} from './types.js';
export {
  SSHMUX_VER,
  MUX_MSG_HELLO,
  MUX_C_NEW_SESSION,
  MUX_C_ALIVE_CHECK,
  MUX_C_OPEN_FWD,
  MUX_C_CLOSE_FWD,
  MUX_C_STOP_LISTENING,
  MUX_C_PROXY,
  MUX_S_OK,
  MUX_S_PERMISSION_DENIED,
  MUX_S_FAILURE,
  MUX_S_EXIT_MESSAGE,
  MUX_S_ALIVE,
  MUX_S_SESSION_OPENED,
  MUX_S_REMOTE_PORT,
  MUX_S_TTY_ALLOC_FAIL,
} from './constants.js';
export type {MuxResponse} from './response.js';
