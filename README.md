# @sorocrew/provider

[![npm version](https://img.shields.io/npm/v/@sorocrew/provider.svg?color=2563EB)](https://www.npmjs.com/package/@sorocrew/provider)
[![npm downloads](https://img.shields.io/npm/dm/@sorocrew/provider.svg)](https://www.npmjs.com/package/@sorocrew/provider)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](https://opensource.org/licenses/MIT)

![SoroCrew Logo](./crew-logo-white.svg)

> **Injected `window.stellar` & Freighter-compatible Wallet Provider SDK** for Soroban dApp testing inside SoroCrew Studio.

`@sorocrew/provider` injects `window.sorocrew`, `window.freighter`, and `window.stellar.freighter` into your dApp and connects bidirectionally to **SoroCrew Studio** over `postMessage`. It syncs live network switches, active test accounts, real Ed25519 signing requests, and real-time provider call logs without relying on browser extension popups.

---

## Installation

```bash
npm install @sorocrew/provider
# or
pnpm add @sorocrew/provider
```

---

## Usage

### In your dApp Frontend

```typescript
import {
  isConnected,
  getPublicKey,
  getNetwork,
  getNetworkDetails,
  signTransaction,
  on,
} from '@sorocrew/provider';

// Check if provider is available
const connected = await isConnected();

// Fetch active signer public key and network details
const publicKey = await getPublicKey();
const network = await getNetwork();
const details = await getNetworkDetails();

// Sign a Stellar Transaction XDR via SoroCrew Studio's active test keypair
const signedXdr = await signTransaction(unsignedXdr, {
  networkPassphrase: details.networkPassphrase,
});

// Listen to Network & Account Changes triggered by SoroCrew Studio Header
on('networkChange', (nextDetails) => {
  console.log('Switched to network:', nextDetails.networkUrl);
});

on('accountChange', (nextPublicKey) => {
  console.log('Switched active signer:', nextPublicKey);
});
```

### Custom Signer (Standalone / Unit Tests)

When running outside a SoroCrew Studio iframe, you can attach a custom signer via `provider.setSigner(...)` or instantiate `new SoroCrewProvider({ signer })`:

```typescript
import { provider } from '@sorocrew/provider';

provider.setSigner({
  signTransaction: async (xdr, opts) => myCustomSign(xdr, opts),
});
```

---

## Development & Testing

```bash
pnpm install
pnpm run typecheck
pnpm run build
pnpm test
```

---

## Community & Support

* **Telegram Community:** [https://t.me/sorocrew](https://t.me/sorocrew)
* **GitHub Organization:** [https://github.com/sorocrew](https://github.com/sorocrew)

---

## Contributing

All pull requests should target the `dev` branch. See [CONTRIBUTING.md](./CONTRIBUTING.md) for full guidelines and [DEVELOPMENT.md](./DEVELOPMENT.md) for local setup.

---

## License

MIT © [SoroCrew](https://github.com/sorocrew)
