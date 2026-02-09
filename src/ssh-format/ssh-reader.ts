export class SshReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SshReadError';
  }
}

export class SshReader {
  private buf: Buffer;
  private offset: number;

  constructor(buf: Buffer, offset: number = 0) {
    this.buf = buf;
    this.offset = offset;
  }

  readUint8(): number {
    if (this.offset + 1 > this.buf.length) {
      throw new SshReadError('Unexpected end of data reading uint8');
    }
    return this.buf[this.offset++];
  }

  readUint32(): number {
    if (this.offset + 4 > this.buf.length) {
      throw new SshReadError('Unexpected end of data reading uint32');
    }
    const v = this.buf.readUInt32BE(this.offset);
    this.offset += 4;
    return v;
  }

  readUint64(): bigint {
    if (this.offset + 8 > this.buf.length) {
      throw new SshReadError('Unexpected end of data reading uint64');
    }
    const v = this.buf.readBigUInt64BE(this.offset);
    this.offset += 8;
    return v;
  }

  readBool(): boolean {
    const v = this.readUint32();
    if (v === 1) return true;
    if (v === 0) return false;
    throw new SshReadError(`Invalid bool encoding: ${v}`);
  }

  readChar(): string {
    const codepoint = this.readUint32();
    const ch = String.fromCodePoint(codepoint);
    if (ch === undefined) {
      throw new SshReadError(`Invalid Unicode codepoint: ${codepoint}`);
    }
    return ch;
  }

  readString(): string {
    const len = this.readUint32();
    if (this.offset + len > this.buf.length) {
      throw new SshReadError('Unexpected end of data reading string');
    }
    const s = this.buf.toString('utf-8', this.offset, this.offset + len);
    this.offset += len;
    return s;
  }

  readBytes(): Buffer {
    const len = this.readUint32();
    if (this.offset + len > this.buf.length) {
      throw new SshReadError('Unexpected end of data reading bytes');
    }
    const slice = Buffer.from(
      this.buf.subarray(this.offset, this.offset + len),
    );
    this.offset += len;
    return slice;
  }

  /**
   * Read raw bytes without a length prefix.
   */
  readRawBytes(len: number): Buffer {
    if (this.offset + len > this.buf.length) {
      throw new SshReadError('Unexpected end of data reading raw bytes');
    }
    const slice = Buffer.from(
      this.buf.subarray(this.offset, this.offset + len),
    );
    this.offset += len;
    return slice;
  }

  get remaining(): number {
    return this.buf.length - this.offset;
  }

  get hasRemaining(): boolean {
    return this.offset < this.buf.length;
  }

  get currentOffset(): number {
    return this.offset;
  }
}
