/**
 * 研究の流れ図を描く道具（LuaLaTeX・pdftoppm・pdftotext・日本語フォント）が動くかを確かめる
 *
 *   node check-toolchain.js
 *
 * 記事づくり（generate.yml）の最初に動かす。道具が足りないまま言語モデルの API を使い切るのを防ぐため。
 * 見本の図を1枚描き、PNG が実際にできて、ある程度の大きさがあることまで確かめる。何も保存しない（figures/_build だけ使う）。
 */
const { execFileSync } = require('child_process');
const config = require('./config');
const figure = require('./lib/figure');

const SAMPLE = {
  target: ['小学4年生 120名（日本）'],
  conditions: ['指導法（2群）', '事前の学力'],
  measures: ['算数テスト（30点満点）'],
  results: ['指導法の違いで平均点に差（p < .05）']
};
const META = { authors: ['Sample Author'], authorCount: 2, year: '2026' };

/** コマンドが動くか。poppler の -v は版を標準エラーに出して 0 以外で終わることがあるので、出力の文字で見る */
function runs(cmd, args) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return out.split(/\r?\n/)[0] || 'ok';
  } catch (e) {
    const text = String(e.stderr || '') + String(e.stdout || '');
    return /version|\d+\.\d+/i.test(text) ? text.split(/\r?\n/)[0] : null;
  }
}

let failed = false;
const report = (name, ok, detail) => {
  console.log((ok ? 'OK  ' : 'NG  ') + name + (detail ? '  ' + detail : ''));
  if (!ok) failed = true;
};

report('pdftotext（論文の本文を取り出す）', !!runs(config.pdftotext, ['-v']));
report('lualatex', !!runs(config.figure.lualatex, ['--version']));
report('pdftoppm', !!runs(config.figure.pdftoppm, ['-v']));

try {
  const png = figure.renderPng(SAMPLE, 'toolchain-check', META);
  const isPng = png.length > 8 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47;
  report('見本の図を描く', isPng && png.length > 5000, png.length + ' バイト');
} catch (e) {
  report('見本の図を描く', false, e.message);
}

if (failed) {
  console.error('\n図を描く道具が足りません。上の NG を直してください。');
  process.exitCode = 1;
}
