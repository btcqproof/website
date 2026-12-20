# BTCQ Web Wallet

A light, non-custodial BTCQ wallet that runs in the browser: https://btcquantumproof.com/wallet/
(testnet: `?net=testnet`).

- Keys are ML-DSA-65, made and used only in the browser. `mldsa65.wasm` is the PQClean code
  BTCQ Core vendors (`src/crypto/mldsa65`), compiled to WebAssembly by `src/build.sh`; the build
  is reproducible, so you can check the hash of the file served here.
- Seeds are Electrum-BTCQ seeds (12 words). The same seed gives the same `btcq1z…` addresses in
  the web wallet, in Electrum-BTCQ and in BTCQ Core: `m/7333'/{0' mainnet, 1' testnet}/0'/{0',1'}`,
  then `seed_i = TaggedHash("BTCQ/MLDSAKeyDerive", secret || ser32le(i))`.
- The seed is stored in `localStorage`, encrypted with AES-GCM under a key derived from your
  password (PBKDF2-SHA256, 600,000 rounds). It is never sent anywhere.
- The wallet talks to an ElectrumX server over a secure WebSocket
  (`wss://electrum.btcquantumproof.com:50004`, testnet `:51004`). The server learns which addresses
  belong to the wallet, never its keys. Transactions are signed in the browser and only the signed
  transaction is sent.
- It only pays to post-quantum outputs (witness v2 P2MLDSA, v3 P2QSH), as consensus requires.
- No third-party code except `qrcode.js` (Kazuhiko Arase, MIT, qrcode-generator 1.4.4). No
  analytics, no external requests besides the server above (see the Content-Security-Policy).

Files: `index.html`, `style.css`, `app.js` (interface), `btcq.js` (seeds, keys, addresses,
transactions, server protocol), `mldsa65.wasm`, `english.json` (Electrum wordlist),
`old_words.json` (only used to reject old-style seeds), `src/` (WebAssembly build).

Review and audits are welcome. MIT licence.
