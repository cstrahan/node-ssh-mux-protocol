import {describe, it, expect} from 'vitest';
import {
  encodeHello,
  encodeAliveCheck,
  encodeNewSession,
  encodeOpenFwd,
  encodeCloseFwd,
  encodeStopListening,
  encodeProxy,
  encodeOpenDynamicFwd,
} from '../../src/mux/request.js';
import {ForwardType} from '../../src/mux/types.js';
import {SshReader} from '../../src/ssh-format/ssh-reader.js';
import {
  MUX_MSG_HELLO,
  MUX_C_NEW_SESSION,
  MUX_C_ALIVE_CHECK,
  MUX_C_OPEN_FWD,
  MUX_C_CLOSE_FWD,
  MUX_C_STOP_LISTENING,
  MUX_C_PROXY,
  SSHMUX_VER,
  MUX_FWD_LOCAL,
  MUX_FWD_REMOTE,
  MUX_FWD_DYNAMIC,
  UNIX_SOCKET_PORT,
} from '../../src/mux/constants.js';

function readPacket(framed: Buffer): {packetLen: number; body: Buffer} {
  const packetLen = framed.readUInt32BE(0);
  const body = framed.subarray(4, 4 + packetLen);
  return {packetLen, body};
}

describe('Mux Request Encoding', () => {
  describe('encodeHello', () => {
    it('encodes hello with correct structure', () => {
      const framed = encodeHello();
      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_MSG_HELLO);
      expect(r.readUint32()).toBe(SSHMUX_VER);
      expect(r.hasRemaining).toBe(false);
    });

    it('has correct packet length', () => {
      const framed = encodeHello();
      // payload = u32 msg_type + u32 version = 8
      expect(framed.readUInt32BE(0)).toBe(8);
    });
  });

  describe('encodeAliveCheck', () => {
    it('encodes alive check with request id', () => {
      const framed = encodeAliveCheck(42);
      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_C_ALIVE_CHECK);
      expect(r.readUint32()).toBe(42);
      expect(r.hasRemaining).toBe(false);
    });
  });

  describe('encodeNewSession', () => {
    it('encodes a new session request', () => {
      const framed = encodeNewSession(1, {
        cmd: '/bin/cat',
        tty: false,
        x11Forwarding: false,
        agent: false,
        subsystem: false,
        escapeChar: 0xffffffff,
        term: 'xterm',
      });

      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_C_NEW_SESSION);
      expect(r.readUint32()).toBe(1); // request_id
      expect(r.readString()).toBe(''); // reserved
      expect(r.readBool()).toBe(false); // tty
      expect(r.readBool()).toBe(false); // x11
      expect(r.readBool()).toBe(false); // agent
      expect(r.readBool()).toBe(false); // subsystem
      expect(r.readUint32()).toBe(0xffffffff); // escape_ch
      expect(r.readString()).toBe('xterm'); // term
      expect(r.readString()).toBe('/bin/cat'); // cmd
      expect(r.hasRemaining).toBe(false);
    });

    it('encodes session with tty enabled', () => {
      const framed = encodeNewSession(5, {
        cmd: 'ls',
        tty: true,
        subsystem: true,
      });

      const {body} = readPacket(framed);
      const r = new SshReader(body);

      r.readUint32(); // msg type
      r.readUint32(); // request_id
      r.readString(); // reserved
      expect(r.readBool()).toBe(true); // tty
      expect(r.readBool()).toBe(false); // x11
      expect(r.readBool()).toBe(false); // agent
      expect(r.readBool()).toBe(true); // subsystem
    });
  });

  describe('encodeOpenFwd', () => {
    it('encodes a local TCP port forward', () => {
      const framed = encodeOpenFwd(
        10,
        ForwardType.Local,
        {type: 'tcp', host: '127.0.0.1', port: 8080},
        {type: 'tcp', host: 'localhost', port: 80},
      );

      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_C_OPEN_FWD);
      expect(r.readUint32()).toBe(10); // request_id
      expect(r.readUint32()).toBe(MUX_FWD_LOCAL); // fwd_mode
      expect(r.readString()).toBe('127.0.0.1'); // listen_host
      expect(r.readUint32()).toBe(8080); // listen_port
      expect(r.readString()).toBe('localhost'); // connect_host
      expect(r.readUint32()).toBe(80); // connect_port
      expect(r.hasRemaining).toBe(false);
    });

    it('encodes a remote Unix socket forward', () => {
      const framed = encodeOpenFwd(
        3,
        ForwardType.Remote,
        {type: 'unix', path: '/tmp/test.sock'},
        {type: 'tcp', host: '127.0.0.1', port: 1234},
      );

      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_C_OPEN_FWD);
      expect(r.readUint32()).toBe(3);
      expect(r.readUint32()).toBe(MUX_FWD_REMOTE);
      expect(r.readString()).toBe('/tmp/test.sock'); // listen addr
      expect(r.readUint32()).toBe(UNIX_SOCKET_PORT); // unix socket sentinel
      expect(r.readString()).toBe('127.0.0.1');
      expect(r.readUint32()).toBe(1234);
      expect(r.hasRemaining).toBe(false);
    });
  });

  describe('encodeOpenDynamicFwd', () => {
    it('encodes a dynamic forward with empty connect socket', () => {
      const framed = encodeOpenDynamicFwd(7, {
        type: 'tcp',
        host: '127.0.0.1',
        port: 1080,
      });

      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_C_OPEN_FWD);
      expect(r.readUint32()).toBe(7);
      expect(r.readUint32()).toBe(MUX_FWD_DYNAMIC);
      expect(r.readString()).toBe('127.0.0.1');
      expect(r.readUint32()).toBe(1080);
      expect(r.readString()).toBe(''); // empty connect host
      expect(r.readUint32()).toBe(UNIX_SOCKET_PORT); // sentinel
      expect(r.hasRemaining).toBe(false);
    });
  });

  describe('encodeCloseFwd', () => {
    it('encodes a close forward request', () => {
      const framed = encodeCloseFwd(
        20,
        ForwardType.Local,
        {type: 'tcp', host: '127.0.0.1', port: 8080},
        {type: 'tcp', host: 'localhost', port: 80},
      );

      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_C_CLOSE_FWD);
      expect(r.readUint32()).toBe(20);
      expect(r.readUint32()).toBe(MUX_FWD_LOCAL);
      expect(r.readString()).toBe('127.0.0.1');
      expect(r.readUint32()).toBe(8080);
      expect(r.readString()).toBe('localhost');
      expect(r.readUint32()).toBe(80);
      expect(r.hasRemaining).toBe(false);
    });
  });

  describe('encodeStopListening', () => {
    it('encodes stop listening request', () => {
      const framed = encodeStopListening(99);
      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_C_STOP_LISTENING);
      expect(r.readUint32()).toBe(99);
      expect(r.hasRemaining).toBe(false);
    });
  });

  describe('encodeProxy', () => {
    it('encodes proxy request', () => {
      const framed = encodeProxy(55);
      const {body} = readPacket(framed);
      const r = new SshReader(body);

      expect(r.readUint32()).toBe(MUX_C_PROXY);
      expect(r.readUint32()).toBe(55);
      expect(r.hasRemaining).toBe(false);
    });
  });
});
