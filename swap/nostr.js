// Public offer board over Nostr (NIP-01 events, BIP340 signatures). Offers and accept codes hold
// no secrets, so they can be public. Each offer uses its own throwaway Nostr key. MIT licence.
import { hex, unhex, sha256, randomBytes } from '../wallet/btcq.js';
import * as B from './btc.js';

export const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://offchain.pub'];
export const KIND = 30078; // application data, replaceable per "d" tag
const te = new TextEncoder();

export function newNostrKey() { return hex(B.newSecretKey()); }
export function pubkeyOf(skHex) { return hex(B.schnorrPublicKey(unhex(skHex))); }
// A replaceable event only replaces an older one, so two events from one key never share a second.
const lastTs = new Map();
export async function signEvent(skHex, kind, tags, content) {
  const sk = unhex(skHex), pubkey = hex(B.schnorrPublicKey(sk));
  const created_at = Math.max(Math.floor(Date.now() / 1000), (lastTs.get(pubkey) || 0) + 1); lastTs.set(pubkey, created_at);
  const id = hex(await sha256(te.encode(JSON.stringify([0, pubkey, created_at, kind, tags, content]))));
  return { id, pubkey, created_at, kind, tags, content, sig: hex(B.schnorrSign(sk, unhex(id))) };
}
export async function verifyEvent(e) {
  try {
    const id = hex(await sha256(te.encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
    return id === e.id && B.schnorrVerify(unhex(e.pubkey), unhex(e.id), unhex(e.sig));
  } catch (x) { return false; }
}
export const tag = (e, name) => (e.tags.find(t => t[0] === name) || [])[1];

export class Pool {
  constructor(urls = RELAYS) { this.urls = urls; this.socks = new Map(); this.subs = new Map(); this.seen = new Set(); this.onStatus = null; }
  open(url) {
    if (this.socks.has(url)) return this.socks.get(url);
    const s = { ws: null, ready: false, queue: [] };
    this.socks.set(url, s);
    const connect = () => {
      let ws; try { ws = new WebSocket(url); } catch (e) { return; }
      s.ws = ws;
      ws.onopen = () => { s.ready = true; for (const m of s.queue.splice(0)) ws.send(m); for (const [id, sub] of this.subs) ws.send(JSON.stringify(['REQ', id, ...sub.filters])); this.status(); };
      ws.onclose = () => { s.ready = false; this.status(); setTimeout(connect, 5000 + Math.random() * 5000); };
      ws.onerror = () => {};
      ws.onmessage = async m => {
        let d; try { d = JSON.parse(m.data); } catch (e) { return; }
        if (d[0] === 'EVENT' && this.subs.has(d[1])) {
          const e = d[2]; if (!e || this.seen.has(e.id)) return;
          if (!(await verifyEvent(e))) return;
          this.seen.add(e.id); this.subs.get(d[1]).cb(e);
        }
      };
    };
    connect(); return s;
  }
  status() { if (this.onStatus) this.onStatus([...this.socks.values()].filter(s => s.ready).length, this.urls.length); }
  send(msg) { for (const url of this.urls) { const s = this.open(url); if (s.ready) s.ws.send(msg); else s.queue.push(msg); } }
  publish(e) { this.send(JSON.stringify(['EVENT', e])); }
  subscribe(filters, cb) {
    const id = hex(randomBytes(6)); this.subs.set(id, { filters, cb });
    this.send(JSON.stringify(['REQ', id, ...filters])); return id;
  }
  unsubscribe(id) { if (this.subs.delete(id)) this.send(JSON.stringify(['CLOSE', id])); }
}
