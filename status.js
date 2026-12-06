/**
 * 貯めた記事の状況を出す（アプリ SEDAkiji が読む。手でも使える）
 *
 *   node status.js          人が読める形で出す
 *   node status.js --json   JSON で出す（SEDAkiji 用。標準出力にはこの JSON だけを出す）
 *
 * 何も書き換えない。
 */
const config = require('./config');
const store = require('./lib/store');
const figure = require('./lib/figure');
const { nowStamp } = require('./lib/text');

const JSON_MODE = process.argv.includes('--json');

function main() {
  const ledger = store.loadLedger();
  const posted = store.loadPosted();
  const waitingIds = store.queue(ledger, posted);
  const next = store.nextToPost(waitingIds, figure.isPostable, figure.resultsHaveNumbers);

  const counts = {};
  Object.values(ledger.papers).forEach((p) => { counts[p.status] = (counts[p.status] || 0) + 1; });

  const row = (id) => {
    const p = ledger.papers[id] || {};
    return {
      id,
      title: p.titleJa || p.title || '',
      status: p.status || '',
      hasFigure: figure.hasFigure(id),
      postable: figure.isPostable(id),
      model: p.model || '',
      createdAt: p.createdAt || '',
      note: p.note || ''
    };
  };

  const waiting = waitingIds.map(row);
  const review = Object.keys(ledger.papers).filter((id) => ledger.papers[id].status === store.STATUS.REVIEW).map(row);
  const sent = Object.entries(posted).filter(([, v]) => v && v.wpSentAt).sort((a, b) => String(a[1].wpSentAt).localeCompare(String(b[1].wpSentAt)));
  const last = sent.length ? sent[sent.length - 1] : null;
  const today = nowStamp().slice(0, 10);

  const out = {
    now: nowStamp(),
    target: config.backlogTarget,
    maxPerRun: config.maxPerRun,
    waiting,
    review,
    nextToPost: next.id,
    withoutFigure: waiting.filter((w) => !w.postable).length,
    counts,
    postedTotal: sent.length,
    sentToday: store.sentToday(posted, today),
    last: last ? { id: last[0], at: last[1].wpSentAt, subject: last[1].subject || '' } : null
  };

  if (JSON_MODE) {
    process.stdout.write(JSON.stringify(out));
    return;
  }
  console.log('投稿待ち ' + waiting.length + ' 本（目標 ' + out.target + ' 本、図が無い ' + out.withoutFigure + ' 本）');
  console.log('確認待ち（review） ' + review.length + ' 本 / 投稿済み ' + out.postedTotal + ' 本 / 今日の投稿: ' + (out.sentToday || 'まだ'));
  if (out.last) console.log('最後の投稿: ' + out.last.at + ' ' + out.last.subject);
  waiting.forEach((w) => console.log('  待ち ' + w.id + ' ' + (w.postable ? '図あり' : '図なし') + ' ' + w.title));
  review.forEach((w) => console.log('  確認 ' + w.id + ' ' + w.title + ' … ' + w.note.slice(0, 80)));
}

try {
  main();
} catch (e) {
  console.error('失敗: ' + (e.stack || e.message));
  process.exitCode = 1;
}
