import {describe, it, expect} from 'vitest';
import {SshReader, SshReadError} from '../../src/ssh-format/ssh-reader.js';
import {SshWriter} from '../../src/ssh-format/ssh-writer.js';

describe('SshReader', () => {
  describe('integers', () => {
    it('reads u8', () => {
      const r = new SshReader(Buffer.from([0x12]));
      expect(r.readUint8()).toBe(0x12);
    });

    it('reads u32', () => {
      const r = new SshReader(Buffer.from([0x12, 0x34, 0x56, 0x78]));
      expect(r.readUint32()).toBe(0x12345678);
    });

    it('reads u64', () => {
      const r = new SshReader(
        Buffer.from([0x12, 0x34, 0x56, 0x78, 0x87, 0x65, 0x43, 0x21]),
      );
      expect(r.readUint64()).toBe(0x1234567887654321n);
    });
  });

  describe('boolean', () => {
    it('reads true', () => {
      const r = new SshReader(Buffer.from([0, 0, 0, 1]));
      expect(r.readBool()).toBe(true);
    });

    it('reads false', () => {
      const r = new SshReader(Buffer.from([0, 0, 0, 0]));
      expect(r.readBool()).toBe(false);
    });

    it('throws on invalid bool encoding', () => {
      const r = new SshReader(Buffer.from([0, 0, 0, 2]));
      expect(() => r.readBool()).toThrow(SshReadError);
    });
  });

  describe('string', () => {
    it('reads a length-prefixed string', () => {
      // "Hello, world!" = 13 bytes
      const data = Buffer.alloc(4 + 13);
      data.writeUInt32BE(13, 0);
      data.write('Hello, world!', 4, 'utf-8');
      const r = new SshReader(data);
      expect(r.readString()).toBe('Hello, world!');
    });
  });

  describe('bytes', () => {
    it('reads length-prefixed bytes', () => {
      const data = Buffer.alloc(4 + 4);
      data.writeUInt32BE(4, 0);
      data[4] = 0x00;
      data[5] = 0x01;
      data[6] = 0x10;
      data[7] = 0x78;
      const r = new SshReader(data);
      const bytes = r.readBytes();
      expect([...bytes]).toEqual([0x00, 0x01, 0x10, 0x78]);
    });
  });

  describe('char', () => {
    it('reads a char as u32 codepoint', () => {
      const r = new SshReader(Buffer.from([0, 0, 0, 65]));
      expect(r.readChar()).toBe('A');
    });
  });

  describe('EOF errors', () => {
    it('throws on empty buffer for u8', () => {
      const r = new SshReader(Buffer.alloc(0));
      expect(() => r.readUint8()).toThrow(SshReadError);
    });

    it('throws on truncated string', () => {
      // String header says 13 bytes, but only 5 bytes of content
      const data = Buffer.alloc(4 + 5);
      data.writeUInt32BE(13, 0);
      data.write('Hello', 4, 'utf-8');
      const r = new SshReader(data);
      expect(() => r.readString()).toThrow(SshReadError);
    });
  });

  describe('remaining', () => {
    it('tracks remaining bytes', () => {
      const r = new SshReader(Buffer.alloc(10));
      expect(r.remaining).toBe(10);
      r.readUint8();
      expect(r.remaining).toBe(9);
      expect(r.hasRemaining).toBe(true);
    });

    it('hasRemaining returns false when exhausted', () => {
      const r = new SshReader(Buffer.from([0x42]));
      r.readUint8();
      expect(r.hasRemaining).toBe(false);
    });
  });
});

describe('SshWriter/SshReader roundtrips', () => {
  it('roundtrips u8', () => {
    const w = new SshWriter();
    w.writeUint8(0x12);
    const r = new SshReader(w.toBuffer());
    expect(r.readUint8()).toBe(0x12);
  });

  it('roundtrips u32', () => {
    const w = new SshWriter();
    w.writeUint32(0x12345678);
    const r = new SshReader(w.toBuffer());
    expect(r.readUint32()).toBe(0x12345678);
  });

  it('roundtrips u64', () => {
    const w = new SshWriter();
    w.writeUint64(0x1234567887654321n);
    const r = new SshReader(w.toBuffer());
    expect(r.readUint64()).toBe(0x1234567887654321n);
  });

  it('roundtrips bool', () => {
    const w = new SshWriter();
    w.writeBool(true);
    w.writeBool(false);
    const r = new SshReader(w.toBuffer());
    expect(r.readBool()).toBe(true);
    expect(r.readBool()).toBe(false);
  });

  it('roundtrips string', () => {
    const w = new SshWriter();
    w.writeString('Hello, world!');
    const r = new SshReader(w.toBuffer());
    expect(r.readString()).toBe('Hello, world!');
  });

  it('roundtrips bytes', () => {
    const data = Buffer.from([0x00, 0x01, 0x10, 0x78]);
    const w = new SshWriter();
    w.writeBytes(data);
    const r = new SshReader(w.toBuffer());
    expect([...r.readBytes()]).toEqual([...data]);
  });

  it('roundtrips a struct-like sequence of fields', () => {
    const w = new SshWriter();
    w.writeUint32(42);
    w.writeString('test');
    w.writeBool(true);
    w.writeUint64(9999n);

    const r = new SshReader(w.toBuffer());
    expect(r.readUint32()).toBe(42);
    expect(r.readString()).toBe('test');
    expect(r.readBool()).toBe(true);
    expect(r.readUint64()).toBe(9999n);
    expect(r.hasRemaining).toBe(false);
  });
});
