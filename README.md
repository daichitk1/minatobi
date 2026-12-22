# 港灯（みなとび）横浜ヘリ遊覧

[公開サイトを開く](https://minatobi.cat-and-mountain.com/)　·　[軽い画質で開く](https://minatobi.cat-and-mountain.com/?q=low)

横浜港をヘリコプターの助手席から眺める、ブラウザ用の3D遊覧です。プラン、時間帯、天気を選ぶと、架空の機長が日本語で話しかけます。操縦は自動です。出発地点に着陸すると停止し、同じ便への再搭乗かプランの選び直しができます。

## 使い方

Node.js 22.12 以降を推奨します。開発を引き継ぐ場合は [HANDOFF.md](HANDOFF.md) の冒頭も参照してください。

```sh
npm ci --legacy-peer-deps
npm run build
```

出力は `dist/minatobi-heli-yokohama.html` の1ファイルです。WebGL 2 が使える PC の Chrome または Edge で開きます。ローカルファイルが制限される場合、次のコマンドで同じ PC のブラウザから確認できます。

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

[ローカルで開く](http://127.0.0.1:4173/minatobi-heli-yokohama.html)

**ネット接続が必要です。** 建物・橋・地形・写真は PLATEAU、標高と広域の写真は国土地理院から取得します。表示範囲・画質により数百 MB 以上になるため、Wi-Fi を推奨します。表示が重いときは右上の画質を「軽い」に切り替えます。機長の顔、案内音声、字幕、飛行時計、航路図は同梱しています。マイクの利用、音声認識、会話サーバーはありません。

| プラン | 所要時間 | 水平距離 | 巡航高度 | 主な見どころ |
| --- | --- | --- | --- | --- |
| みなとみらい | 2分30秒 | 約4.3 km | 255 m | 大観覧車、ランドマークタワー |
| 赤レンガと山下公園 | 3分30秒 | 約5.6 km | 345 m | 山下公園、大さん橋、赤レンガ倉庫 |
| 横浜ベイブリッジ | 4分30秒 | 約9.9 km | 450 m | 橋の主塔と橋桁、横浜港、大さん橋 |

朝・昼・夕暮れ・夜と、晴れ・薄曇り・雨の組み合わせを各便で選べます。2026年12月22日の日本時間を使い、機内では20〜27分間の光の変化を短縮しています。天候、発着場、飛行経路、窓の点灯は演出です。実際の運航・飛行計画には使えません。

「機長の声を聴く」で、街の読み込み中にも時間帯に応じた挨拶を試聴できます。搭乗すると機長が話し始めるので、試聴は任意です。

「航路を見る」で予定経路を、飛行中は左上のプラン名から現在位置・高度・速度を確認できます。最初は見どころへ自動で視点が移ります。操作が隠れたらマウスを動かすか画面に触れます。

| 操作 | 機能 |
| --- | --- |
| ドラッグ、ホイール | 見回す、拡大・縮小 |
| C またはダブルクリック | 自動視点に戻す |
| H | ヘッドセットの着脱 |
| V | 機長の声の切り替え。字幕は残る |
| M | 全音声の切り替え |
| スペース | 一時停止・再開 |
| Esc | 航路図を閉じる |

## 開発と検証

`src/flight.js` は航路、速度、高度、機首、視点と運航時刻を定義します。`src/guide.js` の案内時刻を、音源の再生、口の動き、画面と動画の字幕が共用します。前回の選択は端末内に保存します。URL に `?plan=bridge&time=morning&weather=cloudy&q=low` のように付けると初期値を指定できます。

- `plan` は `city`、`park`、`bridge`
- `time` は `morning`、`day`、`dusk`、`night`
- `weather` は `clear`、`cloudy`、`rain`
- `q` は `low`、`medium`、`high`

`npm test` は全コースを毎秒30点で検査し、36通りで字幕と機長の台詞の一貫性を確認します。ブラウザテストはビルド後に実行します。次は Linux の Chromium を使う例です。通常の GPU 環境では `SHOT_LLVMPIPE` は不要です。

```sh
export CHROME_PATH=/usr/bin/chromium SHOT_HTTP=1
npm run shot:real
npm run flow:real
npm run test:live -- city park bridge
REAL=1 node test/shot.mjs title,75,100,200 medium "&plan=bridge&time=day&weather=clear" 1440x810
```

`SHOT_HTTP=1` は HTML 本体だけを Playwright のローカル応答で渡します。地図は4配信元から取得します。`SHOT_DIR` で保存先を変更できます。ソフトウェア描画時は `SHOT_LLVMPIPE=1` で Mesa を選べます。テストのうち `flow:real` はボタン操作の合間に時計を進め、`test:live` は指定した全便を通常の時間で再生します。`REAL=1` のない従来の `shot` と `flow` は仮データ専用です。実景の確認には使いません。

## Cloudflare での更新

本番は Cloudflare Workers の静的アセット専用 Worker `minatobi` です。独自ドメインは [minatobi.cat-and-mountain.com](https://minatobi.cat-and-mountain.com/)。`workers.dev` でも同じ内容を配信します。認証はありません。`noindex, nofollow` は検索エンジン向けの指定です。GitHub に push しても自動では公開されません。

ローカルでビルドし、アップロードせずに検証できます。Cloudflare CLI 1.3.0 の実行には Node.js 22.19 以降を使用してください。通常のアプリ開発には CLI は不要です。

```sh
npm test
npm run build:cloudflare
npx cf@1.3.0 deploy ./dist/cloudflare --dry-run
```

`dist/cloudflare` に入るのは、単体版と同じ内容の `index.html` とレスポンスヘッダーを指定する `_headers` だけです。リポジトリ直下の `index.html` はビルド用のひな型です。公開を更新する場合だけ、対象アカウントで認証した上で上の最後のコマンドから `--dry-run` を外して実行します。対象は [cloudflare.config.ts](cloudflare.config.ts) で指定します。ドメインの追加や手動の DNS 設定は不要です。

公開後は次のテストで、独自ドメインの HTTPS 応答、ヘッダー、配信中と手元の HTML の一致、4配信元の実データ、搭乗から到着までの画面と音声を確認できます。比較の際は Cloudflare がブラウザ向けに自動挿入する計測タグだけを除外します。ローカル応答を使う `SHOT_HTTP` は外します。

```sh
unset SHOT_HTTP
CHROME_PATH=/usr/bin/chromium npm run flow:cloudflare
```

## 動画

FFmpeg（libx264、AAC、libass）、Noto Serif CJK JP、Noto Sans CJK JP のある環境で実行します。収録は標準画質の実景を 1920×1080、30 fps で1枚ずつ描画します。毎秒のタイル状況を記録し、初回に保存した `flight.html` と同じ設定なら中断箇所から再開します。新しいビルドには別のフォルダを指定します。みなとみらい便は PNG が4,500枚になるため、作業用に25 GB以上の空き容量を推奨します。

```sh
export CHROME_PATH=/usr/bin/chromium SHOT_HTTP=1 REAL=1
node test/movie.mjs shots/movie city dusk clear
node test/movie-audio.mjs shots/movie
node test/movie-encode.mjs shots/movie shots/yokohama.mp4
node test/movie-encode.mjs shots/movie shots/yokohama-720p.mp4 --720p
```

CPUでの収録時間を抑えるには、上の最初の収録コマンドを次の2行に置き換えます。Python の NumPy と opencv-python-headless が必要です。搭乗、速く振り向く場面、接地後は毎秒30枚をすべて描画し、その他はカメラの回転速度に合わせて毎秒5〜10枚を描画します。その間を前後の実フレームのオプティカルフローで補います。窓枠や細いケーブルの輪郭に揺れが出る場合があります。すべてのコマを直接描画する場合は新しいフォルダを指定してください。

```sh
MOVIE_ADAPTIVE=1 node test/movie.mjs shots/movie city dusk clear
python3 test/movie-fill.py shots/movie
```

60秒版は上の素材に別の時間帯・天気・ルートを加えます。以下は同じファイルシステム上に素材を置いて実行してください。ハードリンクで元の画像を再利用します。

```sh
MOVIE_RANGES=73.5-79,99.8-105.3 node test/movie.mjs shots/movie/bridge bridge day clear
MOVIE_RANGES=132-139.5 node test/movie.mjs shots/movie/park park morning clear
MOVIE_RANGES=96.6-100.8 node test/movie.mjs shots/movie/rain city night rain
for name in bridge park rain; do node test/movie-audio.mjs "shots/movie/$name"; done
node test/movie-reel.mjs shots/movie
node test/movie-encode.mjs shots/movie/reel shots/highlights.mp4
```

書き出し後は Python と NumPy、SciPy で全フレームをデコードし、黒画面や静止、音割れを検査できます。字幕ごとに機長の元音声を完成動画の音声と照合します。

```sh
python3 test/movie-check.py shots/movie shots/yokohama.mp4 shots/yokohama-720p.mp4
python3 test/movie-check.py shots/movie/reel shots/highlights.mp4
```

## 機長の台詞を変更する場合

通常のビルドでは Python も音声モデルも不要です。再生成する場合は [scripts/lines.json](scripts/lines.json) の `text` を字幕、必要に応じて `reading` を発音用に編集します。Kokoro v1.0 の ONNX モデルと語彙、話者ファイルを同一フォルダに `kokoro.onnx`、`config.json`、`jm_kumo.bin` の各名で用意します。モデルは [ONNX Community](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX)、語彙・話者は [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) を参照してください。FFmpeg で音量をそろえ、音の強さと周波数分布から顎の開閉と唇をすぼめる動きを生成します。

```sh
python3 -m pip install "misaki[ja]==0.9.4" onnxruntime soundfile numpy
python3 scripts/voice.py /path/to/model lift
npm test
npm run build
```

キーを省くと全台詞を生成します。声は合成音声、機長は架空の3D人物です。地理データ、顔の素材、各ライブラリの出典とライセンスは [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) とビルド済み HTML に収録しています。
