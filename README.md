# BeSmart — スマホで遊べるBMSプレイヤー

BMS／bmson 形式の譜面を、スマートフォンのブラウザでそのまま遊べるリズムゲームです。インストールも登録も要りません。

- **遊ぶ**：https://u1908inter.github.io/besmart/
- **機能と仕様の詳しい説明**：https://u1908inter.github.io/besmart/about.html（紹介動画つき）
- **遊び方**：[iPhone](https://u1908inter.github.io/besmart/iphone.html) ／ [Android](https://u1908inter.github.io/besmart/android.html)
- **作る（BeSmart Studio／BSS）**：https://u1908inter.github.io/besmart-studio/ ― スマホで作れるBMS制作ツール（[紹介ページ](https://u1908inter.github.io/besmart-studio/about.html)）

## 曲の入れ方

1. **ファイルから**：曲一覧の「追加」から、BMSの書庫（ZIP・RAR・LZH・7z）か、BMS／bmsonと音声ファイルをまとめて選びます。書庫の中の書庫も自動で展開します。
2. **URLから**：「URLから追加」に配布元のダウンロードURLを貼ります。

### URLから追加について

ブラウザの仕組み（CORS）上、他サイトからの読み込みを許可している配布元にしか対応できません。

| 配布元 | 対応 |
|---|---|
| GitHub のリポジトリ内のファイル（`github.com/…/blob/…` は自動で raw に変換） | ○ |
| Dropbox の共有リンク（自動で直接ダウンロード用に変換） | ○（予定。実機で要確認） |
| `Access-Control-Allow-Origin` を返す個人サイト・サーバー | ○ |
| GitHub のリリース添付ファイル | × |
| Google ドライブ・MEGA・OneDrive・MediaFire・BOOTH など | × |

×の配布元は、スマホでファイルをダウンロードしてから「追加」で選んでください。

### 配布者の方へ：ワンタップで読み込めるリンク

`?url=` に配布URLを付けたリンクを開くと、そのURLが入力された状態で「URLから追加」が開きます（読み込むかどうかは利用者が確認してから決めます）。

```
https://u1908inter.github.io/besmart/?url=https%3A%2F%2Fexample.com%2Fsong.zip
```

自分のサーバーで配布する場合は、レスポンスに `Access-Control-Allow-Origin: *`（または `https://u1908inter.github.io`）を付けてください。

## プライバシー

曲・スコア・リプレイ・設定は、端末のブラウザ内（IndexedDB／localStorage）に保存されます。曲のファイルをアップロードすることはありません。曲選択画面・曲の詳細画面・リザルトでランキングを表示するときは、譜面のハッシュ値（MD5）を、BeSmartのランキングサーバーと BMS-IR の公開読み取りAPIに問い合わせます（BMS-IRは設定でOFFにできます）。BeSmartランキングに参加した場合だけ、プレイヤー名と遊んだ譜面の記録（譜面のハッシュ値・スコア・ランプなど）をランキングサーバー（Cloudflare Workers）に送ります。アリーナの「友だちと対戦」を使ったときだけ、入力した名前・持っている譜面の識別番号の一覧・選んだ曲の名前・対戦中のスコアを対戦サーバー（Cloudflare）に送ります。部屋の情報は、最後に使ってから約2時間で消えます。利用状況を知るために [GoatCounter](https://www.goatcounter.com/)（Cookieを使わず、個人を特定しない解析サービス）で、ページの表示回数と「プレイ開始」「曲の追加」などのイベントの回数だけを数えています。曲名・スコア・ファイルの中身は送りません。「URLから追加」を使ったときだけ、入力した配布元からファイルをダウンロードします。

BeSmart にはコードで作ったオリジナルのテストプレイ曲とチュートリアル以外の楽曲は含まれていません。読み込む曲は、各楽曲の配布条件に従って使ってください。BeSmart は個人による非商用のプレイヤーで、特定のゲーム会社や他のBMSプレイヤーとは関係がありません。

## 構成

ビルド不要の静的サイトです。ホーム画面に追加すると、オフラインでも遊べます（Service Worker）。GitHub Pages（ブランチ `main`、フォルダ `/`）でそのまま公開できます。

| ファイル | 内容 |
|---|---|
| `index.html` | アプリ本体（HTML・CSS・JavaScript・フォントを1ファイルに同梱） |
| `about.html` | 紹介ページ |
| `iphone.html` / `android.html` | iPhone・Androidでの遊び方のページ |
| `history.html` | アップデート履歴（全部）。`about.html` には最近の分だけを載せる |
| `pages.css` | 上の3ページの見た目 |
| `unrar.js` / `unrar.wasm` | RAR の展開（node-unrar-js。大きな書庫を少しずつ読めるよう1か所だけ改変） |
| `unrar-worker.js` | 数GBのRARを、メモリに全部載せずに少しずつ読んで展開するワーカー |
| `la/` | 7z の展開（libarchive.js） |
| `vendor/ogg-vorbis-decoder.min.js` / `vendor/ogg-opus-decoder.min.js` | OGG・Opus の再生（端末が対応していない場合） |
| `vendor/vdec/` | 古い動画BGA（mpg・wmv・avi など）の再生。FFmpeg 6.1.2 のデコーダだけをWebAssemblyにしたもの（作り方は `src/BUILD.md`） |
| `media/` | 紹介動画とそのサムネイル |
| `songs/BeSmartPV.zip` | 最初から入っている曲「BeSmart PV Song」（初回起動時に自動で追加） |
| `songs/PQ2_*.zip` | 最初から入っている曲「ピコーン・クエスト2」BGMより 草原・砂漠・ボス戦 1（AI生成楽曲・非商用利用に限り可） |
| `manifest.webmanifest` / `sw.js` / `icons/` | ホーム画面への追加、オフライン動作、Androidの共有メニューからの取り込み |
| `licenses/` | 同梱ソフトウェアとフォントのライセンス |

## 同梱しているソフトウェアとフォント

- node-unrar-js（MIT）／ UnRAR — UnRAR ライセンス（`licenses/unrar_license.txt`）
- libarchive.js（MIT）／ libarchive — BSD-2-Clause（`licenses/libarchive_COPYING.txt`）
- wasm-audio-decoders / ogg-vorbis・ogg-opus（MIT）／ libogg・libvorbis・libopus — BSD-3-Clause（`licenses/libogg_COPYING.txt`, `licenses/libvorbis_COPYING.txt`, `licenses/libopus_COPYING.txt`）
- FFmpeg 6.1.2 — LGPL 2.1 以降（`licenses/ffmpeg_LGPLv2.1.txt`）
- DotGothic16 / Dela Gothic One — SIL Open Font License 1.1（`licenses/*_OFL.txt`）

アプリ内の「設定」→「このアプリについて・ライセンス」にも全文を掲載しています。
