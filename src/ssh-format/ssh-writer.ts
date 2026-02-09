const INITIAL_CAPACITY = 64;

export class SshWriter {
  private buf: Buffer;
  private offset: number;

  constructor(capacity: number = INITIAL_CAPACITY) {
    this.buf = Buffer.alloc(capacity);
    this.offset = 0;
  }

  private ensure(bytes: number): void {
    const needed = this.offset + bytes;
    if (needed > this.buf.length) {
      let newSize = this.buf.length * 2;
      while (newSize < needed) newSize *= 2;
      const newBuf = Buffer.alloc(newSize);
      this.buf.copy(newBuf, 0, 0, this.offset);
      this.buf = newBuf;
    }
  }

  writeUint8(v: number): this {
    this.ensure(1);
    this.buf[this.offset++] = v & 0xff;
    return this;
  }

  writeUint32(v: number): this {
    this.ensure(4);
    this.buf.writeUInt32BE(v >>> 0, this.offset);
    this.offset += 4;
    return this;
  }

  writeUint64(v: bigint): this {
    this.ensure(8);
    this.buf.writeBigUInt64BE(v, this.offset);
    this.offset += 8;
    return this;
  }

  writeBool(v: boolean): this {
    return this.writeUint32(v ? 1 : 0);
  }

  writeChar(v: string): this {
    const codepoint = v.codePointAt(0);
    if (codepoint === undefined) {
      throw new Error('Empty string passed to writeChar');
    }
    return this.writeUint32(codepoint);
  }

  writeString(v: string): this {
    // Strip null bytes from string content, matching Rust ssh_format behavior
    const filtered = v.replace(/\0/g, '');
    const strBytes = Buffer.from(filtered, 'utf-8');
    this.writeUint32(strBytes.length);
    this.ensure(strBytes.length);
    strBytes.copy(this.buf, this.offset);
    this.offset += strBytes.length;
    return this;
  }

  writeBytes(v: Buffer): this {
    this.writeUint32(v.length);
    this.ensure(v.length);
    v.copy(this.buf, this.offset);
    this.offset += v.length;
    return this;
  }

  /**
   * Write raw bytes without a length prefix.
   */
  writeRawBytes(v: Buffer): this {
    this.ensure(v.length);
    v.copy(this.buf, this.offset);
    this.offset += v.length;
    return this;
  }

  /**
   * Returns the payload with a 4-byte big-endian length header prepended.
   */
  toFramedBuffer(): Buffer {
    const payload = this.toBuffer();
    const framed = Buffer.alloc(4 + payload.length);
    framed.writeUInt32BE(payload.length, 0);
    payload.copy(framed, 4);
    return framed;
  }

  /**
   * Returns the raw payload buffer (no length header).
   */
  toBuffer(): Buffer {
    return Buffer.from(this.buf.subarray(0, this.offset));
  }

  /**
   * Returns the current payload length (without frame header).
   */
  get length(): number {
    return this.offset;
  }

  reset(): void {
    this.offset = 0;
  }
}
