import {describe, it, expect} from 'vitest';
import {decodeResponse} from '../../src/mux/response.js';
import {SshWriter} from '../../src/ssh-format/ssh-writer.js';
import {SshReadError} from '../../src/ssh-format/ssh-reader.js';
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
  SSHMUX_VER,
} from '../../src/mux/constants.js';

function makePacket(...fn: ((w: SshWriter) => void)[]): Buffer {
  const w = new SshWriter();
  for (const f of fn) f(w);
  return w.toBuffer();
}

describe('Mux Response Decoding', () => {
  describe('hello', () => {
    it('decodes hello response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_MSG_HELLO),
        w => w.writeUint32(SSHMUX_VER),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({type: 'hello', version: SSHMUX_VER});
    });
  });

  describe('alive', () => {
    it('decodes alive response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_ALIVE),
        w => w.writeUint32(42),
        w => w.writeUint32(1234),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({
        type: 'alive',
        responseId: 42,
        serverPid: 1234,
      });
    });
  });

  describe('ok', () => {
    it('decodes ok response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_OK),
        w => w.writeUint32(7),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({type: 'ok', responseId: 7});
    });
  });

  describe('failure', () => {
    it('decodes failure response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_FAILURE),
        w => w.writeUint32(3),
        w => w.writeString('something went wrong'),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({
        type: 'failure',
        responseId: 3,
        reason: 'something went wrong',
      });
    });
  });

  describe('permissionDenied', () => {
    it('decodes permission denied response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_PERMISSION_DENIED),
        w => w.writeUint32(5),
        w => w.writeString('not allowed'),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({
        type: 'permissionDenied',
        responseId: 5,
        reason: 'not allowed',
      });
    });
  });

  describe('sessionOpened', () => {
    it('decodes session opened response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_SESSION_OPENED),
        w => w.writeUint32(1),
        w => w.writeUint32(100),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({
        type: 'sessionOpened',
        responseId: 1,
        sessionId: 100,
      });
    });
  });

  describe('exitMessage', () => {
    it('decodes exit message response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_EXIT_MESSAGE),
        w => w.writeUint32(100),
        w => w.writeUint32(0),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({
        type: 'exitMessage',
        sessionId: 100,
        exitValue: 0,
      });
    });
  });

  describe('ttyAllocFail', () => {
    it('decodes tty alloc fail response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_TTY_ALLOC_FAIL),
        w => w.writeUint32(50),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({type: 'ttyAllocFail', sessionId: 50});
    });
  });

  describe('remotePort', () => {
    it('decodes remote port response', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_REMOTE_PORT),
        w => w.writeUint32(2),
        w => w.writeUint32(8080),
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({
        type: 'remotePort',
        responseId: 2,
        remotePort: 8080,
      });
    });
  });

  describe('unknown type', () => {
    it('throws on unknown response type', () => {
      const body = makePacket(w => w.writeUint32(0xdeadbeef));
      expect(() => decodeResponse(body)).toThrow(SshReadError);
    });
  });

  describe('trailing bytes', () => {
    it('ignores trailing bytes for forward compatibility', () => {
      const body = makePacket(
        w => w.writeUint32(MUX_S_OK),
        w => w.writeUint32(1),
        w => w.writeUint32(0xdeadbeef), // trailing data
      );
      const resp = decodeResponse(body);
      expect(resp).toEqual({type: 'ok', responseId: 1});
    });
  });
});
