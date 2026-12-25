export interface FreighterNetworkDetails {
  network: string;
  networkUrl: string;
  networkPassphrase: string;
  sorobanRpcUrl?: string;
}

export interface SignTransactionOptions {
  network?: string;
  networkPassphrase?: string;
  accountToSign?: string;
}

export type SignRequestKind = 'transaction' | 'blob' | 'authEntry';

export interface CustomSigner {
  signTransaction?: (xdr: string, opts?: SignTransactionOptions) => Promise<string> | string;
  signBlob?: (blob: string) => Promise<string> | string;
  signAuthEntry?: (entryXdr: string) => Promise<string> | string;
}

export interface ProviderState {
  publicKey: string;
  network: string;
  networkDetails: FreighterNetworkDetails;
}

export interface ProviderLogEntry {
  id: string;
  timestamp: string;
  method: string;
  params?: unknown;
  result?: unknown;
  error?: string;
}

export interface SoroCrewProviderOptions {
  initialPublicKey?: string;
  initialNetworkDetails?: FreighterNetworkDetails;
  requestTimeoutMs?: number;
  signer?: CustomSigner | null;
  targetOrigin?: string;
}

export type StudioToProviderMessage =
  | {
      source: 'sorocrew-studio';
      type: 'INIT_STATE';
      payload: {
        publicKey: string;
        name: string;
        details: FreighterNetworkDetails;
      };
    }
  | {
      source: 'sorocrew-studio';
      type: 'NETWORK_CHANGE';
      payload: {
        name: string;
        details: FreighterNetworkDetails;
      };
    }
  | {
      source: 'sorocrew-studio';
      type: 'ACCOUNT_CHANGE';
      payload: {
        publicKey: string;
      };
    }
  | {
      source: 'sorocrew-studio';
      type: 'SIGN_RESPONSE';
      requestId: string;
      payload: {
        signed?: string;
        error?: string;
      };
    };

export type ProviderToStudioMessage =
  | {
      source: 'sorocrew-provider';
      type: 'PROVIDER_READY';
      payload: {
        version: string;
      };
    }
  | {
      source: 'sorocrew-provider';
      type: 'PROVIDER_LOG';
      payload: ProviderLogEntry;
    }
  | {
      source: 'sorocrew-provider';
      type: 'SIGN_REQUEST';
      requestId: string;
      payload: {
        kind: SignRequestKind;
        data: string;
        opts?: SignTransactionOptions;
      };
    };

export interface SoroCrewProviderApi {
  isConnected: () => Promise<boolean>;
  getPublicKey: () => Promise<string>;
  getNetwork: () => Promise<string>;
  getNetworkDetails: () => Promise<FreighterNetworkDetails>;
  signTransaction: (xdr: string, opts?: SignTransactionOptions) => Promise<string>;
  signBlob: (blob: string) => Promise<string>;
  signAuthEntry: (entryXdr: string) => Promise<string>;
  on: (event: string, callback: (...args: any[]) => void) => void;
  off: (event: string, callback: (...args: any[]) => void) => void;
}

declare global {
  interface Window {
    sorocrew?: SoroCrewProviderApi;
    freighter?: SoroCrewProviderApi;
    stellar?: {
      freighter: SoroCrewProviderApi;
    };
  }
}
