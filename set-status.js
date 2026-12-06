/**
 * 確認待ち（review）の記事の扱いを決める。台帳（data/ledger.json）の status を書き換える（アプリ SEDAkiji から呼ぶ）
 *
 *   node set-status.js <論文ID> ready     確かめたので、投稿待ちに戻す
 *   node set-status.js <論文ID> skipped   使わない（投稿待ちに入れない。二度と取りに行かない）
 *
 * 変えられるのは、いまの status が review のものだけ。投稿済みの記事・投稿待ちの記事は変えない
 * （間違えて投稿待ちを消さないため）。GitHub へは送らない（アプリの「GitHub へ送る」で送る）。
 */
const store = require('./lib/store');
const { nowStamp } = require('./lib/text');

const [id, to] = process.argv.slice(2);
const ALLOWED = { ready: store.STATUS.READY, skipped: store.STATUS.SKIPPED };

function main() {
  if (!id || !ALLOWED[to]) {
    console.error('使い方: node set-status.js <論文ID> ready|skipped');
    process.exitCode = 2;
    return;
  }
  const ledger = store.loadLedger();
  const posted = store.loadPosted();
  const rec = ledger.papers[id];
  if (!rec) { console.error('台帳に ' + id + ' がありません。'); process.exitCode = 1; return; }
  if (posted[id] && posted[id].wpSentAt) { console.error(id + ' はすでに投稿済みです（' + posted[id].wpSentAt + '）。変えません。'); process.exitCode = 1; return; }
  if (rec.status !== store.STATUS.REVIEW) {
    console.error(id + ' の status は ' + rec.status + ' です。変えられるのは review のものだけです。');
    process.exitCode = 1;
    return;
  }
  if (to === 'ready' && !store.loadArticle(id)) { console.error(id + ' の記事のファイルがありません。'); process.exitCode = 1; return; }
  rec.status = ALLOWED[to];
  rec.note = ((rec.note || '') + ' / ' + nowStamp() + ' 人が確かめて ' + to + ' にした').replace(/^ \/ /, '');
  store.saveLedger(ledger);
  console.log(id + ' を ' + to + ' にしました。');
}

main();
