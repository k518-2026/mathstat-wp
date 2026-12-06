/**
 * Ollama の接続先を確かめる（アプリ SEDAkiji の「道具の確認」から呼ぶ。手でも使える）
 *
 *   node ollama-check.js
 *
 * 接続先が変わっていたら、同じネットワークの中を探して見つけ直し、覚える（lib/ollama-host.js）。
 * 使いたいモデルが入っているか、いまほかのアプリが使っていそうかも出す。何も生成しない（仕事は投げない）。
 * 見つからなければ終了コード 1。
 */
require('./lib/env').loadEnv();
const config = require('./config');
const host = require('./lib/ollama-host');
const busy = require('./lib/ollama-busy');

async function main() {
  const found = await host.resolve(config.ollama.host, config.ollama.models, { log: (m) => console.log(m), noScan: !config.ollama.discover });
  if (!found) {
    console.log('NG Ollama が見つかりません（設定: ' + (config.ollama.host || '未設定') + '）。サーバーが起動していて、同じネットワークにあるか確かめてください。');
    process.exitCode = 1;
    return;
  }
  const how = { saved: '前回の接続先', configured: '.env の OLLAMA_HOST', dns: '名前の引き直し', scan: 'ネットワークの中で探して見つけた' }[found.via] || found.via;
  console.log('OK Ollama: ' + found.url + '（' + how + (found.previous && found.previous !== found.url ? '。前回は ' + found.previous : '') + '）');
  const usable = config.ollama.models.filter((m) => found.models.includes(m));
  console.log((usable.length ? 'OK' : 'NG') + ' 使うモデル: ' + (usable.join(', ') || '入っていません（設定: ' + config.ollama.models.join(', ') + '）'));
  try {
    const res = await fetch(found.url + '/api/ps', { signal: AbortSignal.timeout(5000) });
    const t = Date.parse(res.headers.get('date') || '');
    const j = busy.judge(await res.json(), Number.isFinite(t) ? t : Date.now(), {}, config.ollama);
    console.log(j.busy ? '注意 ほかのアプリが使っているようです（' + j.model + '）。作る処理は、空くまで待ちます（あと約 ' + Math.ceil(j.idleInMs / 1000) + ' 秒）'
                       : 'OK いまは使われていないようです');
  } catch (e) {
    console.log('注意 使用状況を取れませんでした: ' + e.message);
  }
  if (!usable.length) process.exitCode = 1;
}

main().catch((e) => { console.error('失敗: ' + (e.stack || e.message)); process.exitCode = 1; });
