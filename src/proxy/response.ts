import {SshReader} from '../ssh-format/ssh-reader.js';
import {
  SSH_MSG_REQUEST_SUCCESS,
  SSH_MSG_REQUEST_FAILURE,
  SSH_MSG_CHANNEL_OPEN,
  SSH_MSG_CHANNEL_OPEN_CONFIRMATION,
  SSH_MSG_CHANNEL_OPEN_FAILURE,
  SSH_MSG_CHANNEL_WINDOW_ADJUST,
  SSH_MSG_CHANNEL_DATA,
  SSH_MSG_CHANNEL_EXTENDED_DATA,
  SSH_MSG_CHANNEL_EOF,
  SSH_MSG_CHANNEL_CLOSE,
  SSH_MSG_CHANNEL_REQUEST,
  SSH_MSG_CHANNEL_SUCCESS,
  SSH_MSG_CHANNEL_FAILURE,
} from './constants.js';
import type {ProxyResponse, ChannelResponse} from './types.js';
import {InvalidResponseError} from './errors.js';

/**
 * Decode a proxy protocol response from a full packet (including the 4-byte length header).
 *
 * Packet format:
 *   [u32 packet_length]
 *   [u8 padding_length]  (always 0)
 *   [u8 packet_type]
 *   [...body]
 */
export function decodeProxyResponse(packet: Buffer): ProxyResponse {
  // Skip the 4-byte length header
  const reader = new SshReader(packet, 4);

  const _paddingLen = reader.readUint8();
  const packetType = reader.readUint8();

  // Remaining bytes after padding_len and packet_type
  const bodyBuf = packet.subarray(6);

  switch (packetType) {
    case SSH_MSG_REQUEST_SUCCESS:
      return {type: 'globalRequestSuccess'};

    case SSH_MSG_REQUEST_FAILURE:
      return {type: 'globalRequestFailure'};

    case SSH_MSG_CHANNEL_OPEN:
      return {type: 'openChannelRequest'};

    default: {
      // Channel-level responses — first field is always recipient_channel
      const bodyReader = new SshReader(bodyBuf);
      const recipientChannel = bodyReader.readUint32();
      const channelBody = bodyBuf.subarray(4); // body after recipient_channel

      const response = decodeChannelResponse(packetType, channelBody);
      return {
        type: 'channelResponse',
        recipientChannel,
        response,
      };
    }
  }
}

function decodeChannelResponse(
  packetType: number,
  body: Buffer,
): ChannelResponse {
  const reader = new SshReader(body);

  switch (packetType) {
    case SSH_MSG_CHANNEL_OPEN_CONFIRMATION: {
      const senderChannel = reader.readUint32();
      const initWindowSize = reader.readUint32();
      const maxPacketSize = reader.readUint32();
      return {
        type: 'openConfirmation',
        confirmation: {senderChannel, initWindowSize, maxPacketSize},
      };
    }

    case SSH_MSG_CHANNEL_OPEN_FAILURE: {
      const errorCode = reader.readUint32();
      const message = reader.readString();
      const language = reader.readString();
      return {
        type: 'openFailure',
        failure: {errorCode, message, language},
      };
    }

    case SSH_MSG_CHANNEL_WINDOW_ADJUST: {
      const bytesToAdd = reader.readUint32();
      return {type: 'windowAdjust', bytesToAdd};
    }

    case SSH_MSG_CHANNEL_DATA: {
      // data is a "string" (u32 len + bytes)
      const data = reader.readBytes();
      return {type: 'data', data};
    }

    case SSH_MSG_CHANNEL_EXTENDED_DATA: {
      const dataType = reader.readUint32();
      const data = reader.readBytes();
      return {type: 'extendedData', dataType, data};
    }

    case SSH_MSG_CHANNEL_EOF:
      return {type: 'eof'};

    case SSH_MSG_CHANNEL_CLOSE:
      return {type: 'close'};

    case SSH_MSG_CHANNEL_SUCCESS:
      return {type: 'requestSuccess'};

    case SSH_MSG_CHANNEL_FAILURE:
      return {type: 'requestFailure'};

    case SSH_MSG_CHANNEL_REQUEST: {
      const requestType = reader.readString();
      const wantReply = reader.readBool();
      const remaining = reader.remaining;
      const data =
        remaining > 0 ? reader.readRawBytes(remaining) : Buffer.alloc(0);
      return {type: 'request', requestType, wantReply, data};
    }

    default:
      throw new InvalidResponseError(
        `Unexpected proxy packet type: ${packetType}`,
      );
  }
}
