import '@shigen/polyfill-symbol-dispose';
import net from 'node:net';
import {MuxConnection} from '../mux/connection.js';
import {Channel} from './channel.js';
import {
  DEFAULT_WINDOW_SIZE,
  DEFAULT_MAX_PACKET_SIZE,
  SSH_EXTENDED_DATA_STDERR,
} from './constants.js';
import {encodeChannelOpen} from './request.js';
import {decodeProxyResponse} from './response.js';
import {ProxyError, ChannelOpenFailureError} from './errors.js';
import type {ChannelResponse} from './types.js';

interface ChannelData {
  channel: Channel;
  /** Promise resolvers for pending operations */
  openResolve?: (channel: Channel) => void;
  openReject?: (err: Error) => void;
  requestResolve?: () => void;
  requestReject?: (err: Error) => void;
}

const proxyRegistry = new FinalizationRegistry((socket: net.Socket) => {
  if (!socket.destroyed) {
    socket.destroy();
  }
});

/**
 * ProxyClient manages SSH channels over a proxy-mode mux connection.
 *
 * After entering proxy mode via MuxConnection.enterProxyMode(), this client
 * handles the SSH channel protocol: opening channels, routing data, and
 * managing flow control.
 */
export class ProxyClient {
  private socket: net.Socket;
  private channels: Map<number, ChannelData> = new Map();
  private nextChannelId: number = 0;
  private readBuffer: Buffer = Buffer.alloc(0);
  private closed: boolean = false;
  private readLoopPromise: Promise<void>;

  private constructor(socket: net.Socket) {
    this.socket = socket;
    this.readLoopPromise = this.startReadLoop();

    proxyRegistry.register(this, socket, this);
  }

  /**
   * Create a ProxyClient from an existing MuxConnection by entering proxy mode.
   */
  static async create(connection: MuxConnection): Promise<ProxyClient> {
    const socket = await connection.enterProxyMode();
    return new ProxyClient(socket);
  }

  /**
   * Open a new SSH session channel.
   */
  async openChannel(channelType: string = 'session'): Promise<Channel> {
    if (this.closed) throw new ProxyError('ProxyClient is closed');

    const localId = this.nextChannelId++;
    const packet = encodeChannelOpen(
      localId,
      DEFAULT_WINDOW_SIZE,
      DEFAULT_MAX_PACKET_SIZE,
      channelType,
    );

    return new Promise<Channel>((resolve, reject) => {
      // Create a placeholder channel data entry; the channel itself is
      // created in the read loop upon receiving OpenConfirmation
      this.channels.set(localId, {
        channel: null as unknown as Channel, // Will be set on confirmation
        openResolve: resolve,
        openReject: reject,
      });

      this.writeToSocket(packet);
    });
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  /**
   * Close the proxy client and all channels.
   */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;

    proxyRegistry.unregister(this);

    // Close all open channels
    for (const [, data] of this.channels) {
      if (data.channel) {
        await data.channel.close();
      }
    }

    this.socket.end();

    try {
      await this.readLoopPromise;
    } catch {
      // Ignore errors during shutdown
    }
  }

  private writeToSocket(data: Buffer): void {
    this.socket.write(data);
  }

  private startReadLoop(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const onData = (chunk: Buffer) => {
        this.readBuffer = Buffer.concat([this.readBuffer, chunk]);
        this.processReadBuffer();
      };

      const onError = (err: Error) => {
        cleanup();
        // Notify all pending channel opens
        for (const [, data] of this.channels) {
          data.openReject?.(err);
        }
        reject(err);
      };

      const onEnd = () => {
        cleanup();
        // Mark all channels as EOF
        for (const [, data] of this.channels) {
          if (data.channel) {
            data.channel.markEof();
          }
        }
        resolve();
      };

      const cleanup = () => {
        this.socket.removeListener('data', onData);
        this.socket.removeListener('error', onError);
        this.socket.removeListener('end', onEnd);
      };

      this.socket.on('data', onData);
      this.socket.on('error', onError);
      this.socket.on('end', onEnd);
    });
  }

  private processReadBuffer(): void {
    while (this.readBuffer.length >= 4) {
      // Read packet length
      const packetLen = this.readBuffer.readUInt32BE(0);
      const totalLen = 4 + packetLen;

      if (this.readBuffer.length < totalLen) {
        break; // Wait for more data
      }

      // Extract the full packet
      const packet = Buffer.from(this.readBuffer.subarray(0, totalLen));
      this.readBuffer = Buffer.from(this.readBuffer.subarray(totalLen));

      try {
        const response = decodeProxyResponse(packet);
        this.handleResponse(response);
      } catch (err: unknown) {
        // Log error but don't crash the read loop
        if (err instanceof Error) {
          // Propagate to any waiting channel opens
          for (const [, data] of this.channels) {
            data.openReject?.(err);
          }
        }
      }
    }
  }

  private handleResponse(
    response: ReturnType<typeof decodeProxyResponse>,
  ): void {
    switch (response.type) {
      case 'globalRequestSuccess':
      case 'globalRequestFailure':
        // Global requests not actively used in channel management
        break;

      case 'openChannelRequest':
        // Incoming channel open requests from sshd (not typically handled)
        break;

      case 'channelResponse':
        this.handleChannelResponse(
          response.recipientChannel,
          response.response,
        );
        break;
    }
  }

  private handleChannelResponse(
    recipientChannel: number,
    response: ChannelResponse,
  ): void {
    const channelData = this.channels.get(recipientChannel);
    if (!channelData) {
      // Unknown channel — ignore
      return;
    }

    switch (response.type) {
      case 'openConfirmation': {
        const writeFn = (data: Buffer) => this.writeToSocket(data);
        const channel = new Channel(
          recipientChannel,
          response.confirmation,
          writeFn,
        );

        // Connect stdout/stderr back to channel for window adjust
        channel.stdout._setChannel(channel);
        channel.stderr._setChannel(channel);

        channelData.channel = channel;
        channelData.openResolve?.(channel);
        channelData.openResolve = undefined;
        channelData.openReject = undefined;
        break;
      }

      case 'openFailure': {
        const err = new ChannelOpenFailureError(
          response.failure.errorCode,
          response.failure.message,
        );
        channelData.openReject?.(err);
        channelData.openResolve = undefined;
        channelData.openReject = undefined;
        this.channels.delete(recipientChannel);
        break;
      }

      case 'windowAdjust':
        channelData.channel?.addWindowSize(response.bytesToAdd);
        break;

      case 'data':
        channelData.channel?.pushStdoutData(response.data);
        break;

      case 'extendedData':
        if (response.dataType === SSH_EXTENDED_DATA_STDERR) {
          channelData.channel?.pushStderrData(response.data);
        }
        break;

      case 'eof':
        channelData.channel?.markEof();
        break;

      case 'close':
        channelData.channel?.markClosed();
        this.channels.delete(recipientChannel);
        break;

      case 'requestSuccess':
        channelData.requestResolve?.();
        channelData.requestResolve = undefined;
        channelData.requestReject = undefined;
        break;

      case 'requestFailure':
        channelData.requestReject?.(new ProxyError('Channel request failed'));
        channelData.requestResolve = undefined;
        channelData.requestReject = undefined;
        break;

      case 'request':
        // Incoming channel requests (exit-status, exit-signal, etc.)
        // These are informational; we don't need to handle them for basic usage
        break;
    }
  }
}
