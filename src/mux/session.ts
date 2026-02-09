import '@shigen/polyfill-symbol-dispose';
import type {MuxConnection} from './connection.js';
import {MuxError, MuxUnmatchedSessionIdError} from './errors.js';
import {decodeResponse} from './response.js';
import type {SessionStatus} from './types.js';

const sessionRegistry = new FinalizationRegistry((conn: MuxConnection) => {
  conn.close().catch(() => {});
});

/**
 * Represents an established SSH session via the mux protocol.
 *
 * Once established, the session waits for the remote process to exit.
 * Dropping (GC-ing) this object will cause stdin to close, and
 * stdout/stderr to EOF immediately on the remote side.
 */
export class EstablishedSession {
  private conn: MuxConnection;
  private sessionId: number;

  constructor(conn: MuxConnection, sessionId: number) {
    this.conn = conn;
    this.sessionId = sessionId;

    sessionRegistry.register(this, conn, this);
  }

  private checkSessionId(sessionId: number): void {
    if (this.sessionId !== sessionId) {
      throw new MuxUnmatchedSessionIdError();
    }
  }

  /**
   * Close the session and the underlying connection.
   */
  async close(): Promise<void> {
    sessionRegistry.unregister(this);
    await this.conn.close();
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  /**
   * Wait for the session status to change.
   *
   * Returns when the remote process exits, the server sends TtyAllocFail,
   * or the connection closes without sending an exit message (returns exitValue: null).
   */
  async wait(): Promise<SessionStatus> {
    try {
      // Use the internal readPacket + decodeResponse
      // We access readPacket through the connection's internal API
      const body = await (
        this.conn as unknown as {readPacket(): Promise<Buffer>}
      ).readPacket();

      const response = decodeResponse(body);

      switch (response.type) {
        case 'ttyAllocFail':
          this.checkSessionId(response.sessionId);
          return {type: 'ttyAllocFail'};

        case 'exitMessage':
          this.checkSessionId(response.sessionId);
          return {type: 'exited', exitValue: response.exitValue};

        default:
          throw new MuxError(
            `Unexpected response while waiting for session: ${response.type}`,
          );
      }
    } catch (err: unknown) {
      // If the connection closed without sending an exit message,
      // treat it as an exit with null value (matching Rust behavior)
      if (
        err instanceof MuxError &&
        err.message === 'Connection closed unexpectedly'
      ) {
        return {type: 'exited', exitValue: null};
      }
      // Also handle Node.js socket errors that indicate closed connection
      if (err instanceof Error && 'code' in err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ECONNRESET' || code === 'EPIPE') {
          return {type: 'exited', exitValue: null};
        }
      }
      throw err;
    }
  }
}
