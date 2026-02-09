export enum ForwardType {
  Local = 1,
  Remote = 2,
}

export type Socket =
  | {type: 'tcp'; host: string; port: number}
  | {type: 'unix'; path: string};

export interface SessionOptions {
  cmd: string;
  tty?: boolean;
  x11Forwarding?: boolean;
  agent?: boolean;
  subsystem?: boolean;
  escapeChar?: number;
  term?: string;
}

export type SessionStatus =
  | {type: 'exited'; exitValue: number | null}
  | {type: 'ttyAllocFail'};
