#!/usr/bin/env python3
"""Builds the site's main pages from shared pieces, so the menu and footer live in one place.

Run from the repository root:  python3 _src/build.py
It writes index.html, download/, mining/, ecosystem/ and learn/. Jekyll on GitHub Pages
ignores this _src folder, so it is not served.
"""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARTS = os.path.join(ROOT, '_src', 'parts')


def part(name):
    with open(os.path.join(PARTS, name + '.html')) as f:
        return fix_links(f.read())


# Parts came from the one-page site: point its in-page links at the new pages.
LINKS = {
    '#download': '/download/', '#electrum': '/download/#electrum', '#webwallet': '/download/#webwallet',
    '#mainnet': '/#mainnet', '#genesis': '/learn/#genesis', '#why': '/learn/#why', '#how': '/learn/#how',
    '#roadmap': '/learn/#roadmap', '#faq': '/#faq', '#params': '/learn/#params',
    'wallet/': '/wallet/', 'swap/': '/swap/', 'privacy.html': '/privacy.html',
    'wallet/?net=testnet': '/wallet/?net=testnet', 'swap/?net=testnet': '/swap/?net=testnet',
}


def fix_links(html):
    return re.sub(r'href="([^"]*)"', lambda m: 'href="%s"' % LINKS.get(m.group(1), m.group(1)), html)


X = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>'
DC = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>'
BT = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H10l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/></svg>'

X_URL = 'https://x.com/btcqproof'
DC_URL = 'https://discord.com/invite/2sTNJX5bxQ'
BT_URL = 'https://bitcointalk.org/index.php?topic=5603540.0'
GH_URL = 'https://github.com/btcqproof/bitcoin/tree/btcq'
MM_GUIDE = 'https://github.com/btcqproof/bitcoin/blob/btcq/doc/btcq/merged-mining.md'

MENU = [
    ('Wallets', [
        ('/download/', 'BTCQ Core', 'Desktop wallet and full node'),
        ('/download/#electrum', 'Electrum-BTCQ', 'Light wallet, starts in seconds'),
        ('/wallet/', 'Web wallet', 'In your browser, nothing to install'),
        None,
        ('/download/#testnet', 'Testnet builds', 'For practice'),
    ]),
    ('Mining', [
        ('/mining/', 'Start mining', 'Bitaxe, ASIC or rented hashrate'),
        ('/mining/#pools', 'Pools', 'Where to point your miner'),
        ('/mining/#merged', 'Merged mining', 'For Bitcoin pool operators'),
        None,
        ('https://pool.btcquantumproof.com/testnet/', 'Testnet pool', 'Ports 13333 and 14334'),
    ]),
    ('Ecosystem', [
        ('/ecosystem/', 'All projects', 'Wallets, explorers, pools and tools'),
        ('https://mainnet.btcquantumproof.com/', 'Mainnet explorer', 'Blocks, transactions, addresses'),
        ('/swap/', 'BTC ⇄ BTCQ swap', 'Peer to peer, no custodian'),
        ('https://faucet.btcquantumproof.com/', 'Testnet faucet', 'Free test coins'),
    ]),
    ('Learn', [
        ('/learn/#why', 'Why BTCQ', 'The quantum threat to signatures'),
        ('/learn/#how', 'How it works', 'What changes, what stays Bitcoin'),
        ('/learn/#params', 'Network parameters', 'Ports, prefixes, supply'),
        ('/learn/#genesis', 'Genesis block', 'Its headline and how to rebuild it'),
        ('/learn/#roadmap', 'Roadmap', 'From fork to mainnet'),
        ('/#faq', 'FAQ', 'Common questions'),
    ]),
]


def nav():
    out = []
    for label, items in MENU:
        links = []
        for it in items:
            if it is None:
                links.append('<hr>')
            else:
                href, title, desc = it
                links.append(f'<a href="{href}"><b>{title}</b><span>{desc}</span></a>')
        out.append(f'<div class="dd"><button type="button" aria-expanded="false">{label}</button><div class="sub">{"".join(links)}</div></div>')
    return f'''<header class="nav">
  <div class="wrap">
    <a class="logo" href="/"><img src="/brand/btcq-logo.svg" alt="BTCQ, Bitcoin Quantum Proof" width="135" height="40"></a>
    <button class="tog" type="button" aria-expanded="false" aria-controls="menu" aria-label="Menu"><span></span></button>
    <nav id="menu" aria-label="Main">
      {"".join(out)}<a class="top" href="{GH_URL}">GitHub</a>
      <span class="soc"><a class="si" href="{X_URL}" target="_blank" rel="noopener" aria-label="BTCQ on X" title="X">{X}</a><a class="si" href="{DC_URL}" target="_blank" rel="noopener" aria-label="BTCQ on Discord" title="Discord">{DC}</a><a class="si" href="{BT_URL}" target="_blank" rel="noopener" aria-label="BTCQ on Bitcointalk" title="Bitcointalk">{BT}</a></span>
      <a class="cta" href="/download/">Get the wallet</a>
    </nav>
  </div>
</header>'''


FOOTER = f'''<footer>
  <div class="wrap">
    <img src="/brand/btcq-logo-dark.svg" alt="BTCQ" width="122" height="36">
    <div class="fl">
      <span><a href="/download/">Download</a> · <a href="/mining/">Mining</a> · <a href="/ecosystem/">Ecosystem</a> · <a href="/learn/">Learn</a> · <a href="/swap/">Swap</a> · <a href="/wallet/">Web wallet</a> · <a href="https://mainnet.btcquantumproof.com/">Explorer</a></span>
      <span>MIT licensed. Built on Bitcoin Core, © The Bitcoin Core developers. Not affiliated with the Bitcoin Core project.</span>
      <span>Experimental software, provided as is. Nothing on this site is financial advice. Review and audits are welcome.</span>
      <span><a href="/privacy.html">Privacy and contact</a> · <a href="/brand/">Brand and logos</a> · <a href="{X_URL}" target="_blank" rel="noopener">X</a> · <a href="{DC_URL}" target="_blank" rel="noopener">Discord</a> · <a href="{BT_URL}" target="_blank" rel="noopener">Bitcointalk</a> · <a href="https://github.com/btcqproof/bitcoin">GitHub</a></span>
    </div>
  </div>
</footer>'''

DESC = "BTCQ is a new open-source blockchain built on Bitcoin Core with post-quantum signatures from block 0. Mainnet live since 20 December 2026, no premine."


def page(path, title, desc, body, extra_head=''):
    full_title = 'BTCQ — Bitcoin Quantum Proof' if path == '' else f'{title} · BTCQ'
    url = 'https://btcquantumproof.com/' + path
    html = f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{full_title}</title>
<meta name="description" content="{desc}">
<meta property="og:title" content="{full_title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:type" content="website">
<meta property="og:image" content="https://btcquantumproof.com/og-2026.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/png">
<meta property="og:image:alt" content="BTCQ: Bitcoin, quantum-proof from block 0">
<meta property="og:site_name" content="BTCQ">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@btcqproof">
<meta name="twitter:title" content="{full_title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="https://btcquantumproof.com/og-2026.png">
<meta name="twitter:image:alt" content="BTCQ: Bitcoin, quantum-proof from block 0">
<link rel="canonical" href="{url}">
<link rel="icon" href="/brand/btcq-mark.svg" type="image/svg+xml">
<meta name="theme-color" content="#0B1520">
<link rel="stylesheet" href="/fonts/fonts.css">
<link rel="stylesheet" href="/assets/site.css">
{extra_head}</head>
<body>
{nav()}

<main id="top">
{body}
</main>

{FOOTER}
<script src="/assets/site.js"></script>
</body>
</html>
'''
    out = os.path.join(ROOT, path if path.endswith('.html') else os.path.join(path, 'index.html'))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w') as f:
        f.write(html)


def phead(crumb, h1, lead):
    return f'''<section class="phead">
  <div class="wrap">
    <div class="crumbs"><a href="/">Home</a> / {crumb}</div>
    <h1>{h1}</h1>
    <p class="lead">{lead}</p>
  </div>
</section>
'''


def card(title, text, links, tag=None, icon=''):
    t = ''
    if tag == 'off':
        t = '<span class="tag off">Official</span>'
    elif tag == 'com':
        t = '<span class="tag com">Community</span>'
    ls = ''.join(f'<a href="{h}"{" target=\"_blank\" rel=\"noopener\"" if h.startswith("http") else ""}>{l}</a>' for l, h in links)
    return f'<div class="card"><div class="row"><h3>{title}</h3>{t}</div><p>{text}</p><div class="links">{ls}</div></div>'


ICON = {
    'lock': '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    'merge': '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M4 12h16M4 17h10"/><circle cx="18" cy="7" r="2"/><circle cx="18" cy="17" r="2"/></svg>',
    'fair': '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M5 8l7-5 7 5M5 16l7 5 7-5"/></svg>',
    'swap': '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg>',
}


def home():
    hero = part('hero')
    hero = hero.replace('<a class="btn dark" href="/#mainnet">Start mining</a>', '<a class="btn dark" href="/mining/">Start mining</a>')
    mainnet = part('mainnet').replace('<div class="mn-stats" aria-live="polite">', '<div class="mn-stats" aria-live="polite" data-stats>')
    mainnet = mainnet.replace('href="https://pool.btcquantumproof.com/">Pool setup</a>', 'href="/mining/">Mining guide</a>')
    features = f'''<section class="band mistband" id="features">
  <div class="wrap">
    <span class="eyebrow">Why BTCQ</span>
    <h2>Bitcoin's rules. Signatures built for the quantum era.</h2>
    <div class="cards">
      <a class="card" href="/learn/#why">{ICON["lock"]}<h3>Post-quantum from genesis</h3><p>Every output, coinbase included, must pay a post-quantum address. ECDSA and Schnorr spending are switched off, so no coin sits on a key a quantum computer could break.</p><span class="go">Why it matters →</span></a>
      <a class="card" href="/mining/#merged">{ICON["merge"]}<h3>Merge-mined with Bitcoin</h3><p>AuxPoW in the Namecoin format, chain ID 0x7333. A pool that adds BTCQ lets its miners work on both chains with the same hashrate.</p><span class="go">For pool operators →</span></a>
      <a class="card" href="/learn/#how">{ICON["fair"]}<h3>Fair launch</h3><p>No premine, no presale, no airdrop. Every coin is created by mining, on Bitcoin's schedule: 50 BTCQ per block, halving every 210,000 blocks.</p><span class="go">How it works →</span></a>
      <a class="card" href="/swap/">{ICON["swap"]}<h3>Atomic swaps with BTC</h3><p>Trade BTC and BTCQ peer to peer with hash time-locked contracts, in your browser. No custodian, no account, open source.</p><span class="go">Open BTCQ Swap →</span></a>
    </div>
  </div>
</section>
'''
    redirect = '''<script>
// Links to the old one-page site (btcquantumproof.com/#download and so on) open the new pages.
(function () {
  var m = {download: "/download/", electrum: "/download/#electrum", webwallet: "/download/#webwallet", swap: "/download/#swap",
           why: "/learn/#why", how: "/learn/#how", params: "/learn/#params", genesis: "/learn/#genesis", roadmap: "/learn/#roadmap"};
  function go() { var h = location.hash.slice(1); if (m[h]) location.replace(m[h]); }
  go(); window.addEventListener("hashchange", go);
})();
</script>
'''
    page('', 'BTCQ', DESC, hero + '\n' + mainnet + '\n' + features + '\n' + part('faq') + '\n' + part('end'), redirect)


def download():
    d = part('download')
    d = re.sub(r'\s*<span class="eyebrow">Wallets</span>\s*<h2>Download</h2>\s*<p style="margin-top:14px">.*?</p>', '', d, count=1, flags=re.S)
    d = d.replace('<div class="dlc live">\n        <h3>Testnet', '<div class="dlc live" id="testnet">\n        <h3>Testnet', 1)
    d = d.replace('<section class="band mistband" id="download">', '<section class="band mistband" id="download" style="padding-top:clamp(28px,4vw,48px)">')
    d = d.replace('<div class="dl">', '<div class="dl" style="margin-top:0">', 1)
    head = phead('Download', 'Get the wallet', 'BTCQ Core is the desktop wallet (<code>bitcoin-qt</code>), the node (<code>bitcoind</code>) and the command-line tools in one download. Prefer something lighter? Use Electrum-BTCQ or the web wallet. All of them create post-quantum <code>btcq1z…</code> addresses.')
    page('download/', 'Download', 'Download BTCQ Core, Electrum-BTCQ or use the web wallet. Post-quantum btcq1z addresses, mainnet and testnet builds.', head + d)


def mining():
    head = phead('Mining', 'Mine BTCQ with any SHA-256 miner', 'BTCQ uses Bitcoin\'s proof of work, SHA-256d. Bitaxe, NerdQaxe, Antminer, Whatsminer or rented hashrate: point it at a pool with your own <code>btcq1z…</code> address as the username.')
    steps = f'''<section class="band" id="start">
  <div class="wrap">
    <span class="eyebrow">Start mining</span>
    <h2>Three steps</h2>
    <div class="split">
      <div>
        <div class="mn-steps" style="grid-template-columns:minmax(0,1fr);margin-top:0">
          <div class="mn-step"><span class="n">1</span><h3>Get an address</h3><p>Install a wallet and copy a <code>btcq1z…</code> address. Mined coins go straight to it.</p><a class="btn solid" href="/download/">Get the wallet</a></div>
          <div class="mn-step"><span class="n">2</span><h3>Point your miner at a pool</h3><p>Enter the stratum URL, your address as the username (add <code>.rig1</code> to name a worker) and any password.</p></div>
          <div class="mn-step"><span class="n">3</span><h3>Watch your blocks</h3><p>Follow your address on the explorer. Mined coins can be spent after 100 confirmations.</p><a class="btn" href="https://mainnet.btcquantumproof.com/">Explorer</a></div>
        </div>
      </div>
      <div>
        <div class="term">
          <div class="c"># Bitaxe / Antminer / Whatsminer</div>
          <div>url&nbsp;&nbsp;<span class="v">stratum+tcp://pool.btcquantumproof.com:3333</span></div>
          <div>user&nbsp;<span class="v">YOUR_BTCQ1Z_ADDRESS</span>.rig1</div>
          <div>pass&nbsp;x</div>
          <div class="c" style="margin-top:12px"># NiceHash / MiningRigRentals</div>
          <div>url&nbsp;&nbsp;<span class="v">stratum+tcp://pool.btcquantumproof.com:4334</span></div>
          <div class="c" style="margin-top:12px"># Testnet: ports 13333 and 14334, tbtcq1… address</div>
        </div>
        <p class="mn-note">The wallet has no built-in miner. Want to practise first? Use the <a href="https://pool.btcquantumproof.com/testnet/">testnet pool</a> and coins from the <a href="https://faucet.btcquantumproof.com/">faucet</a>.</p>
      </div>
    </div>
  </div>
</section>
'''
    pools = f'''<section class="band mistband" id="pools">
  <div class="wrap">
    <span class="eyebrow">Pools</span>
    <h2>Where to mine</h2>
    <p style="margin-top:14px;color:var(--soft)">Pools run by the project and by the community. Each block's pool is counted from the chain on the <a href="https://mainnet.btcquantumproof.com/pools">pools page</a> of the explorer, with stratum ports, fees and the last 24 hours' share.</p>
    <div class="cards">
      {card("BTCQ pool", "The project's pool, with port 3333 for ASICs and port 4334 for rented hashrate.", [("pool.btcquantumproof.com", "https://pool.btcquantumproof.com/")], "off")}
      {card("D1pool", "A community pool with BTCQ mining.", [("btcq.d1pool.com", "https://btcq.d1pool.com/")], "com")}
      {card("Kobold Pool", "A community pool with BTCQ mining.", [("koboldpool.com/btcq", "https://koboldpool.com/btcq/")], "com")}
      {card("SPP – SwitchPoolProfit", "A community pool with PPLNS (port 3351) and solo (port 3352), servers in Europe and North America.", [("switchpoolprofit.com", "https://switchpoolprofit.com/?btcq")], "com")}
    </div>
    <p class="disclaim">Community pools are run independently. Check their fees and terms before you mine there. Run a pool? Tell us on <a href="{DC_URL}" target="_blank" rel="noopener">Discord</a> to be listed.</p>
  </div>
</section>
'''
    merged = f'''<section class="band" id="merged">
  <div class="wrap">
    <span class="eyebrow">For Bitcoin pool operators</span>
    <h2>Merge-mine BTCQ alongside Bitcoin</h2>
    <div class="split">
      <div>
        <p>BTCQ accepts AuxPoW: a Bitcoin block header whose coinbase commits to a BTCQ block. A Bitcoin pool can add BTCQ to the work it already does, with the same hashrate and no extra hash cost: every share is checked against both targets, and Bitcoin mining is unchanged.</p>
        <p>Your miners get a second chain from the same work. It uses the Namecoin format that merge-mining pools already support, so if you merge-mine Namecoin today, BTCQ is a new entry in the same list.</p>
        <p>Every node and pool must run the <a href="https://github.com/btcqproof/bitcoin/releases/tag/mainnet-20261223">23 Dec 2026 build</a> or newer, which enforces the merged-mining header.</p>
        <div class="ctas"><a class="btn solid" href="{MM_GUIDE}">Merged mining guide</a><a class="btn" href="{DC_URL}" target="_blank" rel="noopener">Talk to us on Discord</a></div>
      </div>
      <dl class="spec">
        <dt>Format</dt><dd>AuxPoW, Namecoin style</dd>
        <dt>Chain ID</dt><dd><code>0x7333</code> (29491)</dd>
        <dt>Get work</dt><dd><code>createauxblock &lt;address&gt;</code></dd>
        <dt>Submit</dt><dd><code>submitauxblock &lt;hash&gt; &lt;auxpow&gt;</code></dd>
        <dt>Coinbase tag</dt><dd><code>fabe6d6d</code> + aux root, required, once</dd>
        <dt>RPC port</dt><dd><code>7332</code></dd>
        <dt>Payout</dt><dd>post-quantum <code>btcq1z…</code> address</dd>
      </dl>
    </div>
  </div>
</section>
'''
    page('mining/', 'Mining', 'Mine BTCQ with any SHA-256 miner, or add BTCQ to a Bitcoin pool through merged mining (AuxPoW, chain ID 0x7333).', head + steps + pools + merged)


def ecosystem():
    head = phead('Ecosystem', 'The BTCQ ecosystem', 'Wallets, explorers, pools and tools that work with BTCQ today, from the project and from the community. Everything listed runs on mainnet or the public testnet.')
    groups = [
        ('Wallets', 'Keep and spend BTCQ with post-quantum keys.', [
            card('BTCQ Core', 'The full node and desktop wallet, for Windows, macOS and Linux.', [('Download', '/download/'), ('Source', GH_URL)], 'off'),
            card('Electrum-BTCQ', 'A light wallet with 12-word seeds that starts in seconds.', [('Download', '/download/#electrum'), ('Source', 'https://github.com/btcqproof/electrum')], 'off'),
            card('Web wallet', 'Keys made and used only in your browser, from the same code as BTCQ Core.', [('Open', '/wallet/'), ('Source', 'https://github.com/btcqproof/website/tree/main/wallet')], 'off'),
        ]),
        ('Explorers', 'Look up blocks, transactions and addresses.', [
            card('Mainnet explorer', 'Blocks, mempool, addresses, pools and network status.', [('Open', 'https://mainnet.btcquantumproof.com/'), ('Pools', 'https://mainnet.btcquantumproof.com/pools'), ('Status', 'https://mainnet.btcquantumproof.com/status')], 'off'),
            card('Testnet explorer', 'The same explorer for the public test network.', [('Open', 'https://explorer.btcquantumproof.com/'), ('Join the testnet', 'https://testnet.btcquantumproof.com/')], 'off'),
        ]),
        ('Mining pools', 'Point any SHA-256 miner at one of these. See the <a href="/mining/">mining guide</a>.', [
            card('BTCQ pool', 'The project\'s pool, with ports for ASICs and for rented hashrate.', [('Open', 'https://pool.btcquantumproof.com/')], 'off'),
            card('D1pool', 'A community pool with BTCQ mining.', [('Open', 'https://btcq.d1pool.com/')], 'com'),
            card('Kobold Pool', 'A community pool with BTCQ mining.', [('Open', 'https://koboldpool.com/btcq/')], 'com'),
            card('SPP – SwitchPoolProfit', 'A community pool with PPLNS and solo, servers in Europe and North America.', [('Open', 'https://switchpoolprofit.com/?btcq')], 'com'),
        ]),
        ('Trading', 'Ways to exchange BTCQ.', [
            card('BTCQ Swap', 'BTC ⇄ BTCQ atomic swaps between two people: on-chain contracts, no custodian, in your browser.', [('Open', '/swap/'), ('Source', 'https://github.com/btcqproof/website/tree/main/swap')], 'off'),
            card('Xendris', 'An exchange that lists BTCQ, on its own initiative.', [('xendris.com', 'https://xendris.com/'), ('X', 'https://x.com/Xendris_com')], 'com'),
        ], '<p class="disclaim">Exchanges are independent services, listed for information only. The project sells no coins and does not endorse any exchange: check who you deal with before you trade.</p>'),
        ('Infrastructure', 'Services that wallets and nodes use.', [
            card('Electrum server', 'Serves Electrum-BTCQ and the web wallet, over TLS.', [('electrum.btcquantumproof.com', '/download/#electrum'), ('Source', 'https://github.com/btcqproof/electrumx')], 'off'),
            card('DNS seed', 'Helps new nodes find peers: <code>seed.btcquantumproof.com</code>.', [('Run a node', '/download/')], 'off'),
            card('Testnet faucet', 'Free test coins for trying wallets, swaps and mining.', [('Open', 'https://faucet.btcquantumproof.com/')], 'off'),
        ]),
        ('Community', 'Where the project is discussed.', [
            card('Discord', 'Chat with miners, pool operators and developers.', [('Join', DC_URL)], 'off'),
            card('X', 'Announcements and updates.', [('@btcqproof', X_URL)], 'off'),
            card('Bitcointalk', 'The announcement thread and release notes.', [('Read', BT_URL)], 'off'),
            card('GitHub', 'All the code, issues and releases.', [('btcqproof', 'https://github.com/btcqproof')], 'off'),
        ]),
    ]
    body = ''
    for g in groups:
        name, intro, cards = g[0], g[1], g[2]
        tail = g[3] if len(g) > 3 else ''
        gid = name.lower().replace(' ', '-')
        body += f'<div class="group" id="{gid}"><h2>{name}</h2><p>{intro}</p><div class="cards">{"".join(cards)}</div>{tail}</div>\n'
    add = f'''<div class="group" id="add"><div class="card" style="background:var(--o-mist);border-color:#FBD9B5"><h3>Built something for BTCQ?</h3><p>A wallet, a pool, an explorer, a tool or a service that runs on mainnet or the testnet: tell us on <a href="{DC_URL}" target="_blank" rel="noopener">Discord</a> or open an issue on <a href="https://github.com/btcqproof/website/issues">GitHub</a> and we will add it here.</p></div></div>'''
    page('ecosystem/', 'Ecosystem', 'Wallets, explorers, pools, swaps and tools for BTCQ, from the project and the community.', head + f'<section class="band"><div class="wrap">{body}{add}</div></section>\n')


def learn():
    head = phead('Learn', 'How BTCQ works', 'Why post-quantum signatures matter, what BTCQ changes from Bitcoin and what it keeps, its parameters, its genesis block and how it got here.')
    page('learn/', 'Learn', 'Why BTCQ uses post-quantum ML-DSA signatures, what changes from Bitcoin, network parameters, the genesis block and the roadmap.',
         head + part('why') + part('how') + part('params') + part('genesis') + part('roadmap') + part('end'))


# ---- the same menu for the other BTCQ sites (explorers, pool, faucet, testnet page) ----
# assets/sub/nav.js writes the menu at the top of their pages; assets/sub/theme.css restyles them.
SITE = 'https://btcquantumproof.com'


def absolute(href):
    return SITE + href if href.startswith('/') else href


def subnav():
    out = []
    for label, items in MENU:
        links = []
        for it in items:
            if it is None:
                links.append('<hr>')
            else:
                href, title, desc = it
                links.append(f'<a href="{absolute(href)}"><b>{title}</b><span>{desc}</span></a>')
        out.append(f'<div class="bq-dd"><button type="button" aria-expanded="false">{label}</button><div class="bq-sub">{"".join(links)}</div></div>')
    html = f'''<header class="bq-nav"><div class="bq-wrap"><a class="bq-logo" href="{SITE}/"><img src="/_new/brand/btcq-logo.svg" alt="BTCQ, Bitcoin Quantum Proof" width="135" height="40"></a><span class="bq-flag" hidden></span><button class="bq-tog" type="button" aria-expanded="false" aria-label="Menu"><span></span></button><nav class="bq-menu" aria-label="Main">{"".join(out)}<a class="bq-top" href="{GH_URL}">GitHub</a><span class="bq-soc"><a class="bq-si" href="{X_URL}" target="_blank" rel="noopener" aria-label="BTCQ on X" title="X">{X}</a><a class="bq-si" href="{DC_URL}" target="_blank" rel="noopener" aria-label="BTCQ on Discord" title="Discord">{DC}</a><a class="bq-si" href="{BT_URL}" target="_blank" rel="noopener" aria-label="BTCQ on Bitcointalk" title="Bitcointalk">{BT}</a></span><a class="bq-cta" href="{SITE}/download/">Get the wallet</a></nav></div></header>'''
    import json
    with open(os.path.join(ROOT, '_src', 'subnav.tmpl.js')) as f:
        js = f.read().replace('__MENU__', json.dumps(html))
    os.makedirs(os.path.join(ROOT, 'assets', 'sub'), exist_ok=True)
    with open(os.path.join(ROOT, 'assets', 'sub', 'nav.js'), 'w') as f:
        f.write(js)


BRAND_FILES = [
    ('Logo', 'btcq-logo.svg', 'Full logo for light backgrounds', [('SVG', 'btcq-logo.svg'), ('PNG on white', 'btcq-wordmark-light-bg-1000x400.png')], False),
    ('Logo, dark', 'btcq-logo-dark.svg', 'Full logo for dark backgrounds', [('SVG', 'btcq-logo-dark.svg'), ('PNG on navy', 'btcq-wordmark-dark-bg-1000x400.png')], True),
    ('Mark', 'btcq-mark.svg', 'The symbol alone, transparent background', [('SVG', 'btcq-mark.svg'), ('PNG 512', 'btcq-logo-512.png'), ('PNG 1024', 'btcq-logo-1024.png')], False),
    ('Avatar', 'btcq-avatar-1024.png', 'Profile picture for X, Discord, GitHub, Telegram', [('PNG 1024×1024', 'btcq-avatar-1024.png')], False),
    ('X header', 'x-header-1500x500.png', 'Header image for the X profile', [('PNG 1500×500', 'x-header-1500x500.png')], True),
    ('Discord banner', 'discord-banner-960x540.png', 'Server banner and invite background', [('PNG 960×540', 'discord-banner-960x540.png')], True),
]


def brand():
    head = phead('Brand', 'Logos and images', 'The BTCQ logo, avatar and banners, free to use when you write about BTCQ or list it. Please keep the colours and proportions as they are.')
    cards = ''
    for title, preview, desc, files, dark in BRAND_FILES:
        bg = '#0B1520' if dark else '#F6F7F8'
        links = ''.join(f'<a href="/brand/{f}" download>{label}</a>' for label, f in files)
        cards += (f'<div class="card"><div style="background:{bg};border-radius:12px;aspect-ratio:16/9;display:grid;place-items:center;overflow:hidden">'
                  f'<img src="/brand/{preview}" alt="{title}" style="max-width:80%;max-height:128px;width:auto;height:auto"></div>'
                  f'<h3>{title}</h3><p>{desc}</p><div class="links">{links}</div></div>')
    colours = ''.join(f'<div class="card"><div style="height:64px;border-radius:10px;background:{c};border:1px solid #E6E8EB"></div><h3>{n}</h3><p><code>{c}</code></p></div>'
                      for n, c in [('Orange', '#FD7D01'), ('Navy', '#0B1520'), ('Orange text', '#B35400'), ('White', '#FFFFFF')])
    body = f"""<section class="band"><div class="wrap">
  <div class="ctas" style="margin-top:0"><a class="btn solid" href="/brand/btcq-brand-kit.zip" download>Download everything (.zip)</a></div>
  <div class="cards">{cards}</div>
  <div class="group"><h2>Colours</h2><p>Orange is for fills and the logo; for orange text on white use the darker orange. Headings are set in Montserrat, text in Inter.</p><div class="cards">{colours}</div></div>
</div></section>
"""
    page('brand/', 'Brand', 'The BTCQ logo, avatar and banners to download: SVG and PNG.', head + body)


def privacy():
    body = part('privacy')
    page('privacy.html', 'Privacy and contact', 'How btcquantumproof.com handles visitor data, and how to contact the BTCQ project.',
         f'<section class="band"><div class="wrap prose">{body}</div></section>\n')


if __name__ == '__main__':
    home(); download(); mining(); ecosystem(); learn(); privacy(); brand(); subnav()
    print('built index.html, download/, mining/, ecosystem/, learn/')
