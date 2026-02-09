export const SSHMUX_VER = 4;

// Client request message types
export const MUX_MSG_HELLO = 0x00000001;
export const MUX_C_NEW_SESSION = 0x10000002;
export const MUX_C_ALIVE_CHECK = 0x10000004;
export const MUX_C_OPEN_FWD = 0x10000006;
export const MUX_C_CLOSE_FWD = 0x10000007;
export const MUX_C_STOP_LISTENING = 0x10000009;
export const MUX_C_PROXY = 0x10000005;

// Server response message types
export const MUX_S_OK = 0x80000001;
export const MUX_S_PERMISSION_DENIED = 0x80000002;
export const MUX_S_FAILURE = 0x80000003;
export const MUX_S_EXIT_MESSAGE = 0x80000004;
export const MUX_S_ALIVE = 0x80000005;
export const MUX_S_SESSION_OPENED = 0x80000006;
export const MUX_S_REMOTE_PORT = 0x80000007;
export const MUX_S_TTY_ALLOC_FAIL = 0x80000008;
export const MUX_S_PROXY = 0x80000005;

// Forward modes
export const MUX_FWD_LOCAL = 1;
export const MUX_FWD_REMOTE = 2;
export const MUX_FWD_DYNAMIC = 3;

// Unix socket port sentinel value (-2 as u32)
export const UNIX_SOCKET_PORT = 0xfffffffe;
