import {describe, it, expect} from 'vitest';
import {SshWriter} from '../../src/ssh-format/ssh-writer.js';

describe('SshWriter', () => {
  describe('integers', () => {
    it('serializes u8', () => {
      const w = new SshWriter();
      w.writeUint8(0x12);
      const framed = w.toFramedBuffer();
      expect([...framed]).toEqual([0, 0, 0, 1, 0x12]);
    });

    it('serializes u32', () => {
      const w = new SshWriter();
      w.writeUint32(0x12345678);
      const framed = w.toFramedBuffer();
      expect([...framed]).toEqual([0, 0, 0, 4, 0x12, 0x34, 0x56, 0x78]);
    });

    it('serializes u64', () => {
      const w = new SshWriter();
      w.writeUint64(0x1234567887654321n);
      const framed = w.toFramedBuffer();
      expect([...framed]).toEqual([
        0, 0, 0, 8, 0x12, 0x34, 0x56, 0x78, 0x87, 0x65, 0x43, 0x21,
      ]);
    });
  });

  describe('boolean', () => {
    it('serializes true as u32(1)', () => {
      const w = new SshWriter();
      w.writeBool(true);
      const framed = w.toFramedBuffer();
      expect([...framed]).toEqual([0, 0, 0, 4, 0, 0, 0, 1]);
    });

    it('serializes false as u32(0)', () => {
      const w = new SshWriter();
      w.writeBool(false);
      const framed = w.toFramedBuffer();
      expect([...framed]).toEqual([0, 0, 0, 4, 0, 0, 0, 0]);
    });
  });

  describe('string', () => {
    it('serializes a string with length prefix', () => {
      const w = new SshWriter();
      w.writeString('Hello, world!');
      const framed = w.toFramedBuffer();

      const payloadLen = framed.length - 4;
      expect(framed.readUInt32BE(0)).toBe(payloadLen);

      // String length in payload
      expect(framed.readUInt32BE(4)).toBe(13); // "Hello, world!".length
      expect(framed.subarray(8).toString('utf-8')).toBe('Hello, world!');
    });

    it('strips null bytes from strings', () => {
      const w = new SshWriter();
      w.writeString('\0Hello, world!');
      const framed = w.toFramedBuffer();

      const payloadLen = framed.length - 4;
      expect(framed.readUInt32BE(0)).toBe(payloadLen);

      // Length should be 13, not 14 (null byte stripped)
      expect(framed.readUInt32BE(4)).toBe(13);
      expect(framed.subarray(8).toString('utf-8')).toBe('Hello, world!');
    });
  });

  describe('tuple-like encoding', () => {
    it('serializes sequential values (u8 + u16s)', () => {
      const w = new SshWriter();
      w.writeUint8(0x00);
      // u16 is serialized as 2 bytes big-endian in Rust
      // But the SSH wire format only has u8/u32/u64, so u16 is 2 bytes BE
      const buf = Buffer.alloc(2);
      buf.writeUInt16BE(0x0100, 0);
      w.writeRawBytes(buf);
      const buf2 = Buffer.alloc(2);
      buf2.writeUInt16BE(0x1034, 0);
      w.writeRawBytes(buf2);
      const buf3 = Buffer.alloc(2);
      buf3.writeUInt16BE(0x7812, 0);
      w.writeRawBytes(buf3);

      const framed = w.toFramedBuffer();
      expect([...framed]).toEqual([
        0, 0, 0, 7, 0x00, 0x01, 0x00, 0x10, 0x34, 0x78, 0x12,
      ]);
    });
  });

  describe('bytes', () => {
    it('serializes byte arrays with length prefix', () => {
      const w = new SshWriter();
      w.writeBytes(Buffer.from([0x00, 0x01, 0x10, 0x78]));
      const framed = w.toFramedBuffer();
      expect([...framed]).toEqual([
        0, 0, 0, 8, 0, 0, 0, 4, 0x00, 0x01, 0x10, 0x78,
      ]);
    });
  });

  describe('char', () => {
    it('serializes char as u32 codepoint', () => {
      const w = new SshWriter();
      w.writeChar('A');
      const framed = w.toFramedBuffer();
      expect([...framed]).toEqual([0, 0, 0, 4, 0, 0, 0, 65]);
    });
  });

  describe('reset', () => {
    it('resets the writer', () => {
      const w = new SshWriter();
      w.writeUint32(42);
      w.reset();
      expect(w.length).toBe(0);
      expect(w.toBuffer().length).toBe(0);
    });
  });

  describe('toFramedBuffer', () => {
    it('prepends 4-byte BE length header', () => {
      const w = new SshWriter();
      w.writeUint32(0x12345678);
      const framed = w.toFramedBuffer();
      // Frame header = length of payload (4 bytes)
      expect(framed.readUInt32BE(0)).toBe(4);
      // Payload
      expect(framed.readUInt32BE(4)).toBe(0x12345678);
    });
  });
});
