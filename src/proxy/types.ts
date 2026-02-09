export interface OpenConfirmation {
  senderChannel: number;
  initWindowSize: number;
  maxPacketSize: number;
}

export interface OpenFailure {
  errorCode: number;
  message: string;
  language: string;
}

export type ChannelResponse =
  | {type: 'openConfirmation'; confirmation: OpenConfirmation}
  | {type: 'openFailure'; failure: OpenFailure}
  | {type: 'windowAdjust'; bytesToAdd: number}
  | {type: 'data'; data: Buffer}
  | {type: 'extendedData'; dataType: number; data: Buffer}
  | {type: 'eof'}
  | {type: 'close'}
  | {type: 'requestSuccess'}
  | {type: 'requestFailure'}
  | {type: 'request'; requestType: string; wantReply: boolean; data: Buffer};

export type ProxyResponse =
  | {type: 'globalRequestSuccess'}
  | {type: 'globalRequestFailure'}
  | {
      type: 'channelResponse';
      recipientChannel: number;
      response: ChannelResponse;
    }
  | {type: 'openChannelRequest'};
