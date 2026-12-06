# mathstat-wp

算数・数学教育を統計的に分析した海外の論文を、被引用数の多い順に選んで6つの観点で紹介する記事を作り、
WordPress（[教育情報分析研究会 SEDA](https://seda2026.wordpress.com/)）へ毎朝1本投稿し、Bluesky で告知する仕組みです。

Google Apps Script 版（PaperIntro / MathStat）の後継です。2026年10月に、役割を2つに分けました。

| 役割 | 動く場所 | ファイル |
|---|---|---|
| (1) 論文を探して記事を作り、貯める（1回に最大3本・貯まりが10本に満たない分だけ） | 手元の Windows PC（アプリ SEDAkiji。自動実行はタスク スケジューラー） | `generate.js` |
| 貯めた記事を WordPress へメールで投稿する（毎朝 5:47 に1本） | GitHub Actions | `publish.js`、`.github/workflows/publish.yml` |
| WordPress に出た記事を Bluesky で告知する | GitHub Actions | `announce.js`、`.github/workflows/announce.yml` |

## 記事の作り方

1. OpenAlex で、オープンアクセス・英語・学術誌の論文を被引用数の多い順に探す（条件は `config.js`）
2. 本文の PDF を取り、`pdftotext` で文字にする
3. 言語モデルに6観点の記事を書かせる。論文の全文を1回で読ませる。使う順番は次のとおり（記事も図も短い問い合わせも同じ順）
   1. **Ollama**（接続先は `.env` の `OLLAMA_HOST`。モデルは `gemma4:12b`、次に `qwen3.5:9b`。無料・手元）
   2. （2026-12-06 から既定では使わない。サーバーが無くなった。`.env` に `LMSTUDIO_ENABLED=1` のときだけ）**LM Studio など OpenAI 互換の API**（接続先は `.env` の `LMSTUDIO_HOST`。モデルは `google/gemma-4-12b-qat`、次に `google/gemma-4-26b-a4b-qat`。入っていなければサーバーが返すモデルを順に最大2個）
   3. **外部 API**: Gemini（無料。`gemini-3.6-flash` → `gemini-3.8-flash` → `gemini-3.5-flash` → `gemini-3.7-flash` の順。混雑・上限なら次のモデルへ）→ Claude（従量課金。`claude-sonnet-5`、effort は medium）。手元の2台が起動していないときの第3候補
   手元の2台は、起動していなければ（届かなければ）その実行では飛ばして次へ回します。
4. 手元のモデルが書いた記事は、数値が論文の本文にあるかをプログラムで照合し、無ければ使わず次の候補で書き直します。
   テーマに合うかは、問いを分けて「はい／いいえ」で答えさせて決めます
5. **研究の流れ図**を作る（下の「図」）
6. `articles/<論文ID>.json` と `images/<論文ID>.png` に保存し、`data/ledger.json` に記録して GitHub に push する

投稿待ちが10本（10日分）あれば作りません。PC が数日止まっても、貯めた分で投稿は続きます。

## 図

記事に付ける画像は、**この PC の LuaLaTeX で作る「研究の流れ図」だけ**です（Pixabay の写真は使いません。
イメージよりも、具体的な研究手法の図のほうが価値があるため）。

- 言語モデルが記事の本文から4つの欄（対象／条件・変数／測定・手順／分析と結果）の短い語句を出し、固定のひな形で描きます
- 数値は記事にあるものだけを使い、プログラムで照合します。図には「概念図（実際のデータの図ではありません）」と入れます
- 図が無い記事は、**図ができるまで投稿しません**。記事づくりの実行のたびに、図の無い投稿待ちの記事へ作り直します
- 図には**調査人数（N数）を必ず入れます**（対象の欄。論文の本文の人数。メタ分析なら研究の数）
- 手で作るとき: `node make-figures.js`（`--id=W…`、`--force`、`--dry`）。一覧で見るとき: `node figures/make-sheet.js`
- 人が項目を書いて作るとき: `node make-figures.js --id=W… --from=<項目のJSON>`。各項目の根拠の文が論文の本文にあるかを照合し、通らなければ何も保存しません
- LaTeX が要るのはこの PC だけです（TeX Live と LuaTeX-ja）。GitHub Actions は PNG を添付するだけです

## ファイル

| ファイル | 中身 | 書く側 |
|---|---|---|
| `articles/*.json` | 記事（書誌・6観点・紹介文・図の語句） | 手元の PC |
| `images/*.png` | 研究の流れ図（投稿のときに添付する） | 手元の PC |
| `data/ledger.json` | 見た論文すべて（作った・対象外・失敗・GAS 版から引き継いだもの） | 手元の PC |
| `data/posted.json` | WordPress に送った日時・記事 URL・Bluesky の投稿 URL | GitHub Actions |

台帳を2つに分けているのは、PC と Actions が同じファイルを書き換えると push がぶつかるためです。

WordPress に送る本文には、リンクも URL も入れません（書誌は「DOI: 10.xxxx/…」の文字だけ。残っていれば送らずに止めます）。

## 手元の PC の準備

1. Node.js 22 以上と Git for Windows（`pdftotext` が入っている）
2. `npm install`
3. `.env.example` を `.env` という名前でコピーし、鍵を入れる（`.env` は GitHub に送られません）
4. 試す: `node generate.js --dry --force`（記事を1本作ってログに出すだけ）
5. 自動で動かすには、SEDAkiji の「毎日自動で実行する」を使う（`run-generate.cmd` をタスク スケジューラーに登録する従来の方法でもよい。両方は登録しない）。ログは `logs\generate-日付.log`

## GitHub の準備

Settings → Secrets and variables → Actions に次を登録します。

| 名前 | 中身 |
|---|---|
| `WP_POST_EMAIL` | WordPress のメール投稿用の秘密のアドレス |
| `SMTP_USER` / `SMTP_PASSWORD` | 送信に使う Gmail のアドレスとアプリ パスワード |
| `WP_SITE_URL` | `https://seda2026.wordpress.com` |
| `BLUESKY_HANDLE` / `BLUESKY_PASSWORD` | Bluesky のハンドルとアプリ パスワード |

## 2026-12-06 の見直し（過去記事69本を元論文と照合した結果）

| 課題 | 対応 |
|---|---|
| 告知の記録の保存が、`git pull --rebase` の衝突で失敗した（12/04・12/05）。記録が消えると同じ記事を二重に告知する | `sync-posted.js`。記録を記事ごとに混ぜ（`store.mergePosted`）、最新を取り直して最大6回やり直す。`announce.js` は投稿の前に Bluesky 自身の投稿を見て、告知済みなら記録だけ補う |
| 投稿が「毎朝 5:47」にならず、10〜14時に遅れた。12/02 は0本、12/04 は2本 | `publish.yml` に予備の時刻（8:47・11:47・15:47）を足した。`publish.js` は今日（日本時間）すでに送っていれば何もしない。手で2本目を送るときは `--force`（Actions は force 欄） |
| 論文が述べていないことを「論文では〜」と書いた（縦断研究の必要性など） | `writer.checkAttributions`。論文・著者を主語にした文の鍵になる語が本文（参考文献を除く）に無ければ、その文を取り除く。「次に読む論文」の理由が「本論文が示唆した〜」とこの論文の内容を主張していれば、無難な文に替える。Gemini・Claude の記事にも掛かる |
| 数値が論文に無い記事が、警告だけで投稿待ちに入った | 論文に無い数値がある記事は、台帳の status を `review` にして投稿待ちに入れない。確かめて直したら `ready` にする。あわせて「p < .001」を「001」と誤読して警告していたのを直した |

確かめていないこと: GitHub Actions 上での実際の動き（`sync-posted.js` は、ローカルに作った偽のリモートで衝突を再現して確かめた）。`review` の記事は人が見るまで貯まる。

## 作る側と投稿する側の分け方（2026-12-06）

- (1) **作って貯める**＝この PC の Windows アプリ **SEDAkiji**（`src\desktop\SEDAkiji`）。要約（言語モデル）と研究の流れ図（TikZ）を作り、GitHub へ送る。中身は `generate.js`
- (2) **投稿する**＝GitHub Actions だけ。貯めた記事から1日1本を WordPress へ、続けて Bluesky へ（`publish.yml`、`announce.yml`）。言語モデルは使わない
- 2つは `articles/`・`images/`・`data/ledger.json`（作る側が書く）と `data/posted.json`（投稿する側が書く）で受け渡す
- いったん「記事づくりも Actions へ」と作ったが（`generate.yml`）、方針を変えて push 前に取りやめ、`_archive\mathstat-wp-generate-yml-2026-12-06` へ移した。理由: 手元の Ollama・LM Studio（無料）を使える、図の LuaLaTeX を Actions に入れずに済む、GitHub に API の鍵を置かずに済む
- `check-toolchain.js` は、図を描く道具（LuaLaTeX・pdftoppm・pdftotext）が動くかの確認。アプリの「道具の確認」から呼ぶ
- 台帳の `status` が `review` の記事（論文に無い数値などで人の確かめが要るもの）は、投稿待ちに入らない。アプリの一覧から「投稿待ちに戻す」「対象外にする」を選べる（中身は `set-status.js`）

## 手で動かす

- `node test.js` … 自己検査（通信はすべて偽物）
- `node generate.js --force` … 投稿待ちの本数に関係なく1本作って push
- `node publish.js --dry` … 次に送る記事の件名と本文をログに出す
- Actions の「WordPress に投稿」を手で実行（dry_run にすると送らない）

## 注意

- 記事は AI が論文を要約・翻訳したものです。記事の末尾にもそう書いています
- 本文の PDF はリポジトリに置きません。書誌と被引用数は OpenAlex によります

## ライセンス

MIT（`LICENSE.txt`）

## Ollama の使い方（2026-12-06 ユーザー指示）

- 順番は Ollama → 外部 API（Gemini → Claude）。LM Studio は既定では使わない。
- **ほかのアプリも同じ Ollama を使う**ので、使われている間は仕事を投げず、空くまで待つ（`lib/ollama-busy.js`）。最長 30 分待って空かなければ、その実行は止める（外部 API へは回さない。次の実行で取り直す）。
  見分け方は `/api/ps` の `expires_at` から「最後に使われた時刻」を逆算するもので、完全ではない。他のアプリの 1 回の処理が 2 分を超えると、途中から「空いている」と見えることがある。他のアプリの keep_alive が 5 分でなければ `config.js` の `assumedKeepAliveMs` を合わせる。
  こちらの要求は `keep_alive: 2m` で投げる（終わったらすぐメモリを空ける）。
- **接続先（IP アドレス）が変わっても追いかける**（`lib/ollama-host.js`）。前回の接続先 → `.env` の `OLLAMA_HOST` → 名前の引き直し → この PC のネットワーク（最大 /22）を同じポートで探す、の順。探して見つけたものは、使うモデルが入っているときだけ採り、`%APPDATA%\SEDAkiji\ollama-host.json` に覚える（GitHub には載らない）。
  別のネットワーク（ルーターの外）は探さない。`node ollama-check.js` か、アプリの「道具の確認」で確かめられる。`OLLAMA_DISCOVER=0` で探索を切る。
