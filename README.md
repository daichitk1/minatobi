# 港灯（みなとび）｜全国ヘリ遊覧

日本の街を上空から眺める、ブラウザの 3D ヘリ遊覧です。操縦は機長に任せて、地上からは見えない街の広がりを窓の外に探してみてください。

## 街を選ぶ

右上の「街を選ぶ」で、行き先を切り替えます。都道府県や「名所案内あり」で絞り込み、街や名所の名前、読み、地域コードで検索できます。試しに「スカイツリー」「東京 池袋」「はかたく」「かぞ」「01101」と入力してみてください。街を変えるとページを再読み込みし、時間帯と天気を引き継ぎます。

`npm run build:japan` で出力する `dist/minatobi-japan.html` は全国一覧から開きます。通常版は `?city=all` で全国一覧を開けます。街を選ぶまで 3D データの読み込みは始まりません。クエリがない場合は従来通り横浜港です。各地の周遊便は `?city=地域コード`、名所を訪ねる便は下記の短い名前でも開けます。

| 行き先 | URL に付ける指定 | 見どころ |
| --- | --- | --- |
| 東京23区の一覧 | `?city=all&pref=13&guided=1` | 23区の名所案内便 |
| 全国の名所案内 | `?city=all&guided=1` | 名所を紹介する便に絞り込み |
| 東京・丸の内 | `?city=tokyo&time=dusk` | 東京駅、皇居外苑 |
| 東京・芝 | `?city=shiba` | 東京タワー、増上寺 |
| 東京・押上 | `?city=sumida&time=morning` | 東京スカイツリー、浅草寺 |
| 東京・新宿／渋谷／上野 | `?city=shinjuku` / `shibuya` / `ueno` | 高層街、代々木競技場、不忍池 |
| 東京・後楽園 | `?city=korakuen` | 東京ドーム、小石川後楽園 |
| 東京・葛西 | `?city=kasai` | 葛西臨海公園、葛西臨海水族園 |
| 鎌倉 | `?city=kamakura` | 鶴岡八幡宮、鎌倉駅 |
| 岐阜 | `?city=gifu&time=day` | 岐阜城、岐阜公園 |
| 大阪・梅田 | `?city=osaka&time=night` | 大阪駅、中之島 |
| 札幌 | `?city=sapporo&time=day` | 大通公園、札幌駅 |
| 京都 | `?city=kyoto&time=morning` | 京都駅、東本願寺 |
| 福岡 | `?city=fukuoka` | 博多駅、キャナルシティ |
| 小笠原 | `?city=13421` | 父島の集落周辺 |
| 横浜港 | `?city=yokohama&plan=bridge` | 横浜ベイブリッジ |

2026年12月26日に [PLATEAU VIEW のデータカタログ](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets) から取得した公開の建築物モデル（3D Tiles）を対象にしています。45都道府県の304市区町村で、政令指定都市の区を分けると446地域です。カタログ上の多古町（テスト）も含みます。未収録の自治体や建物があり、整備年度や詳細度によって、写真の有無や建物の形、見える範囲が異なります。

446地域に各1便、横浜港に従来の3便があり、合計449便です。全国便は機長が市区町村名を読み上げ、政令指定都市では区名までお伝えします。地域ごとに半径、発着方向、高度を調整した左旋回の航路を飛びます。東京23区を含む69便では、機長が2か所ずつ名所を紹介し、その位置と標高に合わせて視点が動きます。収録した45都道府県には、いずれも名所案内のある便があります。残りの377便は地名と共通の機内案内を組み合わせています。

発着場は架空の屋上です。全域の建物や実在の発着地・飛行制限を再現するものではありません。航空用途には使用できません。建築物データは整備当時のもので、自治体の区名もその時点の表記です。橋や史跡などは地表の写真のみで表現されることがあります。

## 横浜港の3コース

| プラン | 所要時間 | 水平距離 | 巡航高度 | 主な見どころ |
| --- | --- | --- | --- | --- |
| みなとみらい | 2分30秒 | 約4.3 km | 255 m | 大観覧車、ランドマークタワー |
| 赤レンガと山下公園 | 3分30秒 | 約5.6 km | 345 m | 山下公園、大さん橋、赤レンガ倉庫 |
| 横浜ベイブリッジ | 4分30秒 | 約9.9 km | 450 m | 橋の主塔と橋桁、横浜港、大さん橋 |

朝・昼・夕暮れ・夜と、晴れ・薄曇り・雨の組み合わせを各便で選べます。2026年12月22日の日本時間を使い、全国便は緯度・経度に応じて出発時刻を補正します。機内では20〜27分間の光の変化を短縮しています。天候、発着場、飛行経路、窓の点灯は演出です。実際の運航・飛行計画には使えません。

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

## ローカルで動かす

Node.js 22.12 以降を推奨します。

```sh
npm ci --legacy-peer-deps
npm test
npm run build
```

出力は `dist/minatobi-heli-yokohama.html` の1ファイルです。互換性のため従来のファイル名を使い、すべての街を収録しています。WebGL 2 が使える PC の Chrome または Edge で開きます。ローカルファイルが制限される場合、次のコマンドで同じ PC のブラウザから確認できます。

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

[全国一覧](http://127.0.0.1:4173/minatobi-heli-yokohama.html?city=all) · [東京](http://127.0.0.1:4173/minatobi-heli-yokohama.html?city=tokyo) · [横浜](http://127.0.0.1:4173/minatobi-heli-yokohama.html)

**ネット接続が必要です。** 建物・橋・地形・写真は PLATEAU、標高と広域の写真は国土地理院から取得します。表示範囲・画質により数百 MB 以上になるため、Wi-Fi を推奨します。表示が重いときは右上の画質を「軽い」に切り替えます。機長の顔、案内音声、字幕、飛行時計、航路図は同梱しています。マイクの利用、音声認識、会話サーバーはありません。

## データと素材の出典

- 建物・橋・航空写真は[国土交通省 PLATEAU](https://www.mlit.go.jp/plateau/)のデータを加工して作成しています。地形は PLATEAU Terrain を使用しています。
- 一部の周遊便の中心は国土交通省の[国土数値情報「市町村役場等及び公的集会施設データ」](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P05-v3_0.html)（2022年）を加工して決めています。
- 広域写真、水面の形、航路図、カメラの目標高度には[国土地理院のシームレス空中写真・標高タイル](https://maps.gsi.go.jp/development/ichiran.html)を加工して使用しています。名所の選定・位置の確認に[地理院地図Vector](https://maps.gsi.go.jp/vector/)を参照しました。待機画面もこれらの地理データを使って描画しています。
- 架空の機長には MakeHuman / MPFB の CC0 素材を加工して使用し、日本語の案内は Kokoro-82M で合成しています。

地形の承認表記、素材の入手先、ライブラリのライセンスは [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) にまとめています。

## 開発と検証

`src/flight.js` は航路、速度、高度、機首、視点と運航時刻を定義します。`src/guide.js` の案内時刻を、音源の再生、口の動き、画面と動画の字幕が共用します。前回の選択は端末内に保存します。URL に `?plan=bridge&time=morning&weather=cloudy&q=low` のように付けると初期値を指定できます。

- `city` は `all`、`yokohama`、5桁の地域コード、または [名所便](src/highlights.json) の英字名
- 横浜港の `plan` は `city`、`park`、`bridge`
- `time` は `morning`、`day`、`dusk`、`night`
- `weather` は `clear`、`cloudy`、`rain`
- `q` は `low`、`medium`、`high`

`npm test` は横浜の3コースを毎秒30点、全国446コースを毎秒10点で検査し、全時間帯・天気で台詞の時刻、字幕、音声素材を照合します。また、名所案内中の視線を0.25秒ごとに確認します。遮蔽物や実景の描画は別途ブラウザで確認します。次は Linux の Chromium を使う例です。通常の GPU 環境では `SHOT_LLVMPIPE` は不要です。

```sh
export CHROME_PATH=/usr/bin/chromium SHOT_HTTP=1
npm run build:japan
npm run test:atlas
npm run test:directory
npm run test:board -- tokyo
REAL=1 node test/shot.mjs title,70 low "&city=sumida&time=morning" 1280x720
npm run shot:real
npm run flow:real
npm run test:live -- city park bridge
REAL=1 node test/shot.mjs title,75,100,200 medium "&plan=bridge&time=day&weather=clear" 1440x810
```

`SHOT_HTTP=1` は HTML 本体だけを Playwright のローカル応答で渡します。全国便はカタログにある直接 URL を使うため地図は3配信元、横浜港は4配信元から取得します。`SHOT_DIR` で保存先を変更できます。ソフトウェア描画時は `SHOT_LLVMPIPE=1` で Mesa を選べます。テストのうち `flow:real` はボタン操作の合間に時計を進め、`test:live` は指定した全便を通常の時間で再生します。`REAL=1` のない従来の `shot` と `flow` は仮データ専用です。実景の確認には使いません。

## 公開地域の追加と検証

通常のビルドにカタログの再取得は不要です。更新時は Python 3.11 以降、NumPy、Pillow、PROJ の EGM96 グリッドを用意します。グリッドが別の場所にある場合は `--geoid /path/to/egm96_15.gtx` を付けます。更新ごとに新しいキャッシュディレクトリを指定してください。

```sh
python3 scripts/catalog.py --cache shots/catalog-YYYYMMDD
python3 scripts/check_tiles.py --cache shots/catalog-YYYYMMDD
```

1. `catalog.py` は建築物の末端タイルが集中する領域を探し、役所の位置が分かる街ではその周辺を優先します。地理院標高タイルと建物の範囲を使って航路を作ります。島や山間部の指定点は `CENTERS`、名所は `src/highlights.json` にあります。名所の形式は URL 名、表示名、英字名、便名、中心経度・緯度、2地点の [名称、経度、緯度、目標高さ]、追加の周辺地域コードです。結果は `src/areas.json` です。
2. `check_tiles.py` は各地域で中心に近い1ファイルの形式とサイズを部分取得し、`shots/verification.csv` に書きます。これは配信の疎通確認です。映像・航路は地域ごとにブラウザでも確認します。
3. 自治体が増えたら `src/readings.json` に読みを追加し、下記の `--cities` で音声を作ります。政令指定都市の区名は `src/wardReadings.json`、名所の検索語は `src/sightReadings.json` に入れます。名所の個別解説は英字名と、それに `_return` を付けた2つのキーで `scripts/lines.json` に追加し、両方の音声を生成します。初めて収録する都道府県には、最低1つ名所案内のある便を設定すると、現在のカバレッジを保てます。
4. `npm test`、ビルド、上記のブラウザ検査を実行します。名所の写真を更新するときは `SAVE_COVER=shots/city.webp` を付けて `REAL=1 node test/shot.mjs title` を実行し、描画内容を確認してから `src/assets` と `src/photos.js` を更新します。

## 静的サイト用のビルド

`npm run build:cloudflare` で `dist/cloudflare` に単体版と同じ内容の `index.html` とレスポンスヘッダー用の `_headers` を出力します。リポジトリ直下の `index.html` はビルド用のひな型です。別の環境で配信する場合は、配信先とドメインを自分の環境に合わせてください。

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
python3 scripts/voice.py /path/to/model --cities
npm test
npm run build
```

キーを省くと全台詞を生成します。声は合成音声、機長は架空の3D人物です。地理データ、顔の素材、各ライブラリの出典とライセンスは [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) とビルド済み HTML に収録しています。
