import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {execSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {MuxConnection} from '../../src/mux/connection.js';
import {ForwardType} from '../../src/mux/types.js';

/**
 * Integration tests for MuxConnection.
 *
 * Automatically starts an SSH ControlMaster to localhost.
 * Requires: sshd running on localhost with key-based auth for the current user.
 * Set OPENSSH_MUX_SOCKET to use an existing ControlMaster instead.
 */

let socketPath: string;
let weOwnSocket = false;
let available = false;

beforeAll(async () => {
  // If the user provides an existing socket, use it directly.
  if (process.env.OPENSSH_MUX_SOCKET) {
    socketPath = process.env.OPENSSH_MUX_SOCKET;
    try {
      const conn = await MuxConnection.connect(socketPath);
      await conn.sendAliveCheck();
      available = true;
    } catch {
      console.warn(
        `Skipping integration tests: no SSH ControlMaster at ${socketPath}`,
      );
    }
    return;
  }

  // Otherwise, try to spawn our own ControlMaster.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mux-test-'));
  socketPath = path.join(tmpDir, 'ctl.sock');

  try {
    execSync(
      `ssh -fNMS ${socketPath} -o BatchMode=yes -o StrictHostKeyChecking=accept-new localhost`,
      {timeout: 10_000, stdio: 'ignore'},
    );
    weOwnSocket = true;

    // Wait for the socket file to appear (ssh -f backgrounds quickly).
    for (let i = 0; i < 50; i++) {
      if (fs.existsSync(socketPath)) break;
      await new Promise(r => setTimeout(r, 100));
    }

    const conn = await MuxConnection.connect(socketPath);
    await conn.sendAliveCheck();
    available = true;
  } catch {
    console.warn(
      'Skipping integration tests: could not start SSH ControlMaster to localhost',
    );
    // Clean up the temp dir if we failed.
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

afterAll(() => {
  if (weOwnSocket) {
    try {
      execSync(`ssh -O exit -S ${socketPath} localhost`, {
        timeout: 5_000,
        stdio: 'ignore',
      });
    } catch {
      // Already gone — that's fine.
    }
    // Remove the temp directory.
    const tmpDir = path.dirname(socketPath);
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

describe('MuxConnection integration', () => {
  it('connects and exchanges hello', async () => {
    if (!available) return;
    const conn = await MuxConnection.connect(socketPath);
    expect(conn).toBeDefined();
  });

  it('alive check returns a valid PID', async () => {
    if (!available) return;
    const conn = await MuxConnection.connect(socketPath);
    const pid = await conn.sendAliveCheck();
    expect(pid).toBeGreaterThan(0);
  });

  it('opens a new session and waits for exit', async () => {
    if (!available) return;

    const conn = await MuxConnection.connect(socketPath);

    // Create pipe pairs for stdin and stdout
    const stdinPipe = fs.openSync('/dev/null', 'r');
    const stdoutPipe = fs.openSync('/dev/null', 'w');
    const stderrPipe = fs.openSync('/dev/null', 'w');

    try {
      const session = await conn.openNewSession({cmd: '/usr/bin/true'}, [
        stdinPipe,
        stdoutPipe,
        stderrPipe,
      ]);

      const status = await session.wait();
      expect(status.type).toBe('exited');
      if (status.type === 'exited') {
        expect(status.exitValue).toBe(0);
      }
    } finally {
      fs.closeSync(stdinPipe);
      fs.closeSync(stdoutPipe);
      fs.closeSync(stderrPipe);
    }
  });

  it('port forward setup and teardown', async () => {
    if (!available) return;

    const conn = await MuxConnection.connect(socketPath);

    await conn.requestPortForward(
      ForwardType.Local,
      {type: 'tcp', host: '127.0.0.1', port: 19876},
      {type: 'tcp', host: '127.0.0.1', port: 80},
    );

    await conn.closePortForward(
      ForwardType.Local,
      {type: 'tcp', host: '127.0.0.1', port: 19876},
      {type: 'tcp', host: '127.0.0.1', port: 80},
    );
  });
});
