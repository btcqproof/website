// BTCQ web wallet core: Electrum-compatible seeds, ML-DSA-65 keys and P2MLDSA transactions.
// Runs in the browser (and in Node 22 for tests). No dependencies: WebCrypto + mldsa65.wasm.
// Keys never leave this code: the server only sees script hashes and signed transactions.
// MIT licence. https://github.com/btcqproof/website (wallet/)

export const NETWORKS = {
  mainnet: { name: 'mainnet', hrp: 'btcq', coin: 0, server: 'wss://electrum.btcquantumproof.com:50004',
             explorer: 'https://mainnet.btcquantumproof.com' },
  testnet: { name: 'testnet', hrp: 'tbtcq', coin: 1, server: 'wss://electrum.btcquantumproof.com:51004',
             explorer: 'https://explorer.btcquantumproof.com' },
};

export const PUBKEY_SIZE = 1952, SIG_SIZE = 3309;
const CONTEXT = new TextEncoder().encode('BTCQ/P2MLDSA/v0');
const SIGHASH_TAG = 'BTCQ/MLDSASighash', KEY_DERIVE_TAG = 'BTCQ/MLDSAKeyDerive';
const PURPOSE = 7333, HARD = 0x80000000;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n; // secp256k1 order
export const GAP_LIMIT = 20;
// Never create change below the BTCQ Core dust limit for P2MLDSA outputs: (43 + 41 + 5268/4) vB * 3 sat/vB.
const DUST = 4203n;

const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();

// ---------- bytes ----------
export const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
export const unhex = h => {
  if (h.length % 2 || /[^0-9a-f]/i.test(h)) throw new Error('bad hex');
  return Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
};
export const concat = (...a) => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0;
  for (const x of a) { out.set(x, o); o += x.length; } return out;
};
export const u32le = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const u32be = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, false); return b; };
export const u64le = n => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; };
export const varint = n => n < 0xfd ? Uint8Array.of(n) : n <= 0xffff ? Uint8Array.of(0xfd, n & 0xff, n >> 8) : concat(Uint8Array.of(0xfe), u32le(n));
export const varbytes = b => concat(varint(b.length), b);
export const reverse = b => Uint8Array.from(b).reverse();
const bytesToBig = b => BigInt('0x' + (hex(b) || '0'));
const bigTo32 = n => unhex(n.toString(16).padStart(64, '0'));
export function randomBytes(n) { const b = new Uint8Array(n); globalThis.crypto.getRandomValues(b); return b; }

// ---------- hashes ----------
export async function sha256(b) { return new Uint8Array(await subtle.digest('SHA-256', b)); }
export async function sha256d(b) { return sha256(await sha256(b)); }
export async function hmacSha512(key, data) {
  const k = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', k, data));
}
const tagCache = new Map();
export async function taggedHash(tag, msg) {
  if (!tagCache.has(tag)) tagCache.set(tag, await sha256(te.encode(tag)));
  const t = tagCache.get(tag);
  return sha256(concat(t, t, msg));
}

// ---------- bech32m ----------
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function polymod(v) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let chk = 1;
  for (const x of v) { const b = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= G[i]; }
  return chk;
}
const hrpExpand = h => [...[...h].map(c => c.charCodeAt(0) >> 5), 0, ...[...h].map(c => c.charCodeAt(0) & 31)];
function convertBits(data, from, to, pad) {
  let acc = 0, bits = 0; const out = [], maxv = (1 << to) - 1;
  for (const v of data) { if (v >> from) return null; acc = (acc << from) | v; bits += from;
    while (bits >= to) { bits -= to; out.push((acc >> bits) & maxv); } }
  if (pad) { if (bits) out.push((acc << (to - bits)) & maxv); }
  else if (bits >= from || ((acc << (to - bits)) & maxv)) return null;
  return out;
}
const BECH32M = 0x2bc830a3;
export function encodeAddress(hrp, ver, prog) {
  const data = [ver, ...convertBits(prog, 8, 5, true)];
  const pm = polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ BECH32M;
  const chk = [0, 1, 2, 3, 4, 5].map(i => (pm >> (5 * (5 - i))) & 31);
  return hrp + '1' + [...data, ...chk].map(d => CHARSET[d]).join('');
}
export function decodeAddress(addr, hrp) {
  if (typeof addr !== 'string' || addr.length > 120) return null;
  if (addr !== addr.toLowerCase() && addr !== addr.toUpperCase()) return null;
  const a = addr.toLowerCase(), pos = a.lastIndexOf('1');
  if (pos < 1 || a.length - pos < 7 || a.slice(0, pos) !== hrp) return null;
  const data = [...a.slice(pos + 1)].map(c => CHARSET.indexOf(c));
  if (data.includes(-1)) return null;
  if (polymod([...hrpExpand(hrp), ...data]) !== BECH32M) return null; // bech32m only (witness v1+)
  const ver = data[0], prog = convertBits(data.slice(1, -6), 5, 8, false);
  if (!prog || prog.length < 2 || prog.length > 40 || ver < 1 || ver > 16) return null;
  return { version: ver, program: Uint8Array.from(prog) };
}
// BTCQ accepts only post-quantum outputs: P2MLDSA (witness v2) and P2QSH (witness v3), 32-byte programs.
export function scriptForAddress(addr, net) {
  const d = decodeAddress(addr.trim(), net.hrp);
  if (!d || (d.version !== 2 && d.version !== 3) || d.program.length !== 32) return null;
  return concat(Uint8Array.of(0x50 + d.version, 32), d.program);
}

// ---------- ML-DSA-65 (WebAssembly) ----------
let wasm = null;
export async function loadMLDSA(bytesOrUrl) {
  const src = typeof bytesOrUrl === 'string' ? await (await fetch(bytesOrUrl)).arrayBuffer() : bytesOrUrl;
  const { instance } = await WebAssembly.instantiate(src);
  wasm = instance.exports;
}
const mem = () => new Uint8Array(wasm.memory.buffer);
function mldsaKeygen(seed32) {
  mem().set(seed32, wasm.seed_ptr());
  if (wasm.keygen() !== 0) throw new Error('ML-DSA keygen failed');
  const pk = mem().slice(wasm.pk_ptr(), wasm.pk_ptr() + PUBKEY_SIZE);
  return pk;
}
function mldsaSign(seed32, msg32) {
  mem().set(seed32, wasm.seed_ptr());
  if (wasm.keygen() !== 0) throw new Error('ML-DSA keygen failed');
  mem().set(msg32, wasm.msg_ptr()); mem().set(CONTEXT, wasm.ctx_ptr()); mem().set(randomBytes(32), wasm.rnd_ptr());
  const n = wasm.sign(msg32.length, CONTEXT.length);
  if (n !== SIG_SIZE) { wasm.wipe(); throw new Error('ML-DSA sign failed'); }
  const sig = mem().slice(wasm.sig_ptr(), wasm.sig_ptr() + SIG_SIZE);
  const ok = wasm.verify(msg32.length, CONTEXT.length) === 0;
  wasm.wipe();
  if (!ok) throw new Error('ML-DSA signature did not verify');
  return sig;
}


// ML-DSA-65 for other modules (the swap tool): public key of a 32-byte seed, and a signature with it.
export function mldsaPublicKey(seed32) { const pk = mldsaKeygen(seed32); wasm.wipe(); return pk; }
export function mldsaSignWithSeed(seed32, msg32) {
  const sig = mldsaSign(seed32, msg32);
  return { sig, pk: mem().slice(wasm.pk_ptr(), wasm.pk_ptr() + PUBKEY_SIZE) };
}
// BIP341-style signature message for spending a P2QSH (witness v3) output with SIGHASH_DEFAULT:
// ext_flag 1, then SHA256(script), key version 0 and code separator position 0xffffffff.
export async function sighashQScript(tx, spent, index, script) {
  const shaPrevouts = await sha256(concat(...tx.vin.map(i => concat(reverse(unhex(i.txid)), u32le(i.vout)))));
  const shaAmounts = await sha256(concat(...spent.map(s => u64le(s.value))));
  const shaScripts = await sha256(concat(...spent.map(s => varbytes(s.script))));
  const shaSeqs = await sha256(concat(...tx.vin.map(i => u32le(i.sequence))));
  const shaOuts = await sha256(concat(...tx.vout.map(v => concat(u64le(v.value), varbytes(v.script)))));
  const pre = concat(Uint8Array.of(0x00), Uint8Array.of(0x00), u32le(tx.version), u32le(tx.locktime),
    shaPrevouts, shaAmounts, shaScripts, shaSeqs, shaOuts, Uint8Array.of(0x02), u32le(index),
    await sha256(script), Uint8Array.of(0x00), u32le(0xffffffff));
  return taggedHash(SIGHASH_TAG, pre);
}

// ---------- Electrum seeds ----------
export function normalizeText(s) {
  return s.normalize('NFKD').toLowerCase().replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean).join(' ');
}
async function seedVersion(mnemonic) { return hex(await hmacSha512(te.encode('Seed version'), te.encode(normalizeText(mnemonic)))); }
export async function seedType(mnemonic, oldWords) {
  const words = normalizeText(mnemonic).split(' ');
  if ((words.length === 12 || words.length === 24) && words.every(w => oldWords.includes(w))) return 'old';
  const v = await seedVersion(mnemonic);
  if (v.startsWith('100')) return 'segwit';
  if (v.startsWith('01')) return 'standard';
  if (v.startsWith('101') || v.startsWith('102')) return '2fa';
  return null;
}
async function isBip39Valid(words, wordlist) {
  if (words.length !== 12) return false;
  let n = 0n; for (const w of words) { const i = wordlist.indexOf(w); if (i < 0) return false; n = n * 2048n + BigInt(i); }
  const ent = unhex((n >> 4n).toString(16).padStart(32, '0')), cs = Number(n & 15n);
  return ((await sha256(ent))[0] >> 4) === cs;
}
// New 12-word Electrum "segwit" seed (132 bits of entropy), as Electrum's make_seed.
export async function makeSeed(wordlist, oldWords) {
  const bits = 132n, bpw = 11n;
  let entropy = 0n;
  while (entropy < (1n << (bits - bpw))) entropy = bytesToBig(randomBytes(17)) & ((1n << bits) - 1n);
  for (let nonce = 1n; ; nonce++) {
    let i = entropy + nonce; const words = [];
    while (i) { words.push(wordlist[Number(i % 2048n)]); i /= 2048n; }
    const seed = words.join(' ');
    if (words.length === 12 && words.every(w => oldWords.includes(w))) continue;
    if (await isBip39Valid(words, wordlist)) continue;
    if ((await seedVersion(seed)).startsWith('100')) return seed;
  }
}
export async function mnemonicToSeed(mnemonic, passphrase = '') {
  const k = await subtle.importKey('raw', te.encode(normalizeText(mnemonic)), 'PBKDF2', false, ['deriveBits']);
  const salt = te.encode('electrum' + normalizeText(passphrase || ''));
  return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt, iterations: 2048 }, k, 512));
}

// ---------- BIP32 (hardened only: no curve arithmetic is needed) ----------
async function hardenedChild({ k, c }, i) {
  const I = await hmacSha512(c, concat(Uint8Array.of(0), bigTo32(k), u32be((i | HARD) >>> 0)));
  const il = bytesToBig(I.slice(0, 32));
  const child = (il + k) % N;
  if (il >= N || child === 0n) throw new Error('invalid BIP32 child');
  return { k: child, c: I.slice(32) };
}
// The two chain secrets of BTCQ Core's mldsa() descriptors: m/7333'/coin'/0'/{0',1'}
export async function chainSecrets(bip32seed, net) {
  const I = await hmacSha512(te.encode('Bitcoin seed'), bip32seed);
  let node = { k: bytesToBig(I.slice(0, 32)), c: I.slice(32) };
  if (node.k === 0n || node.k >= N) throw new Error('invalid master key');
  for (const i of [PURPOSE, net.coin, 0]) node = await hardenedChild(node, i);
  const r = await hardenedChild(node, 0), ch = await hardenedChild(node, 1);
  return [bigTo32(r.k), bigTo32(ch.k)];
}

// ---------- wallet ----------
export class Wallet {
  constructor(net, secrets) { this.net = net; this.secrets = secrets; this.keys = [[], []]; }
  static async fromMnemonic(mnemonic, passphrase, net) {
    return new Wallet(net, await chainSecrets(await mnemonicToSeed(mnemonic, passphrase), net));
  }
  async key(chain, i) {
    const list = this.keys[chain];
    while (list.length <= i) {
      const n = list.length;
      const seed = await taggedHash(KEY_DERIVE_TAG, concat(this.secrets[chain], u32le(n)));
      const pk = mldsaKeygen(seed); wasm.wipe();
      const program = await sha256(pk);
      const script = concat(Uint8Array.of(0x52, 32), program);
      list.push({ chain, index: n, program, script, address: encodeAddress(this.net.hrp, 2, program),
                  scripthash: hex(reverse(await sha256(script))) });
    }
    return list[i];
  }
  async keySeed(chain, i) { return taggedHash(KEY_DERIVE_TAG, concat(this.secrets[chain], u32le(i))); }
  async pubkey(chain, i) { const pk = mldsaKeygen(await this.keySeed(chain, i)); wasm.wipe(); return pk; }
}

// ---------- ElectrumX over WebSocket ----------
export class Client {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.onNotify = null; }
  connect(timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url); this.ws = ws;
      const t = setTimeout(() => { ws.close(); reject(new Error('server timeout')); }, timeoutMs);
      ws.onopen = async () => { clearTimeout(t);
        try { this.version = await this.req('server.version', ['BTCQ web wallet 1.0', '1.4']); resolve(this); } catch (e) { reject(e); } };
      ws.onerror = () => { clearTimeout(t); reject(new Error('cannot reach the server')); };
      ws.onclose = () => { for (const [, p] of this.pending) p.reject(new Error('connection closed')); this.pending.clear(); if (this.onClose) this.onClose(); };
      ws.onmessage = ev => {
        for (const line of String(ev.data).split('\n')) {
          if (!line.trim()) continue;
          const m = JSON.parse(line);
          if (m.id !== undefined && m.id !== null && this.pending.has(m.id)) {
            const p = this.pending.get(m.id); this.pending.delete(m.id);
            m.error ? p.reject(new Error(m.error.message || JSON.stringify(m.error))) : p.resolve(m.result);
          } else if (m.method && this.onNotify) this.onNotify(m.method, m.params);
        }
      };
    });
  }
  req(method, params = []) {
    return new Promise((resolve, reject) => {
      const id = ++this.id; this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

// ---------- transactions ----------
export function parseTx(raw) {
  let o = 0; const r = n => { const s = raw.slice(o, o + n); if (s.length < n) throw new Error('short tx'); o += n; return s; };
  const vi = () => { const f = r(1)[0]; if (f < 0xfd) return f; if (f === 0xfd) { const b = r(2); return b[0] | b[1] << 8; }
    if (f === 0xfe) return new DataView(r(4).buffer.slice(0)).getUint32(0, true); throw new Error('varint too big'); };
  const version = new DataView(r(4).slice().buffer).getUint32(0, true);
  let segwit = false;
  if (raw[o] === 0 && raw[o + 1] === 1) { segwit = true; o += 2; }
  const vin = []; for (let n = vi(); n--;) {
    const txid = hex(reverse(r(32))), vout = new DataView(r(4).slice().buffer).getUint32(0, true);
    vin.push({ txid, vout, scriptSig: r(vi()), sequence: new DataView(r(4).slice().buffer).getUint32(0, true) });
  }
  const vout = []; for (let n = vi(); n--;) {
    const value = new DataView(r(8).slice().buffer).getBigUint64(0, true); vout.push({ value, script: r(vi()) });
  }
  if (segwit) for (const i of vin) { i.witness = []; for (let n = vi(); n--;) i.witness.push(r(vi())); }
  const locktime = new DataView(r(4).slice().buffer).getUint32(0, true);
  return { version, vin, vout, locktime };
}

export function serialize(tx, withWitness) {
  const parts = [u32le(tx.version)];
  if (withWitness) parts.push(Uint8Array.of(0, 1));
  parts.push(varint(tx.vin.length));
  for (const i of tx.vin) parts.push(reverse(unhex(i.txid)), u32le(i.vout), varint(0), u32le(i.sequence));
  parts.push(varint(tx.vout.length));
  for (const v of tx.vout) parts.push(u64le(v.value), varbytes(v.script));
  if (withWitness) for (const i of tx.vin) parts.push(varint(i.witness.length), ...i.witness.map(varbytes));
  parts.push(u32le(tx.locktime));
  return concat(...parts);
}

// virtual size of a transaction spending nIn P2MLDSA inputs (SIGHASH_DEFAULT) to the given output scripts
export function estimateVsize(nIn, outScripts) {
  const base = 4 + varint(nIn).length + nIn * (32 + 4 + 1 + 4) + varint(outScripts.length).length
             + outScripts.reduce((s, sc) => s + 8 + varbytes(sc).length, 0) + 4;
  const wit = 2 + nIn * (1 + varbytes(new Uint8Array(SIG_SIZE)).length + varbytes(new Uint8Array(PUBKEY_SIZE)).length);
  return Math.ceil((base * 4 + wit) / 4);
}

// BIP341 signature message (SIGHASH_DEFAULT, key path, no annex) with its epoch byte,
// hashed under BTCQ/MLDSASighash: the 32-byte message an ML-DSA P2MLDSA signature covers.
async function sighash(tx, spent, index) {
  const shaPrevouts = await sha256(concat(...tx.vin.map(i => concat(reverse(unhex(i.txid)), u32le(i.vout)))));
  const shaAmounts = await sha256(concat(...spent.map(s => u64le(s.value))));
  const shaScripts = await sha256(concat(...spent.map(s => varbytes(s.script))));
  const shaSeqs = await sha256(concat(...tx.vin.map(i => u32le(i.sequence))));
  const shaOuts = await sha256(concat(...tx.vout.map(v => concat(u64le(v.value), varbytes(v.script)))));
  const pre = concat(Uint8Array.of(0x00), Uint8Array.of(0x00), u32le(tx.version), u32le(tx.locktime),
    shaPrevouts, shaAmounts, shaScripts, shaSeqs, shaOuts, Uint8Array.of(0x00), u32le(index));
  return taggedHash(SIGHASH_TAG, pre);
}

// Build and sign: utxos [{txid, vout, value(BigInt), chain, index, script}], to = [{script, value}]
export async function buildTx(wallet, utxos, to, changeKey, feerate, locktime) {
  const sendTotal = to.reduce((s, o) => s + o.value, 0n);
  const sorted = [...utxos].sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0));
  const sel = []; let inTotal = 0n, fee = 0n, change = 0n;
  for (const u of sorted) {
    sel.push(u); inTotal += u.value;
    const feeNoChange = BigInt(Math.ceil(estimateVsize(sel.length, to.map(o => o.script)) * feerate));
    const feeChange = BigInt(Math.ceil(estimateVsize(sel.length, [...to.map(o => o.script), changeKey.script]) * feerate));
    if (inTotal >= sendTotal + feeChange + DUST) { fee = feeChange; change = inTotal - sendTotal - feeChange; break; }
    if (inTotal >= sendTotal + feeNoChange) { fee = inTotal - sendTotal; change = 0n; break; }
  }
  if (!sel.length || inTotal < sendTotal + fee || (fee === 0n && sendTotal > 0n)) throw new Error('Not enough funds for the amount plus the fee');
  const vout = to.map(o => ({ value: o.value, script: o.script }));
  if (change > 0n) vout.splice(Math.floor(Math.random() * (vout.length + 1)), 0, { value: change, script: changeKey.script });
  const tx = { version: 2, locktime: locktime >>> 0, vin: sel.map(u => ({ txid: u.txid, vout: u.vout, sequence: 0xfffffffd })), vout };
  for (let i = 0; i < sel.length; i++) {
    const msg = await sighash(tx, sel, i);
    const seed = await wallet.keySeed(sel[i].chain, sel[i].index);
    const sig = mldsaSign(seed, msg);
    const pk = mem().slice(wasm.pk_ptr(), wasm.pk_ptr() + PUBKEY_SIZE);
    if (hex(await sha256(pk)) !== hex(sel[i].script.slice(2))) throw new Error('key does not match the coin being spent');
    tx.vin[i].witness = [sig, pk];
  }
  const raw = serialize(tx, true);
  const txid = hex(reverse(await sha256d(serialize(tx, false))));
  const vsize = Math.ceil((serialize(tx, false).length * 3 + raw.length) / 4);
  return { raw: hex(raw), txid, fee, change, vsize, inputs: sel.length };
}

// ---------- amounts ----------
export function parseAmount(s) {
  s = String(s).trim();
  if (!/^\d+(\.\d{0,8})?$/.test(s)) throw new Error('Enter an amount like 1.5 (up to 8 decimals)');
  const [w, f = ''] = s.split('.');
  return BigInt(w) * 100000000n + BigInt((f + '00000000').slice(0, 8));
}
export function formatAmount(sat) {
  const neg = sat < 0n; if (neg) sat = -sat;
  const w = sat / 100000000n, f = (sat % 100000000n).toString().padStart(8, '0').replace(/0+$/, '');
  return (neg ? '-' : '') + w.toString() + (f ? '.' + f : '');
}

// ---------- password-encrypted storage ----------
export async function encryptJSON(obj, password) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const base = await subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj))));
  return { v: 1, kdf: 'pbkdf2-sha256-600000', salt: hex(salt), iv: hex(iv), ct: hex(ct) };
}
export async function decryptJSON(box, password) {
  const base = await subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(box.salt), iterations: 600000 }, base,
    { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try {
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unhex(box.iv) }, key, unhex(box.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch (e) { throw new Error('Wrong password'); }
}
