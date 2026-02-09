import net from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

interface FdPassingAddon {
  sendWithFd(socketFd: number, data: Buffer, fds: number[]): number;
  pollWritable(fd: number): Promise<void>;
  pipe(): [number, number];
  closeFd(fd: number): void;
  openDevNull(): number;
}

let addon: FdPassingAddon | undefined;

// Candidate paths relative to __dirname:
//   From source (src/native/): ../../build/Release/fd_passing.node
//   From dist (dist/):         ../build/Release/fd_passing.node
const ADDON_CANDIDATES = [
  '../../build/Release/fd_passing.node',
  '../build/Release/fd_passing.node',
];

function getAddon(): FdPassingAddon {
  if (addon) return addon;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  for (const rel of ADDON_CANDIDATES) {
    try {
      addon = require(path.resolve(__dirname, rel)) as FdPassingAddon;
      return addon;
    } catch {
      continue;
    }
  }
  throw new Error(
    'Native fd-passing addon not found. Run "npm run build:native" to build it.',
  );
}

function getSocketFd(socket: net.Socket): number {
  // Access the underlying file descriptor from the handle
  const handle = (socket as unknown as {_handle: {fd: number}})._handle;
  if (!handle || handle.fd === -1 || handle.fd === undefined) {
    throw new Error('Cannot get fd from socket: socket may be closed');
  }
  return handle.fd;
}

export function createPipe(): [number, number] {
  return getAddon().pipe();
}

export function closeFd(fd: number): void {
  getAddon().closeFd(fd);
}

export function openDevNull(): number {
  return getAddon().openDevNull();
}

/**
 * Send file descriptors over a Unix domain socket using SCM_RIGHTS.
 * The actual data sent is a single null byte ("\0") for each fd, matching
 * the Rust openssh-mux-client behavior.
 */
export async function sendFds(
  socket: net.Socket,
  fds: number[],
): Promise<void> {
  const binding = getAddon();
  const socketFd = getSocketFd(socket);

  for (const fd of fds) {
    const data = Buffer.from([0]); // Send one null byte per fd

    // Retry loop for EAGAIN
    for (;;) {
      try {
        const sent = binding.sendWithFd(socketFd, data, [fd]);
        if (sent === 1) break;
        if (sent === 0) {
          throw new Error('sendmsg returned 0 bytes sent');
        }
        break;
      } catch (e: unknown) {
        if (e instanceof Error && e.message === 'EAGAIN') {
          // Wait for the socket fd to become writable using poll()
          // on a libuv worker thread (non-blocking to the event loop)
          await binding.pollWritable(socketFd);
          continue;
        }
        throw e;
      }
    }
  }
}
