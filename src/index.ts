import {
  CustomSigner,
  FreighterNetworkDetails,
  ProviderLogEntry,
  ProviderState,
  ProviderToStudioMessage,
  SignRequestKind,
  SignTransactionOptions,
  SoroCrewProviderApi,
  SoroCrewProviderOptions,
  StudioToProviderMessage,
} from './types';

export const DEFAULT_PUBLIC_KEY =
  'GDGJJBHLYA4FRD5LHKYUTGKDHG6PG666ZP4YKMGB54XEAVWA3NGJWC5D';

export const DEFAULT_NETWORK_DETAILS: FreighterNetworkDetails = {
  network: 'LOCAL',
  networkUrl: 'http://localhost:8000',
  networkPassphrase: 'Standalone Network ; February 2017',
  sorobanRpcUrl: 'http://localhost:8000/soroban/rpc',
};

const PROVIDER_VERSION = '0.1.0';
const DEFAULT_SIGN_TIMEOUT_MS = 30_000;

interface PendingSignRequest {
  resolve: (signed: string) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function createId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${random}`;
}

export class SoroCrewProvider implements SoroCrewProviderApi {
  private listeners: Map<string, Set<(...args: any[]) => void>> = new Map();
  private pendingSignRequests: Map<string, PendingSignRequest> = new Map();
  private activePublicKey: string;
  private activeNetwork: string;
  private activeNetworkDetails: FreighterNetworkDetails;
  private requestTimeoutMs: number;
  private targetOrigin: string;
  private customSigner: CustomSigner | null;
  private messageHandler?: (event: MessageEvent) => void;

  constructor(options: SoroCrewProviderOptions = {}) {
    this.activePublicKey = options.initialPublicKey ?? DEFAULT_PUBLIC_KEY;
    this.activeNetworkDetails = {
      ...(options.initialNetworkDetails ?? DEFAULT_NETWORK_DETAILS),
    };
    this.activeNetwork = this.activeNetworkDetails.network;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_SIGN_TIMEOUT_MS;
    this.targetOrigin = options.targetOrigin ?? '*';
    this.customSigner = options.signer ?? null;

    this.initPostMessageListener();
    this.announceReady();
  }

  private hasStudioHost(): boolean {
    return typeof window !== 'undefined' && Boolean(window.parent && window.parent !== window);
  }

  private postToStudio(message: ProviderToStudioMessage): boolean {
    if (!this.hasStudioHost()) return false;
    try {
      window.parent.postMessage(message, this.targetOrigin);
      return true;
    } catch {
      return false;
    }
  }

  private announceReady(): void {
    this.postToStudio({
      source: 'sorocrew-provider',
      type: 'PROVIDER_READY',
      payload: { version: PROVIDER_VERSION },
    });
  }

  private emitLog(
    method: string,
    params?: unknown,
    result?: unknown,
    error?: string
  ): void {
    const entry: ProviderLogEntry = {
      id: createId('log'),
      timestamp: new Date().toLocaleTimeString(),
      method,
      ...(params !== undefined ? { params } : {}),
      ...(result !== undefined ? { result } : {}),
      ...(error !== undefined ? { error } : {}),
    };
    this.postToStudio({
      source: 'sorocrew-provider',
      type: 'PROVIDER_LOG',
      payload: entry,
    });
  }

  private initPostMessageListener(): void {
    if (typeof window === 'undefined') return;

    this.messageHandler = (event: MessageEvent) => {
      const data = event.data as StudioToProviderMessage | undefined;
      if (!data || data.source !== 'sorocrew-studio') return;

      if (data.type === 'INIT_STATE') {
        const networkChanged =
          data.payload.name !== this.activeNetwork ||
          data.payload.details.networkUrl !== this.activeNetworkDetails.networkUrl ||
          data.payload.details.networkPassphrase !== this.activeNetworkDetails.networkPassphrase;
        const accountChanged = data.payload.publicKey !== this.activePublicKey;

        this.activeNetwork = data.payload.name;
        this.activeNetworkDetails = data.payload.details;
        this.activePublicKey = data.payload.publicKey;

        this.emit('connect', {
          publicKey: this.activePublicKey,
          network: this.activeNetwork,
          networkDetails: this.activeNetworkDetails,
        });
        if (networkChanged) {
          this.emit('networkChange', this.activeNetworkDetails);
        }
        if (accountChanged) {
          this.emit('accountChange', this.activePublicKey);
        }
      } else if (data.type === 'NETWORK_CHANGE') {
        this.activeNetwork = data.payload.name;
        this.activeNetworkDetails = data.payload.details;
        this.emit('networkChange', this.activeNetworkDetails);
      } else if (data.type === 'ACCOUNT_CHANGE') {
        this.activePublicKey = data.payload.publicKey;
        this.emit('accountChange', this.activePublicKey);
      } else if (data.type === 'SIGN_RESPONSE') {
        const pending = this.pendingSignRequests.get(data.requestId);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pendingSignRequests.delete(data.requestId);

        if (data.payload.error) {
          pending.reject(new Error(data.payload.error));
        } else if (typeof data.payload.signed === 'string') {
          pending.resolve(data.payload.signed);
        } else {
          pending.reject(new Error('Invalid sign response from SoroCrew Studio'));
        }
      }
    };

    window.addEventListener('message', this.messageHandler);
  }

  private requestStudioSignature(
    kind: SignRequestKind,
    data: string,
    opts?: SignTransactionOptions
  ): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const requestId = createId('sign');
      const timer = setTimeout(() => {
        this.pendingSignRequests.delete(requestId);
        reject(new Error(`Timed out waiting for SoroCrew Studio to sign ${kind}`));
      }, this.requestTimeoutMs);

      this.pendingSignRequests.set(requestId, { resolve, reject, timer });

      const sent = this.postToStudio({
        source: 'sorocrew-provider',
        type: 'SIGN_REQUEST',
        requestId,
        payload: { kind, data, opts },
      });

      if (!sent) {
        clearTimeout(timer);
        this.pendingSignRequests.delete(requestId);
        reject(new Error('Unable to post signing request to SoroCrew Studio'));
      }
    });
  }

  public setSigner(signer: CustomSigner | null): void {
    this.customSigner = signer;
  }

  public updateState(partial: Partial<ProviderState>): void {
    if (partial.networkDetails) {
      this.activeNetworkDetails = { ...partial.networkDetails };
      this.activeNetwork = partial.network ?? partial.networkDetails.network;
      this.emit('networkChange', this.activeNetworkDetails);
    } else if (partial.network) {
      this.activeNetwork = partial.network;
      this.activeNetworkDetails = {
        ...this.activeNetworkDetails,
        network: partial.network,
      };
      this.emit('networkChange', this.activeNetworkDetails);
    }

    if (partial.publicKey) {
      this.activePublicKey = partial.publicKey;
      this.emit('accountChange', this.activePublicKey);
    }
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && this.messageHandler) {
      window.removeEventListener('message', this.messageHandler);
      this.messageHandler = undefined;
    }
    this.pendingSignRequests.forEach((pending) => {
      clearTimeout(pending.timer);
      pending.reject(new Error('SoroCrewProvider disposed'));
    });
    this.pendingSignRequests.clear();
    this.listeners.clear();
  }

  public async isConnected(): Promise<boolean> {
    const result = true;
    this.emitLog('isConnected', undefined, result);
    return result;
  }

  public async getPublicKey(): Promise<string> {
    const result = this.activePublicKey;
    this.emitLog('getPublicKey', undefined, result);
    return result;
  }

  public async getNetwork(): Promise<string> {
    const result = this.activeNetwork;
    this.emitLog('getNetwork', undefined, result);
    return result;
  }

  public async getNetworkDetails(): Promise<FreighterNetworkDetails> {
    const result = { ...this.activeNetworkDetails };
    this.emitLog('getNetworkDetails', undefined, result);
    return result;
  }

  public async signTransaction(
    xdr: string,
    opts?: SignTransactionOptions
  ): Promise<string> {
    const params = {
      xdrPreview: xdr.length > 36 ? `${xdr.slice(0, 36)}...` : xdr,
      ...(opts ? { opts } : {}),
    };

    try {
      let signed: string;
      if (this.customSigner?.signTransaction) {
        signed = await this.customSigner.signTransaction(xdr, opts);
      } else if (this.hasStudioHost()) {
        signed = await this.requestStudioSignature('transaction', xdr, opts);
      } else {
        console.warn(
          '[SoroCrew Provider] Standalone mode without Studio host or custom signer — returning unsigned XDR fallback.'
        );
        signed = xdr;
      }

      this.emitLog('signTransaction', params, {
        signedPreview: signed.length > 36 ? `${signed.slice(0, 36)}...` : signed,
      });
      return signed;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emitLog('signTransaction', params, undefined, message);
      throw err;
    }
  }

  public async signBlob(blob: string): Promise<string> {
    const params = {
      blobPreview: blob.length > 36 ? `${blob.slice(0, 36)}...` : blob,
    };

    try {
      let signed: string;
      if (this.customSigner?.signBlob) {
        signed = await this.customSigner.signBlob(blob);
      } else if (this.hasStudioHost()) {
        signed = await this.requestStudioSignature('blob', blob);
      } else {
        console.warn(
          '[SoroCrew Provider] Standalone mode without Studio host or custom signer — returning mock blob signature.'
        );
        signed = `signed_${blob}`;
      }

      this.emitLog('signBlob', params, {
        signedPreview: signed.length > 36 ? `${signed.slice(0, 36)}...` : signed,
      });
      return signed;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emitLog('signBlob', params, undefined, message);
      throw err;
    }
  }

  public async signAuthEntry(entryXdr: string): Promise<string> {
    const params = {
      entryPreview: entryXdr.length > 36 ? `${entryXdr.slice(0, 36)}...` : entryXdr,
    };

    try {
      let signed: string;
      if (this.customSigner?.signAuthEntry) {
        signed = await this.customSigner.signAuthEntry(entryXdr);
      } else if (this.hasStudioHost()) {
        signed = await this.requestStudioSignature('authEntry', entryXdr);
      } else {
        console.warn(
          '[SoroCrew Provider] Standalone mode without Studio host or custom signer — returning mock auth entry fallback.'
        );
        signed = entryXdr;
      }

      this.emitLog('signAuthEntry', params, {
        signedPreview: signed.length > 36 ? `${signed.slice(0, 36)}...` : signed,
      });
      return signed;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emitLog('signAuthEntry', params, undefined, message);
      throw err;
    }
  }

  public on(event: string, callback: (...args: any[]) => void): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
  }

  public off(event: string, callback: (...args: any[]) => void): void {
    if (this.listeners.has(event)) {
      this.listeners.get(event)!.delete(callback);
    }
  }

  private emit(event: string, ...args: any[]): void {
    if (this.listeners.has(event)) {
      this.listeners.get(event)!.forEach((cb) => cb(...args));
    }
  }
}

// Instantiate singleton provider instance
export const provider = new SoroCrewProvider();

// Top-level named helper exports matching Freighter-style ergonomics
export const isConnected = (): Promise<boolean> => provider.isConnected();
export const getPublicKey = (): Promise<string> => provider.getPublicKey();
export const getNetwork = (): Promise<string> => provider.getNetwork();
export const getNetworkDetails = (): Promise<FreighterNetworkDetails> =>
  provider.getNetworkDetails();
export const signTransaction = (
  xdr: string,
  opts?: SignTransactionOptions
): Promise<string> => provider.signTransaction(xdr, opts);
export const signBlob = (blob: string): Promise<string> => provider.signBlob(blob);
export const signAuthEntry = (entryXdr: string): Promise<string> =>
  provider.signAuthEntry(entryXdr);
export const on = (event: string, callback: (...args: any[]) => void): void =>
  provider.on(event, callback);
export const off = (event: string, callback: (...args: any[]) => void): void =>
  provider.off(event, callback);

// Automatically inject into global window if in browser environment
if (typeof window !== 'undefined') {
  window.sorocrew = provider;
  window.freighter = provider;
  window.stellar = window.stellar || { freighter: provider };
}

export * from './types';
export default provider;
