import '@shigen/polyfill-symbol-dispose';
import net from 'node:net';
import {
  encodeHello,
  encodeAliveCheck,
  encodeNewSession,
  encodeOpenFwd,
  encodeCloseFwd,
  encodeOpenDynamicFwd,
  encodeStopListening,
  encodeProxy,
} from './request.js';
import {decodeResponse, type MuxResponse} from './response.js';
import {SSHMUX_VER} from './constants.js';
import {
  MuxError,
  MuxUnsupportedProtocolError,
  MuxPermissionDeniedError,
  MuxRequestFailureError,
  MuxUnmatchedRequestIdError,
  MuxInvalidResponseError,
} from './errors.js';
import {ForwardType, type SessionOptions, type Socket} from './types.js';
import {EstablishedSession} from './session.js';
import {sendFds} from '../native/fd-passing.js';

const muxRegistry = new FinalizationRegistry((socket: net.Socket) => {
  if (!socket.destroyed) {
    socket.destroy();
  }
});

/**
 * MuxConnection manages a connection to an OpenSSH ControlMaster
 * multiplexing socket.
 */
export class MuxConnection {
  private socket: net.Socket;
  private readBuffer: Buffer;
  private requestId: number;
  private consumed: boolean;

  private constructor(socket: net.Socket) {
    this.socket = socket;
    this.readBuffer = Buffer.alloc(0);
    this.requestId = 0;
    this.consumed = false;

    muxRegistry.register(this, socket, this);
  }

  /**
   * Connect to an OpenSSH ControlMaster at the given socket path and
   * perform the MUX_MSG_HELLO handshake.
   */
  static async connect(path: string): Promise<MuxConnection> {
    const socket = await new Promise<net.Socket>((resolve, reject) => {
      const sock = net.createConnection(path, () => resolve(sock));
      sock.on('error', reject);
    });

    const conn = new MuxConnection(socket);
    await conn.exchangeHello();
    return conn;
  }

  /**
   * Close the connection and destroy the underlying socket.
   */
  async close(): Promise<void> {
    muxRegistry.unregister(this);
    if (!this.socket.destroyed) {
      this.socket.destroy();
    }
  }

  private getRequestId(): number {
    const id = this.requestId;
    this.requestId = (this.requestId + 1) >>> 0; // wrapping u32
    return id;
  }

  private static checkResponseId(requestId: number, responseId: number): void {
    if (requestId !== responseId) {
      throw new MuxUnmatchedRequestIdError();
    }
  }

  private writePacket(data: Buffer): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.socket.write(data, err => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  /**
   * Read a single framed packet from the socket.
   * Accumulates data until a complete packet (4-byte header + body) is available.
   */
  /* internal */ async readPacket(): Promise<Buffer> {
    // Helper: wait for more data from the socket
    const waitForData = (): Promise<Buffer> => {
      return new Promise((resolve, reject) => {
        const onData = (chunk: Buffer) => {
          cleanup();
          resolve(chunk);
        };
        const onError = (err: Error) => {
          cleanup();
          reject(err);
        };
        const onEnd = () => {
          cleanup();
          reject(new MuxError('Connection closed unexpectedly'));
        };
        const cleanup = () => {
          this.socket.removeListener('data', onData);
          this.socket.removeListener('error', onError);
          this.socket.removeListener('end', onEnd);
        };
        this.socket.once('data', onData);
        this.socket.once('error', onError);
        this.socket.once('end', onEnd);
      });
    };

    // Read until we have at least 4 bytes for the header
    while (this.readBuffer.length < 4) {
      const chunk = await waitForData();
      this.readBuffer = Buffer.concat([this.readBuffer, chunk]);
    }

    // Parse the packet length
    const packetLen = this.readBuffer.readUInt32BE(0);
    const totalLen = 4 + packetLen;

    // Read until we have the full packet
    while (this.readBuffer.length < totalLen) {
      const chunk = await waitForData();
      this.readBuffer = Buffer.concat([this.readBuffer, chunk]);
    }

    // Extract the packet body
    const body = Buffer.from(this.readBuffer.subarray(4, totalLen));

    // Remove the consumed packet from the buffer
    this.readBuffer = Buffer.from(this.readBuffer.subarray(totalLen));

    return body;
  }

  private async readResponse(): Promise<MuxResponse> {
    const body = await this.readPacket();
    return decodeResponse(body);
  }

  private async exchangeHello(): Promise<void> {
    await this.writePacket(encodeHello());

    const response = await this.readResponse();
    if (response.type !== 'hello') {
      throw new MuxInvalidResponseError('Hello message', response.type);
    }
    if (response.version !== SSHMUX_VER) {
      throw new MuxUnsupportedProtocolError();
    }
  }

  private assertNotConsumed(): void {
    if (this.consumed) {
      throw new MuxError(
        'Connection has been consumed by a session. Create a new connection.',
      );
    }
  }

  /**
   * Send a ping to the server and return the PID of the ssh mux server.
   */
  async sendAliveCheck(): Promise<number> {
    this.assertNotConsumed();

    const requestId = this.getRequestId();
    await this.writePacket(encodeAliveCheck(requestId));

    const response = await this.readResponse();
    if (response.type !== 'alive') {
      throw new MuxInvalidResponseError('Alive', response.type);
    }
    MuxConnection.checkResponseId(requestId, response.responseId);
    return response.serverPid;
  }

  /**
   * Open a new multiplexed session in passenger mode.
   * Sends stdin/stdout/stderr file descriptors to the server.
   *
   * Consumes the connection — no further requests can be made on this connection.
   *
   * @param options - Session configuration
   * @param fds - Array of 3 raw file descriptors [stdin, stdout, stderr]
   */
  async openNewSession(
    options: SessionOptions,
    fds: [number, number, number],
  ): Promise<EstablishedSession> {
    this.assertNotConsumed();

    const requestId = this.getRequestId();
    await this.writePacket(encodeNewSession(requestId, options));

    // Send each fd individually
    await sendFds(this.socket, fds);

    const response = await this.readResponse();
    switch (response.type) {
      case 'sessionOpened':
        MuxConnection.checkResponseId(requestId, response.responseId);
        // Socket ownership transfers to EstablishedSession
        muxRegistry.unregister(this);
        this.consumed = true;
        return new EstablishedSession(this, response.sessionId);

      case 'permissionDenied':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxPermissionDeniedError(response.reason);

      case 'failure':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxRequestFailureError(response.reason);

      default:
        throw new MuxInvalidResponseError(
          'SessionOpened, PermissionDenied or Failure',
          response.type,
        );
    }
  }

  /**
   * Convenience method to open an SFTP subsystem session.
   */
  async sftp(fds: [number, number, number]): Promise<EstablishedSession> {
    return this.openNewSession(
      {
        cmd: 'sftp',
        subsystem: true,
        term: '',
      },
      fds,
    );
  }

  /**
   * Request local or remote port forwarding.
   */
  async requestPortForward(
    forwardType: ForwardType,
    listenSocket: Socket,
    connectSocket: Socket,
  ): Promise<void> {
    this.assertNotConsumed();

    const requestId = this.getRequestId();
    await this.writePacket(
      encodeOpenFwd(requestId, forwardType, listenSocket, connectSocket),
    );

    const response = await this.readResponse();
    switch (response.type) {
      case 'ok':
        MuxConnection.checkResponseId(requestId, response.responseId);
        return;

      case 'permissionDenied':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxPermissionDeniedError(response.reason);

      case 'failure':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxRequestFailureError(response.reason);

      default:
        throw new MuxInvalidResponseError(
          'Ok, PermissionDenied or Failure',
          response.type,
        );
    }
  }

  /**
   * Close a previously established port forward.
   */
  async closePortForward(
    forwardType: ForwardType,
    listenSocket: Socket,
    connectSocket: Socket,
  ): Promise<void> {
    this.assertNotConsumed();

    const requestId = this.getRequestId();
    await this.writePacket(
      encodeCloseFwd(requestId, forwardType, listenSocket, connectSocket),
    );

    const response = await this.readResponse();
    switch (response.type) {
      case 'ok':
        MuxConnection.checkResponseId(requestId, response.responseId);
        return;

      case 'permissionDenied':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxPermissionDeniedError(response.reason);

      case 'failure':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxRequestFailureError(response.reason);

      default:
        throw new MuxInvalidResponseError(
          'Ok, PermissionDenied or Failure',
          response.type,
        );
    }
  }

  /**
   * Request dynamic forwarding. Returns the allocated remote port.
   */
  async requestDynamicForward(listenSocket: Socket): Promise<number> {
    this.assertNotConsumed();

    const requestId = this.getRequestId();
    await this.writePacket(encodeOpenDynamicFwd(requestId, listenSocket));

    const response = await this.readResponse();
    switch (response.type) {
      case 'remotePort':
        MuxConnection.checkResponseId(requestId, response.responseId);
        return response.remotePort;

      case 'permissionDenied':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxPermissionDeniedError(response.reason);

      case 'failure':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxRequestFailureError(response.reason);

      default:
        throw new MuxInvalidResponseError(
          'RemotePort, PermissionDenied or Failure',
          response.type,
        );
    }
  }

  /**
   * Request the master to stop accepting new multiplexing requests.
   */
  async requestStopListening(): Promise<void> {
    this.assertNotConsumed();

    const requestId = this.getRequestId();
    await this.writePacket(encodeStopListening(requestId));

    const response = await this.readResponse();
    switch (response.type) {
      case 'ok':
        MuxConnection.checkResponseId(requestId, response.responseId);
        return;

      case 'permissionDenied':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxPermissionDeniedError(response.reason);

      case 'failure':
        MuxConnection.checkResponseId(requestId, response.responseId);
        throw new MuxRequestFailureError(response.reason);

      default:
        throw new MuxInvalidResponseError(
          'Ok, PermissionDenied or Failure',
          response.type,
        );
    }
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  /**
   * Enter proxy mode. Sends MUX_C_PROXY and returns the underlying socket
   * for the proxy client to use.
   *
   * Consumes the connection.
   */
  async enterProxyMode(): Promise<net.Socket> {
    this.assertNotConsumed();

    const requestId = this.getRequestId();
    await this.writePacket(encodeProxy(requestId));

    // In proxy mode, the server responds with MUX_S_PROXY (which shares
    // the same constant value as MUX_S_ALIVE = 0x80000005).
    // After this, the socket switches to SSH channel protocol.
    const response = await this.readResponse();
    if (response.type !== 'alive') {
      // MUX_S_PROXY has the same type code as MUX_S_ALIVE
      throw new MuxInvalidResponseError('Proxy confirmation', response.type);
    }

    // Socket ownership transfers to caller
    muxRegistry.unregister(this);
    this.consumed = true;

    // Return the socket with any unread buffered data pushed back
    if (this.readBuffer.length > 0) {
      this.socket.unshift(this.readBuffer);
      this.readBuffer = Buffer.alloc(0);
    }

    return this.socket;
  }
}
