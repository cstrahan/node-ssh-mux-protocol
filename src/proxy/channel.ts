import {Writable, Readable} from 'node:stream';
import {WindowSize} from './flow-control.js';
import {
  encodeChannelData,
  encodeChannelEof,
  encodeChannelClose,
  encodeExecRequest,
  encodeSubsystemRequest,
  encodeWindowAdjust,
} from './request.js';
import {DEFAULT_WINDOW_SIZE} from './constants.js';
import type {OpenConfirmation} from './types.js';

interface ChannelWriteFn {
  (data: Buffer): void;
}

interface ChannelCleanupData {
  writeFn: ChannelWriteFn;
  remoteId: number;
  closeSent: boolean;
}

const channelRegistry = new FinalizationRegistry((data: ChannelCleanupData) => {
  if (!data.closeSent) {
    try {
      data.writeFn(encodeChannelClose(data.remoteId));
    } catch {
      // best-effort: socket may already be dead
    }
  }
});

/**
 * Represents a single SSH channel in proxy mode.
 */
export class Channel {
  readonly stdin: ChannelInput;
  readonly stdout: ChannelOutput;
  readonly stderr: ChannelOutput;

  /** Our local channel ID (sender_channel) */
  readonly localId: number;
  /** Remote channel ID (sender_channel from OpenConfirmation) */
  private remoteId: number;
  private maxPacketSize: number;
  private senderWindowSize: WindowSize;
  private writeFn: ChannelWriteFn;
  private eofSent: boolean = false;
  private cleanupData: ChannelCleanupData;

  constructor(
    localId: number,
    confirmation: OpenConfirmation,
    writeFn: ChannelWriteFn,
  ) {
    this.localId = localId;
    this.remoteId = confirmation.senderChannel;
    this.maxPacketSize = confirmation.maxPacketSize;
    this.senderWindowSize = new WindowSize(confirmation.initWindowSize);
    this.writeFn = writeFn;

    // Shared mutable state so the finalizer can see if close was already sent
    this.cleanupData = {writeFn, remoteId: this.remoteId, closeSent: false};
    channelRegistry.register(this, this.cleanupData, this);

    this.stdin = new ChannelInput(this);
    this.stdout = new ChannelOutput();
    this.stderr = new ChannelOutput();
  }

  /** Called by the read loop when WINDOW_ADJUST is received */
  addWindowSize(bytesToAdd: number): void {
    this.senderWindowSize.add(bytesToAdd);
  }

  /** Called by the read loop to push data to stdout */
  pushStdoutData(data: Buffer): void {
    this.stdout._pushData(data);
  }

  /** Called by the read loop to push data to stderr */
  pushStderrData(data: Buffer): void {
    this.stderr._pushData(data);
  }

  /** Called by the read loop on EOF */
  markEof(): void {
    this.stdout._markEof();
    this.stderr._markEof();
  }

  /** Called by the read loop on CLOSE */
  markClosed(): void {
    channelRegistry.unregister(this);
    this.cleanupData.closeSent = true;
    this.markEof();
  }

  /**
   * Send window adjust request to the remote side.
   * Called when we've consumed data and want to extend the window.
   */
  sendWindowAdjust(bytesToAdd: number): void {
    this.writeFn(encodeWindowAdjust(this.remoteId, bytesToAdd));
  }

  /**
   * Send data through the channel, respecting flow control.
   */
  async sendData(data: Buffer): Promise<void> {
    let offset = 0;
    while (offset < data.length) {
      // Wait for available window space
      await this.senderWindowSize.waitForAvailable();

      // Fragment to max packet size and available window
      const maxLen = Math.min(
        this.maxPacketSize,
        this.senderWindowSize.current,
        data.length - offset,
      );
      const consumed = this.senderWindowSize.consume(maxLen);
      if (consumed === 0) continue;

      const chunk = data.subarray(offset, offset + consumed);
      this.writeFn(encodeChannelData(this.remoteId, chunk));
      offset += consumed;
    }
  }

  /**
   * Send EOF signal.
   */
  async sendEof(): Promise<void> {
    if (this.eofSent) return;
    this.eofSent = true;
    this.writeFn(encodeChannelEof(this.remoteId));
  }

  /**
   * Close the channel.
   */
  async close(): Promise<void> {
    if (!this.eofSent) await this.sendEof();
    if (this.cleanupData.closeSent) return;
    channelRegistry.unregister(this);
    this.cleanupData.closeSent = true;
    this.writeFn(encodeChannelClose(this.remoteId));
  }

  /**
   * Send "exec" channel request.
   */
  async exec(command: string): Promise<void> {
    this.writeFn(encodeExecRequest(this.remoteId, command));
  }

  /**
   * Send "subsystem" channel request.
   */
  async requestSubsystem(name: string): Promise<void> {
    this.writeFn(encodeSubsystemRequest(this.remoteId, name));
  }
}

/**
 * Writable stream for sending data to a channel's stdin.
 */
export class ChannelInput extends Writable {
  private channel: Channel;

  constructor(channel: Channel) {
    super();
    this.channel = channel;
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.channel
      .sendData(chunk)
      .then(() => callback())
      .catch(callback);
  }

  override _final(callback: (error?: Error | null) => void): void {
    this.channel
      .sendEof()
      .then(() => callback())
      .catch(callback);
  }
}

/**
 * Readable stream for receiving data from a channel's stdout or stderr.
 */
export class ChannelOutput extends Readable {
  private dataQueue: Buffer[] = [];
  private eofReceived: boolean = false;
  private readRequested: boolean = false;
  private _channel: Channel | null = null;
  private consumedBytes: number = 0;

  constructor() {
    super();
  }

  /** Set the associated channel (for sending window adjust) */
  _setChannel(channel: Channel): void {
    this._channel = channel;
  }

  /** Called by the Channel when data arrives from the read loop */
  _pushData(data: Buffer): void {
    if (this.readRequested) {
      this.readRequested = false;
      this.push(data);
      this.consumedBytes += data.length;
      this.maybeAdjustWindow();
    } else {
      this.dataQueue.push(data);
    }
  }

  /** Called when EOF is received */
  _markEof(): void {
    this.eofReceived = true;
    // Flush queued data
    while (this.dataQueue.length > 0) {
      this.push(this.dataQueue.shift()!);
    }
    // Signal end of stream
    this.push(null);
  }

  private maybeAdjustWindow(): void {
    // Send window adjust when we've consumed a significant amount
    if (this._channel && this.consumedBytes >= DEFAULT_WINDOW_SIZE / 2) {
      this._channel.sendWindowAdjust(this.consumedBytes);
      this.consumedBytes = 0;
    }
  }

  override _read(_size: number): void {
    if (this.dataQueue.length > 0) {
      const data = this.dataQueue.shift()!;
      this.push(data);
      this.consumedBytes += data.length;
      this.maybeAdjustWindow();
    } else if (this.eofReceived) {
      this.push(null);
    } else {
      this.readRequested = true;
    }
  }
}
