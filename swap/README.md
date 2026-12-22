# BTCQ Swap

Peer-to-peer atomic swaps between Bitcoin and BTCQ, in the browser:
https://btcquantumproof.com/swap/ (testnet: `?net=testnet`, paired with Bitcoin testnet4).

No exchange, no custodian, no account. Two people agree on amounts; each locks coins in a hash
time-locked contract (HTLC) on their own chain; claiming one side reveals the secret that unlocks
the other. If either side stops, both contracts refund after their lock times.
Experimental: read [Risks](#risks) first.

## Protocol

Rules version 3 (offers made since 23 Dec 2026): **whoever pays in BTC goes first**, whether they made the
offer or took it. That side is the *leader*: it holds the secret and locks first; the side paying in BTCQ is
the *follower*.

| | Leader (pays BTC) | Follower (pays BTCQ) |
|---|---|---|
| 1 | Creates secret `s`, `H = SHA256(s)`, fresh keys. In an offer to buy BTCQ, `H` is in the **offer**; in an offer to sell BTCQ, the taker puts `H` in its **accept** code | Agrees on the terms (offer and accept codes, start time `t0`) |
| 2 | Locks BTC in contract M (claim: follower + `s`; refund: leader after `t0 + 37 h`) by `t0 + 14 h`. A taker who leads locks only after the maker's page has confirmed its acceptance on the offer board | Waits for M to be confirmed (2 BTC confirmations) |
| 3 | Waits for T to be confirmed (10 to 60 BTCQ confirmations, by amount) | Locks BTCQ in contract T (claim: leader + `s`; refund: follower after `t0 + 25 h`) by `t0 + 17 h` |
| 4 | Claims T, revealing `s`, only while more than 3 hours are left before T's refund | |
| 5 | | Reads `s` from the chain and claims M |

Offers made before (rules versions 1 and 2) keep their rules: the offer's maker leads, and in version 2
its contracts refund after `t0 + 58 h` and `t0 + 34 h`. An offer to sell BTCQ that is not on the board
still uses version 2.

The maker does not need to be online when the offer is taken: their page applies the accept code
the next time it is opened (within 12 hours), and the swap goes on from there. While the page is open, it re-publishes
the offer every 5 minutes, so the order book shows the maker as online.

Neither code contains a secret, so they can be sent over any channel.

Notifications ([notifications.html](notifications.html)): the page can show browser notifications, and each
side can give a Nostr public key (npub) in its offer or acceptance. The other side's page then sends it a
NIP-04 encrypted direct message, from a throwaway key, at each step that needs it.

Contracts (both check that the preimage is 32 bytes, so it is valid on both chains):

- **Bitcoin, P2WSH:** `OP_IF OP_SIZE 32 OP_EQUALVERIFY OP_SHA256 <H> OP_EQUALVERIFY <claim pubkey> OP_ELSE <T> OP_CHECKLOCKTIMEVERIFY OP_DROP <refund pubkey> OP_ENDIF OP_CHECKSIG`, ECDSA, BIP143.
- **BTCQ, P2QSH (witness v3):** `OP_IF OP_SIZE 32 OP_EQUALVERIFY OP_SHA256 <H> OP_EQUALVERIFY OP_DUP OP_SHA256 <SHA256(claim key)> OP_ELSE <T> OP_CHECKLOCKTIMEVERIFY OP_DROP OP_DUP OP_SHA256 <SHA256(refund key)> OP_ENDIF OP_EQUALVERIFY OP_CHECKSIG`, ML-DSA-65 (see `doc/btcq/p2qsh.md` in BTCQ Core). The 1,952-byte keys go in the witness.

Lock times are Unix times, checked against the chains' median time past, so a refund becomes
possible about an hour after the time shown.

## Code

- `htlc.js`: contracts, claim and refund transactions, offer and accept codes, chain access.
- `btc.js`: secp256k1, Bitcoin addresses, BIP143, Esplora client (mempool.space, blockstream.info).
- `app.js`, `index.html`, `style.css`: the interface; swaps are kept in `localStorage`.
- `secp256k1.wasm`: libsecp256k1 from BTCQ Core (`src/secp256k1`), built by `src/build.sh`
  (reproducible: `c2ed582cae8a959bebeed4fbe0112356e0c170e9ff1841376b7acf5cfc7f4219`; ECDH is used for Nostr messages).
- ML-DSA-65 and BTCQ transactions come from the web wallet (`../wallet/btcq.js`, `mldsa65.wasm`).

Keys and the secret are made in the browser and never leave it. Keep the backup file until a
swap is finished: it is the only copy of the keys that claim or refund your coins.

## Risks

- Experimental software, provided "as is", without any warranty (MIT licence). Not audited.
- **Reorganizations.** BTCQ is a young chain with a small hash rate. Whoever controls or rents more
  hash rate than the rest of the network (or a large pool that merge-mines BTCQ) can rewrite recent
  BTCQ blocks and undo a lock after the swap. The tool waits for more confirmations for larger
  amounts (10 up to 250 BTCQ, 20 up to 1,000, 40 up to 5,000, then 60) and lengthens the lock
  times to match; this raises the cost of an attack, it does not remove it.
- **Servers.** BTCQ data comes from electrum.btcquantumproof.com; Bitcoin data from mempool.space
  and blockstream.info, and a Bitcoin lock is acted on only when both report it confirmed.
- **Keys.** The keys exist only in the browser and in the backup file.
- The BTCQ developers are not a party to any swap: no matching, custody, fees or prices. Offers on
  the board are posted by users over Nostr and are not checked.

Review and audits are welcome. MIT licence.
