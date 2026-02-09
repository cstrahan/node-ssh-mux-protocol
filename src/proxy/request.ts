import {SshWriter} from '../ssh-format/ssh-writer.js';
import {
  SSH_MSG_CHANNEL_OPEN,
  SSH_MSG_CHANNEL_WINDOW_ADJUST,
  SSH_MSG_CHANNEL_DATA,
  SSH_MSG_CHANNEL_EOF,
  SSH_MSG_CHANNEL_CLOSE,
  SSH_MSG_CHANNEL_REQUEST,
} from './constants.js';

/**
 * Proxy mode packet framing:
 *   [u32 packet_length]
 *   [u8 padding_length]  (always 0)
 *   [u8 packet_type]
 *   [...packet body]
 *
 * packet_length includes padding_length + packet_type + body (everything after the 4-byte header).
 */
function makeProxyPacket(packetType: number, body: Buffer): Buffer {
  const totalPayloadLen = 1 + 1 + body.length; // padding_len + type + body
  const packet = Buffer.alloc(4 + totalPayloadLen);
  packet.writeUInt32BE(totalPayloadLen, 0);
  packet[4] = 0; // padding_length
  packet[5] = packetType;
  body.copy(packet, 6);
  return packet;
}

/**
 * Encode SSH_MSG_CHANNEL_OPEN for a session channel.
 *
 * Wire format (body after type byte):
 *   [string channel_type ("session")]
 *   [u32 sender_channel]
 *   [u32 initial_window_size]
 *   [u32 max_packet_size]
 */
export function encodeChannelOpen(
  senderChannel: number,
  initialWindowSize: number,
  maxPacketSize: number,
  channelType: string = 'session',
): Buffer {
  const w = new SshWriter();
  w.writeString(channelType);
  w.writeUint32(senderChannel);
  w.writeUint32(initialWindowSize);
  w.writeUint32(maxPacketSize);
  return makeProxyPacket(SSH_MSG_CHANNEL_OPEN, w.toBuffer());
}

/**
 * Encode SSH_MSG_CHANNEL_WINDOW_ADJUST.
 *
 * Wire format (body):
 *   [u32 recipient_channel]
 *   [u32 bytes_to_add]
 */
export function encodeWindowAdjust(
  recipientChannel: number,
  bytesToAdd: number,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(recipientChannel);
  w.writeUint32(bytesToAdd);
  return makeProxyPacket(SSH_MSG_CHANNEL_WINDOW_ADJUST, w.toBuffer());
}

/**
 * Encode SSH_MSG_CHANNEL_DATA.
 *
 * Wire format (body):
 *   [u32 recipient_channel]
 *   [string data]  (u32 len + bytes)
 */
export function encodeChannelData(
  recipientChannel: number,
  data: Buffer,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(recipientChannel);
  w.writeBytes(data);
  return makeProxyPacket(SSH_MSG_CHANNEL_DATA, w.toBuffer());
}

/**
 * Encode SSH_MSG_CHANNEL_EOF.
 *
 * Wire format (body):
 *   [u32 recipient_channel]
 */
export function encodeChannelEof(recipientChannel: number): Buffer {
  const w = new SshWriter();
  w.writeUint32(recipientChannel);
  return makeProxyPacket(SSH_MSG_CHANNEL_EOF, w.toBuffer());
}

/**
 * Encode SSH_MSG_CHANNEL_CLOSE.
 *
 * Wire format (body):
 *   [u32 recipient_channel]
 */
export function encodeChannelClose(recipientChannel: number): Buffer {
  const w = new SshWriter();
  w.writeUint32(recipientChannel);
  return makeProxyPacket(SSH_MSG_CHANNEL_CLOSE, w.toBuffer());
}

/**
 * Encode SSH_MSG_CHANNEL_REQUEST for "exec".
 *
 * Wire format (body):
 *   [u32 recipient_channel]
 *   [string request_type ("exec")]
 *   [bool want_reply]
 *   [string command]
 */
export function encodeExecRequest(
  recipientChannel: number,
  command: string,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(recipientChannel);
  w.writeString('exec');
  w.writeBool(true);
  w.writeString(command);
  return makeProxyPacket(SSH_MSG_CHANNEL_REQUEST, w.toBuffer());
}

/**
 * Encode SSH_MSG_CHANNEL_REQUEST for "subsystem".
 *
 * Wire format (body):
 *   [u32 recipient_channel]
 *   [string request_type ("subsystem")]
 *   [bool want_reply]
 *   [string subsystem_name]
 */
export function encodeSubsystemRequest(
  recipientChannel: number,
  subsystem: string,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(recipientChannel);
  w.writeString('subsystem');
  w.writeBool(true);
  w.writeString(subsystem);
  return makeProxyPacket(SSH_MSG_CHANNEL_REQUEST, w.toBuffer());
}

/**
 * Encode SSH_MSG_CHANNEL_REQUEST for "env".
 *
 * Wire format (body):
 *   [u32 recipient_channel]
 *   [string request_type ("env")]
 *   [bool want_reply]
 *   [string name]
 *   [string value]
 */
export function encodeEnvRequest(
  recipientChannel: number,
  name: string,
  value: string,
): Buffer {
  const w = new SshWriter();
  w.writeUint32(recipientChannel);
  w.writeString('env');
  w.writeBool(true);
  w.writeString(name);
  w.writeString(value);
  return makeProxyPacket(SSH_MSG_CHANNEL_REQUEST, w.toBuffer());
}
