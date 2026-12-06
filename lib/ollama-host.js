/**
 * Ollama サーバーの居場所を追いかける（IP アドレスが変わっても、同じネットワークの中なら見つけ直す）
 *
 * 探す順番（最初に答えたものを使う。答えたものは覚えておく）:
 *   1. 前回うまくいった接続先（%APPDATA%\SEDAkiji\ollama-host.json。GitHub には載せない）
 *   2. .env の OLLAMA_HOST（IP でも名前でもよい）
 *   3. 名前での引き直し。覚えている名前（OLLAMA_HOST が名前ならそれ、IP なら前回の逆引きの名前）を DNS で引き直す
 *   4. この PC のネットワークの中を、同じポート（既定 11434）で探す（/api/tags が答え、使いたいモデルが入っているもの）
 *
 * 範囲はこの PC がつながっているネットワーク（同じセグメント）だけ。ほかのネットワークは探さない。
 * 見つけた別のサーバーが「自分の Ollama」とは限らないので、探して見つけたものは、使いたいモデルが入っているときだけ採る。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const dns = require('dns').promises;

const DEFAULT_PORT = 11434;

function stateFile() {
  const dir = process.env.SEDAKIJI_STATE_DIR || path.join(process.env.APPDATA || os.homedir(), 'SEDAkiji');
  return path.join(dir, 'ollama-host.json');
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; }
}

function saveState(s) {
  const f = stateFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(s, null, 2), 'utf8');
}

const isIPv4 = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);

function normalize(url) {
  const u = String(url || '').trim().replace(/\/+$/, '');
  if (!u) return '';
  return /^https?:\/\//i.test(u) ? u : 'http://' + u;
}

/** base に問い合わせ、入っているモデル名の一覧を返す。届かなければ null */
async function probe(base, timeoutMs, fetchFn) {
  try {
    const res = await (fetchFn || fetch)(base + '/api/tags', { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const json = await res.json();
    if (!Array.isArray(json.models)) return null;
    return json.models.map((m) => m.name);
  } catch {
    return null;
  }
}

/** この PC のネットワーク（IPv4）の、探す相手のアドレス一覧。範囲は最大 1,022 台（/22）まで */
function subnetAddresses(interfaces) {
  const out = [];
  const nets = interfaces || os.networkInterfaces();
  Object.keys(nets).forEach((name) => {
    (nets[name] || []).forEach((n) => {
      if (n.family !== 'IPv4' && n.family !== 4) return;
      if (n.internal || !n.netmask) return;
      const ip = n.address.split('.').reduce((a, b) => (a << 8) + Number(b), 0) >>> 0;
      const mask = n.netmask.split('.').reduce((a, b) => (a << 8) + Number(b), 0) >>> 0;
      let prefix = 0;
      for (let b = 31; b >= 0 && (mask >>> b) & 1; b--) prefix++;
      if (prefix < 22) prefix = 22;   // 大きすぎるネットワークは、自分の周りの /22 だけ
      if (prefix >= 31) return;
      const m = (0xFFFFFFFF << (32 - prefix)) >>> 0;
      const net = (ip & m) >>> 0;
      const bcast = (net | (~m >>> 0)) >>> 0;
      for (let a = net + 1; a < bcast; a++) {
        if (a === ip) continue;
        out.push([(a >>> 24) & 255, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.'));
      }
    });
  });
  return Array.from(new Set(out));
}

/** 並べた相手に、同時に concurrency 件ずつ聞く。条件に合うものが見つかった時点で打ち切る */
async function scan(addresses, port, wanted, opts) {
  const o = { concurrency: 48, timeoutMs: 700, fetchFn: null };
  Object.keys(opts || {}).forEach((k) => { if (opts[k] !== undefined) o[k] = opts[k]; });
  const found = [];
  let i = 0;
  async function worker() {
    while (i < addresses.length && found.length === 0) {
      const ip = addresses[i++];
      const base = 'http://' + ip + ':' + port;
      const models = await probe(base, o.timeoutMs, o.fetchFn);
      if (models && (wanted.length === 0 || wanted.some((w) => models.includes(w)))) found.push({ url: base, models });
    }
  }
  await Promise.all(Array.from({ length: o.concurrency }, worker));
  return found[0] || null;
}

async function reverseName(ip) {
  try {
    const names = await dns.reverse(ip);
    return names && names[0] ? names[0] : '';
  } catch { return ''; }
}

/**
 * 使う接続先を決める。返り値は {url, via, models, previous} か、見つからなければ null。
 *   configured … .env の OLLAMA_HOST（なくてもよい）
 *   wanted … 使いたいモデルの名前（探して見つけたものはこれが1つでも入っているときだけ採る）
 *   opts.log … 経過の出力先
 *   opts.noScan … true なら、ネットワークの中を探さない
 */
async function resolve(configured, wanted, opts = {}) {
  const log = opts.log || (() => {});
  const probeMs = opts.probeMs || 4000;
  const f = opts.fetchFn || null;
  const saved = loadState();
  const tried = new Set();
  const tryUrl = async (url, via) => {
    url = normalize(url);
    if (!url || tried.has(url)) return null;
    tried.add(url);
    const models = await probe(url, probeMs, f);
    return models ? { url, via, models } : null;
  };
  const finish = (hit) => {
    const u = new URL(hit.url);
    const prevUrl = saved.url || '';
    const next = { url: hit.url, port: u.port || String(DEFAULT_PORT), name: isIPv4(u.hostname) ? (saved.name || '') : u.hostname, foundAt: new Date().toISOString(), via: hit.via };
    hit.previous = prevUrl;
    if (prevUrl !== hit.url || !saved.name) {
      const done = (name) => { if (name) next.name = name; try { saveState(next); } catch (e) { log('  接続先を覚えられませんでした: ' + e.message); } return hit; };
      return isIPv4(u.hostname) && !next.name ? (opts.reverse || reverseName)(u.hostname).then(done) : done('');
    }
    return hit;
  };

  let hit = await tryUrl(saved.url, 'saved') || await tryUrl(configured, 'configured');
  if (hit) return finish(hit);

  // 名前の引き直し
  const names = [];
  try { const u = new URL(normalize(configured)); if (u.hostname && !isIPv4(u.hostname)) names.push(u.hostname); } catch { /* 無視 */ }
  if (saved.name) names.push(saved.name);
  let port = String(saved.port || DEFAULT_PORT);
  try { const u = new URL(normalize(configured)); if (u.port) port = u.port; } catch { /* 無視 */ }
  for (const name of Array.from(new Set(names))) {
    try {
      const addr = await dns.lookup(name, { family: 4 });
      hit = await tryUrl('http://' + addr.address + ':' + port, 'dns');
      if (hit) { log('  名前 ' + name + ' を引き直して見つけました: ' + hit.url); return finish(hit); }
    } catch { /* 引けない */ }
  }

  if (opts.noScan) return null;

  // この PC の中、次にネットワークの中を探す
  const local = await scan(['127.0.0.1'], port, wanted, { fetchFn: f, timeoutMs: 700 });
  if (local) { log('  この PC の Ollama を見つけました: ' + local.url); return finish(Object.assign(local, { via: 'scan' })); }
  const addrs = (opts.addresses || subnetAddresses(opts.interfaces)).filter((a) => !tried.has('http://' + a + ':' + port));
  log('  Ollama の接続先が変わったかもしれません。ネットワークの中を探します（' + addrs.length + ' 台、ポート ' + port + '）');
  const found = await scan(addrs, port, wanted, { fetchFn: f, concurrency: opts.concurrency, timeoutMs: opts.scanTimeoutMs || 700 });
  if (found) {
    log('  見つけました: ' + found.url + '（入っているモデル: ' + found.models.join(', ') + '）');
    return finish(Object.assign(found, { via: 'scan' }));
  }
  return null;
}

module.exports = { resolve, probe, scan, subnetAddresses, normalize, loadState, saveState, stateFile, DEFAULT_PORT };
