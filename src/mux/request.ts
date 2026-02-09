import {SshWriter} from '../ssh-format/ssh-writer.js';
import type {SessionOptions, Socket} from './types.js';
import {
  MUX_MSG_HELLO,
  MUX_C_NEW_SESSION,
  MUX_C_ALIVE_CHECK,
  MUX_C_OPEN_FWD,
  MUX_C_CLOSE_FWD,
  MUX_C_STOP_LISTENING,
  MUX_C_PROXY,
  MUX_FWD_LOCAL,
  MUX_FWD_REMOTE,
  MUX_FWD_DYNAMIC,
  SSHMUX_VER,
  UNIX_SOCKET_PORT,
} from './constants.js';
import {ForwardType} from './types.js';

const DEFAULT_ESCAPE_CHAR = 0xffffffff;
const DEFAULT_TERM = process.env.TERM ?? 'xterm';

/**
 * Encode a MUX_MSG_HELLO request.
 * Wire format: [u32 packet_len][u32 MUX_MSG_HELLO][u32 version]
 */
export function encodeHello(): Buffer {
  const w = new SshWriter();
  w.writeUint32(MUX_MSG_HELLO);
  w.writeUint32(SSHMUX_VER);
  return w.toFramedBuffer();
}

/**
 * Encode a MUX_C_ALIVE_CHECK request.
 * Wire format: [u32 packet_len][u32 MUX_C_ALIVE_CHECK][u32 request_id]
 */
export function encodeAliveCheck(requestId: number): Buffer {
  const w = new SshWriter();
  w.writeUint32(MUX_C_ALIVE_CHECK);
  w.writeUint32(requestId);
  return w.toFramedBuffer();
}

/**
 * Encode a MUX_C_NEW_SESSION request.
 * Wire format:
 *   [u32 packet_len]
 *   [u32 MUX_C_NEW_SESSION]
 *   [u32 request_id]
 *   [string reserved ("")]
 *   [bool tty]
 *   [bool x11_forwarding]
 *   [bool agent]
 *   [bool subsystem]
 *   [u32 escape_ch]  (char encoded as u32)
 *   [string term]
 *   [string cmd]
 */
export function encodeNewSession(
  requestId: number,
  options: SessionOptions,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(MUX_C_NEW_SESSION);
  w.writeUint32(requestId);
  w.writeString(''); // reserved
  w.writeBool(options.tty ?? false);
  w.writeBool(options.x11Forwarding ?? false);
  w.writeBool(options.agent ?? false);
  w.writeBool(options.subsystem ?? false);
  w.writeUint32(options.escapeChar ?? DEFAULT_ESCAPE_CHAR);
  w.writeString(options.term ?? DEFAULT_TERM);
  w.writeString(options.cmd);
  return w.toFramedBuffer();
}

function encodeSocket(w: SshWriter, socket: Socket): void {
  if (socket.type === 'unix') {
    w.writeString(socket.path);
    w.writeUint32(UNIX_SOCKET_PORT);
  } else {
    w.writeString(socket.host);
    w.writeUint32(socket.port);
  }
}

function fwdModeFromForwardType(forwardType: ForwardType): number {
  switch (forwardType) {
    case ForwardType.Local:
      return MUX_FWD_LOCAL;
    case ForwardType.Remote:
      return MUX_FWD_REMOTE;
  }
}

/**
 * Encode a MUX_C_OPEN_FWD request.
 * Wire format:
 *   [u32 packet_len]
 *   [u32 MUX_C_OPEN_FWD]
 *   [u32 request_id]
 *   [u32 fwd_mode]
 *   [string listen_host][u32 listen_port]
 *   [string connect_host][u32 connect_port]
 */
export function encodeOpenFwd(
  requestId: number,
  forwardType: ForwardType,
  listenSocket: Socket,
  connectSocket: Socket,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(MUX_C_OPEN_FWD);
  w.writeUint32(requestId);
  w.writeUint32(fwdModeFromForwardType(forwardType));
  encodeSocket(w, listenSocket);
  encodeSocket(w, connectSocket);
  return w.toFramedBuffer();
}

/**
 * Encode a MUX_C_OPEN_FWD request for dynamic forwarding.
 * Uses MUX_FWD_DYNAMIC mode with empty connect socket.
 */
export function encodeOpenDynamicFwd(
  requestId: number,
  listenSocket: Socket,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(MUX_C_OPEN_FWD);
  w.writeUint32(requestId);
  w.writeUint32(MUX_FWD_DYNAMIC);
  encodeSocket(w, listenSocket);
  // Empty connect socket (empty unix socket path, port = UNIX_SOCKET_PORT)
  w.writeString('');
  w.writeUint32(UNIX_SOCKET_PORT);
  return w.toFramedBuffer();
}

/**
 * Encode a MUX_C_CLOSE_FWD request.
 * Wire format is the same as MUX_C_OPEN_FWD but with MUX_C_CLOSE_FWD type.
 */
export function encodeCloseFwd(
  requestId: number,
  forwardType: ForwardType,
  listenSocket: Socket,
  connectSocket: Socket,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(MUX_C_CLOSE_FWD);
  w.writeUint32(requestId);
  w.writeUint32(fwdModeFromForwardType(forwardType));
  encodeSocket(w, listenSocket);
  encodeSocket(w, connectSocket);
  return w.toFramedBuffer();
}

/**
 * Encode a MUX_C_STOP_LISTENING request.
 * Wire format: [u32 packet_len][u32 MUX_C_STOP_LISTENING][u32 request_id]
 */
export function encodeStopListening(requestId: number): Buffer {
  const w = new SshWriter();
  w.writeUint32(MUX_C_STOP_LISTENING);
  w.writeUint32(requestId);
  return w.toFramedBuffer();
}

/**
 * Encode a MUX_C_PROXY request.
 * Wire format: [u32 packet_len][u32 MUX_C_PROXY][u32 request_id]
 */
export function encodeProxy(requestId: number): Buffer {
  const w = new SshWriter();
  w.writeUint32(MUX_C_PROXY);
  w.writeUint32(requestId);
  return w.toFramedBuffer();
}
