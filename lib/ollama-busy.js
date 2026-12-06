/**
 * Ollama が、ほかのアプリに使われている最中かを見分ける（使われている間は、こちらから仕事を投げない）
 *
 * Ollama には「いま処理中の要求の数」を返す API が無い。代わりに GET /api/ps（読み込み中のモデルの一覧）の
 * expires_at を使う。expires_at は「最後に使われた時刻 + keep_alive」なので、そこから最後に使われた時刻を逆算できる。
 *   ・自分が最後に使ってから expires_at が延びていれば、あとから誰かが使った
 *   ・自分が使っていないモデルは、最後に使われた時刻が直近ならば、使われている最中とみなす
 * 限界（確かめた事実ではなく、仕組みからの推測）:
 *   ・他のアプリの1回の処理が idle の秒数より長いと、途中から「空いている」と見えてしまう（expires_at は要求の開始と終了で更新されるため）
 *   ・他のアプリの keep_alive が既定（5分）でないと、最後に使われた時刻がずれる（config.ollama.assumedKeepAliveMs で合わせる）
 *   ・keep_alive が無期限（-1）のモデルは、この方法では使用中かどうか分からない（空いているとみなす）
 */

function parseMs(s) {
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : NaN;
}

/**
 * ps: /api/ps の応答（{models:[{name, expires_at}]}）。serverNow: サーバーの現在時刻（ミリ秒。応答の Date ヘッダー）
 * own: {モデル名: 自分が最後に使い終えた時刻（ミリ秒）}。cfg: {keepAliveMs, assumedKeepAliveMs, idleMs, toleranceMs}
 * 返り値: 使われている最中なら {busy: true, model, idleInMs}（あと何ミリ秒で空くとみなせるか）、空いていれば {busy: false}
 */
function judge(ps, serverNow, own, cfg) {
  const tol = cfg.toleranceMs == null ? 15000 : cfg.toleranceMs;
  let worst = null;
  ((ps && ps.models) || []).forEach((m) => {
    const exp = parseMs(m.expires_at);
    if (!Number.isFinite(exp)) return;
    if (exp - serverNow > 24 * 3600 * 1000) return;   // 無期限（-1）。見分けられない
    const name = m.name || m.model;
    const mine = own[name];
    let lastUse;
    if (mine) {
      // 自分が使い終えたときの expires_at は（終えた時刻 + 自分の keep_alive）。それより延びていれば、あとから誰かが使った
      if (exp <= mine + cfg.keepAliveMs + tol) return;
      lastUse = exp - cfg.assumedKeepAliveMs;
    } else {
      lastUse = exp - cfg.assumedKeepAliveMs;
    }
    const idleAt = lastUse + cfg.idleMs;
    if (serverNow < idleAt && (!worst || idleAt > worst.idleAt)) worst = { busy: true, model: name, idleAt };
  });
  return worst ? { busy: true, model: worst.model, idleInMs: worst.idleAt - serverNow } : { busy: false };
}

/**
 * 空くまで待つ。空いていればすぐ返る。maxWaitMs を超えたら {busy: true, gaveUp: true} を返す。
 * getPs() は {ps, serverNow} を返す。届かないときは投げてよい（呼び出し側が接続先の探し直しをする）
 */
async function waitUntilIdle(getPs, own, cfg, io) {
  const log = (io && io.log) || (() => {});
  const sleep = (io && io.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const nowFn = (io && io.now) || Date.now;
  const started = nowFn();
  let announced = false;
  for (;;) {
    const { ps, serverNow } = await getPs();
    const j = judge(ps, serverNow, own, cfg);
    if (!j.busy) return { busy: false, waitedMs: nowFn() - started };
    if (nowFn() - started >= cfg.maxWaitMs) return { busy: true, gaveUp: true, model: j.model, waitedMs: nowFn() - started };
    if (!announced) {
      log('  Ollama は他のアプリが使っているようです（' + j.model + '）。空くまで待ちます（最長 ' + Math.round(cfg.maxWaitMs / 60000) + ' 分）');
      announced = true;
    }
    await sleep(Math.min(cfg.pollMs, Math.max(1000, j.idleInMs)));
  }
}

module.exports = { judge, waitUntilIdle };
