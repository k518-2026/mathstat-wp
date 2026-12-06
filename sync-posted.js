/**
 * data/posted.json の変更を、衝突しないように GitHub へ送る（GitHub Actions だけで使う）
 *
 *   node sync-posted.js "コミットメッセージ"
 *
 * これまでの `git pull --rebase` + `git push` は、2つの実行が同時に posted.json を書くと衝突し、
 * 告知の記録が消えた（2026-12-04・12-05。Bluesky への告知は済んでいるのに記録の保存だけ失敗）。
 * 記録が消えると、次の実行で同じ記事をもう一度告知する。
 *
 * そこで、この実行で書いた posted.json を取っておき、リモートの最新に合わせたうえで、
 * 記事ごとに混ぜ（store.mergePosted）、送る。送れなければ最新を取り直してやり直す（最大 6 回）。
 * 手元の PC で動かすと作業中の変更を捨ててしまうので、GitHub Actions 以外では動かない。
 */
const { execFileSync } = require('child_process');
const store = require('./lib/store');
const config = require('./config');

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (process.env.GITHUB_ACTIONS !== 'true') {
    console.error('GitHub Actions の外では動かしません（作業中の変更を捨てるため）。');
    process.exitCode = 1;
    return;
  }
  const message = process.argv[2] || 'Update posted.json';
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const ours = store.loadPosted();

  for (let attempt = 1; attempt <= 6; attempt++) {
    git('fetch', 'origin', branch);
    git('reset', '--hard', 'origin/' + branch);
    const theirs = store.loadPosted();
    const merged = store.mergePosted(theirs, ours);
    if (JSON.stringify(merged) === JSON.stringify(theirs)) {
      console.log('記録は最新と同じです（送るものはありません）。');
      return;
    }
    store.savePosted(merged);
    git('add', config.paths.posted);
    git('commit', '-m', message);
    try {
      git('push', 'origin', 'HEAD:' + branch);
      console.log('記録を保存しました（' + attempt + ' 回目）: ' + git('log', '-1', '--format=%h %s'));
      return;
    } catch (e) {
      console.warn('push に失敗（' + attempt + ' 回目）。最新を取り直してやり直します: ' + String(e.stderr || e.message).split('\n')[0]);
      await sleep(attempt * 3000);
    }
  }
  console.error('記録を 6 回やり直しても保存できませんでした。data/posted.json を確かめてください。');
  process.exitCode = 1;
}

main().catch((e) => {
  console.error('失敗: ' + (e.stack || e.message));
  process.exitCode = 1;
});
