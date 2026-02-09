import {describe, it, expect} from 'vitest';
import {
  encodeChannelOpen,
  encodeChannelData,
  encodeChannelEof,
  encodeChannelClose,
  encodeExecRequest,
  encodeSubsystemRequest,
  encodeWindowAdjust,
} from '../../src/proxy/request.js';
import {decodeProxyResponse} from '../../src/proxy/response.js';
import {WindowSize} from '../../src/proxy/flow-control.js';
import {SshWriter} from '../../src/ssh-format/ssh-writer.js';
import {
  SSH_MSG_CHANNEL_OPEN,
  SSH_MSG_CHANNEL_OPEN_CONFIRMATION,
  SSH_MSG_CHANNEL_DATA,
  SSH_MSG_CHANNEL_EOF,
  SSH_MSG_CHANNEL_CLOSE,
  SSH_MSG_CHANNEL_REQUEST,
  SSH_MSG_CHANNEL_WINDOW_ADJUST,
  SSH_MSG_CHANNEL_SUCCESS,
  SSH_MSG_CHANNEL_FAILURE,
  SSH_MSG_REQUEST_SUCCESS,
  SSH_MSG_REQUEST_FAILURE,
  SSH_MSG_CHANNEL_OPEN_FAILURE,
  SSH_MSG_CHANNEL_EXTENDED_DATA,
  SSH_EXTENDED_DATA_STDERR,
} from '../../src/proxy/constants.js';
import {SshReader} from '../../src/ssh-format/ssh-reader.js';

function makeProxyPacket(packetType: number, body: Buffer): Buffer {
  const totalPayloadLen = 1 + 1 + body.length;
  const packet = Buffer.alloc(4 + totalPayloadLen);
  packet.writeUInt32BE(totalPayloadLen, 0);
  packet[4] = 0;
  packet[5] = packetType;
  body.copy(packet, 6);
  return packet;
}

describe('Proxy Request Encoding', () => {
  it('encodes channel open request', () => {
    const packet = encodeChannelOpen(0, 2097152, 32768);
    // Verify it's a valid framed packet
    const packetLen = packet.readUInt32BE(0);
    expect(packet.length).toBe(4 + packetLen);

    // Check type byte
    expect(packet[4]).toBe(0); // padding
    expect(packet[5]).toBe(SSH_MSG_CHANNEL_OPEN);

    // Parse body
    const reader = new SshReader(packet, 6);
    expect(reader.readString()).toBe('session');
    expect(reader.readUint32()).toBe(0); // sender_channel
    expect(reader.readUint32()).toBe(2097152); // window_size
    expect(reader.readUint32()).toBe(32768); // max_packet_size
  });

  it('encodes channel data', () => {
    const data = Buffer.from('hello');
    const packet = encodeChannelData(5, data);

    expect(packet[5]).toBe(SSH_MSG_CHANNEL_DATA);

    const reader = new SshReader(packet, 6);
    expect(reader.readUint32()).toBe(5); // recipient_channel
    expect(reader.readBytes().toString()).toBe('hello');
  });

  it('encodes channel EOF', () => {
    const packet = encodeChannelEof(3);
    expect(packet[5]).toBe(SSH_MSG_CHANNEL_EOF);

    const reader = new SshReader(packet, 6);
    expect(reader.readUint32()).toBe(3);
  });

  it('encodes channel close', () => {
    const packet = encodeChannelClose(7);
    expect(packet[5]).toBe(SSH_MSG_CHANNEL_CLOSE);

    const reader = new SshReader(packet, 6);
    expect(reader.readUint32()).toBe(7);
  });

  it('encodes exec request', () => {
    const packet = encodeExecRequest(2, 'ls -la');
    expect(packet[5]).toBe(SSH_MSG_CHANNEL_REQUEST);

    const reader = new SshReader(packet, 6);
    expect(reader.readUint32()).toBe(2);
    expect(reader.readString()).toBe('exec');
    expect(reader.readBool()).toBe(true);
    expect(reader.readString()).toBe('ls -la');
  });

  it('encodes subsystem request', () => {
    const packet = encodeSubsystemRequest(1, 'sftp');
    expect(packet[5]).toBe(SSH_MSG_CHANNEL_REQUEST);

    const reader = new SshReader(packet, 6);
    expect(reader.readUint32()).toBe(1);
    expect(reader.readString()).toBe('subsystem');
    expect(reader.readBool()).toBe(true);
    expect(reader.readString()).toBe('sftp');
  });

  it('encodes window adjust', () => {
    const packet = encodeWindowAdjust(4, 65536);
    expect(packet[5]).toBe(SSH_MSG_CHANNEL_WINDOW_ADJUST);

    const reader = new SshReader(packet, 6);
    expect(reader.readUint32()).toBe(4);
    expect(reader.readUint32()).toBe(65536);
  });
});

describe('Proxy Response Decoding', () => {
  it('decodes global request success', () => {
    const packet = makeProxyPacket(SSH_MSG_REQUEST_SUCCESS, Buffer.alloc(0));
    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('globalRequestSuccess');
  });

  it('decodes global request failure', () => {
    const packet = makeProxyPacket(SSH_MSG_REQUEST_FAILURE, Buffer.alloc(0));
    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('globalRequestFailure');
  });

  it('decodes channel open confirmation', () => {
    const w = new SshWriter();
    w.writeUint32(0); // recipient_channel
    w.writeUint32(1); // sender_channel
    w.writeUint32(2097152); // init_window_size
    w.writeUint32(32768); // max_packet_size
    const packet = makeProxyPacket(
      SSH_MSG_CHANNEL_OPEN_CONFIRMATION,
      w.toBuffer(),
    );

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.recipientChannel).toBe(0);
      expect(resp.response.type).toBe('openConfirmation');
      if (resp.response.type === 'openConfirmation') {
        expect(resp.response.confirmation.senderChannel).toBe(1);
        expect(resp.response.confirmation.initWindowSize).toBe(2097152);
        expect(resp.response.confirmation.maxPacketSize).toBe(32768);
      }
    }
  });

  it('decodes channel open failure', () => {
    const w = new SshWriter();
    w.writeUint32(0); // recipient_channel
    w.writeUint32(2); // error code (ConnectFailed)
    w.writeString('Connection refused');
    w.writeString('en');
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_OPEN_FAILURE, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.response.type).toBe('openFailure');
      if (resp.response.type === 'openFailure') {
        expect(resp.response.failure.errorCode).toBe(2);
        expect(resp.response.failure.message).toBe('Connection refused');
      }
    }
  });

  it('decodes channel data', () => {
    const w = new SshWriter();
    w.writeUint32(3); // recipient_channel
    w.writeBytes(Buffer.from('test data')); // string-encoded data
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_DATA, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.recipientChannel).toBe(3);
      expect(resp.response.type).toBe('data');
      if (resp.response.type === 'data') {
        expect(resp.response.data.toString()).toBe('test data');
      }
    }
  });

  it('decodes channel extended data (stderr)', () => {
    const w = new SshWriter();
    w.writeUint32(5); // recipient_channel
    w.writeUint32(SSH_EXTENDED_DATA_STDERR); // data_type
    w.writeBytes(Buffer.from('error output'));
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_EXTENDED_DATA, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.response.type).toBe('extendedData');
      if (resp.response.type === 'extendedData') {
        expect(resp.response.dataType).toBe(SSH_EXTENDED_DATA_STDERR);
        expect(resp.response.data.toString()).toBe('error output');
      }
    }
  });

  it('decodes channel EOF', () => {
    const w = new SshWriter();
    w.writeUint32(2); // recipient_channel
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_EOF, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.recipientChannel).toBe(2);
      expect(resp.response.type).toBe('eof');
    }
  });

  it('decodes channel close', () => {
    const w = new SshWriter();
    w.writeUint32(1);
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_CLOSE, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.recipientChannel).toBe(1);
      expect(resp.response.type).toBe('close');
    }
  });

  it('decodes channel success', () => {
    const w = new SshWriter();
    w.writeUint32(4);
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_SUCCESS, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.response.type).toBe('requestSuccess');
    }
  });

  it('decodes channel failure', () => {
    const w = new SshWriter();
    w.writeUint32(4);
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_FAILURE, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.response.type).toBe('requestFailure');
    }
  });

  it('decodes channel request', () => {
    const w = new SshWriter();
    w.writeUint32(6); // recipient_channel
    w.writeString('exit-status');
    w.writeBool(false);
    w.writeUint32(0); // exit code
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_REQUEST, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.response.type).toBe('request');
      if (resp.response.type === 'request') {
        expect(resp.response.requestType).toBe('exit-status');
        expect(resp.response.wantReply).toBe(false);
      }
    }
  });

  it('decodes window adjust', () => {
    const w = new SshWriter();
    w.writeUint32(0); // recipient_channel
    w.writeUint32(65536); // bytes_to_add
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_WINDOW_ADJUST, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('channelResponse');
    if (resp.type === 'channelResponse') {
      expect(resp.response.type).toBe('windowAdjust');
      if (resp.response.type === 'windowAdjust') {
        expect(resp.response.bytesToAdd).toBe(65536);
      }
    }
  });

  it('decodes channel open request', () => {
    const w = new SshWriter();
    w.writeString('forwarded-tcpip');
    const packet = makeProxyPacket(SSH_MSG_CHANNEL_OPEN, w.toBuffer());

    const resp = decodeProxyResponse(packet);
    expect(resp.type).toBe('openChannelRequest');
  });
});

describe('WindowSize flow control', () => {
  it('starts at initial value', () => {
    const ws = new WindowSize(100);
    expect(ws.current).toBe(100);
  });

  it('consumes available bytes', () => {
    const ws = new WindowSize(100);
    expect(ws.consume(50)).toBe(50);
    expect(ws.current).toBe(50);
  });

  it('consumes at most available bytes', () => {
    const ws = new WindowSize(30);
    expect(ws.consume(50)).toBe(30);
    expect(ws.current).toBe(0);
  });

  it('add increases window size', () => {
    const ws = new WindowSize(0);
    ws.add(100);
    expect(ws.current).toBe(100);
  });

  it('waitForAvailable resolves immediately when space available', async () => {
    const ws = new WindowSize(50);
    const result = await ws.waitForAvailable();
    expect(result).toBe(50);
  });

  it('waitForAvailable resolves when space is added', async () => {
    const ws = new WindowSize(0);

    const promise = ws.waitForAvailable();

    // Add space after a short delay
    setTimeout(() => ws.add(100), 10);

    const result = await promise;
    expect(result).toBe(100);
  });
});
