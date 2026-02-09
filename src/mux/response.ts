import {SshReader, SshReadError} from '../ssh-format/ssh-reader.js';
import {
  MUX_MSG_HELLO,
  MUX_S_ALIVE,
  MUX_S_OK,
  MUX_S_FAILURE,
  MUX_S_PERMISSION_DENIED,
  MUX_S_SESSION_OPENED,
  MUX_S_EXIT_MESSAGE,
  MUX_S_TTY_ALLOC_FAIL,
  MUX_S_REMOTE_PORT,
} from './constants.js';

export type MuxResponse =
  | {type: 'hello'; version: number}
  | {type: 'alive'; responseId: number; serverPid: number}
  | {type: 'ok'; responseId: number}
  | {type: 'failure'; responseId: number; reason: string}
  | {type: 'permissionDenied'; responseId: number; reason: string}
  | {type: 'sessionOpened'; responseId: number; sessionId: number}
  | {type: 'exitMessage'; sessionId: number; exitValue: number}
  | {type: 'ttyAllocFail'; sessionId: number}
  | {type: 'remotePort'; responseId: number; remotePort: number};

/**
 * Decode a mux protocol response from a packet body (without the 4-byte length header).
 */
export function decodeResponse(buf: Buffer): MuxResponse {
  const reader = new SshReader(buf);
  const msgType = reader.readUint32();

  switch (msgType) {
    case MUX_MSG_HELLO: {
      const version = reader.readUint32();
      return {type: 'hello', version};
    }

    case MUX_S_ALIVE: {
      const responseId = reader.readUint32();
      const serverPid = reader.readUint32();
      return {type: 'alive', responseId, serverPid};
    }

    case MUX_S_OK: {
      const responseId = reader.readUint32();
      return {type: 'ok', responseId};
    }

    case MUX_S_FAILURE: {
      const responseId = reader.readUint32();
      const reason = reader.readString();
      return {type: 'failure', responseId, reason};
    }

    case MUX_S_PERMISSION_DENIED: {
      const responseId = reader.readUint32();
      const reason = reader.readString();
      return {type: 'permissionDenied', responseId, reason};
    }

    case MUX_S_SESSION_OPENED: {
      const responseId = reader.readUint32();
      const sessionId = reader.readUint32();
      return {type: 'sessionOpened', responseId, sessionId};
    }

    case MUX_S_EXIT_MESSAGE: {
      const sessionId = reader.readUint32();
      const exitValue = reader.readUint32();
      return {type: 'exitMessage', sessionId, exitValue};
    }

    case MUX_S_TTY_ALLOC_FAIL: {
      const sessionId = reader.readUint32();
      return {type: 'ttyAllocFail', sessionId};
    }

    case MUX_S_REMOTE_PORT: {
      const responseId = reader.readUint32();
      const remotePort = reader.readUint32();
      return {type: 'remotePort', responseId, remotePort};
    }

    default:
      throw new SshReadError(
        `Unknown mux response type: 0x${msgType.toString(16).padStart(8, '0')}`,
      );
  }
}
