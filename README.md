# 港灯（みなとび）｜全国ヘリ遊覧

日本の街を上空から眺める、ブラウザの 3D ヘリ遊覧です。操縦は機長に任せて、地上からは見えない街の広がりを窓の外に探してみてください。

## 街を選ぶ

右上の「街を選ぶ」で、行き先を切り替えます。「地図」で地方・都道府県・街とたどるか、都道府県や「名所めぐり」で絞り込み、街や名所の名前、読み、地域コードで検索できます。試しに「スカイツリー」「東京 池袋」「はかたく」「おくたまえき」「かぞ」「01101」と入力してみてください。街を変えるとページを再読み込みし、時間帯と天気を引き継ぎます。

着陸したら「次の街を選ぶ」で一覧に戻れます。「未遊覧のみ」を押すと、まだ乗り終えていない便がある街を探せます。遊覧記録は使ったブラウザのローカルストレージにだけ保存します。シークレットモードや端末の設定によっては、記録が残らない場合があります。

`npm run build:japan` で出力する `dist/minatobi-japan.html` は全国一覧から開きます。通常版は `?city=all` で全国一覧を開けます。街を選ぶまで 3D データの読み込みは始まりません。クエリがない場合は従来通り横浜港です。各地の周遊便は `?city=地域コード`、「名所めぐり」の便は下記の短い名前でも開けます。

| 行き先 | URL に付ける指定 | 見どころ |
| --- | --- | --- |
| 全国地図 | `?city=all&map=1` | 地図と一覧を並べて選択 |
| 東京全域 | `?city=all&map=1&pref=13` | 23区、多摩、伊豆諸島、小笠原の62地域 |
| 東京23区の一覧 | `?city=all&pref=13&guided=1` | 23区の名所めぐり |
| 全国の名所めぐり | `?city=all&guided=1` | 各地の名所を詳しく紹介する便に絞り込み |
| 東京・丸の内 | `?city=tokyo&time=dusk` | 東京駅、皇居外苑 |
| 東京・芝 | `?city=shiba` | 東京タワー、増上寺 |
| 東京・押上 | `?city=sumida&time=day&weather=clear` | 東京スカイツリー、浅草寺 |
| 東京・新宿／渋谷／上野 | `?city=shinjuku` / `shibuya` / `ueno` | 高層街、代々木競技場、不忍池 |
| 東京・後楽園 | `?city=korakuen` | 東京ドーム、小石川後楽園 |
| 東京・葛西 | `?city=kasai` | 葛西臨海公園、葛西臨海水族園 |
| 鎌倉 | `?city=kamakura` | 鶴岡八幡宮、鎌倉駅 |
| 岐阜 | `?city=gifu&time=day` | 岐阜城、岐阜公園 |
| 大阪・梅田 | `?city=osaka&time=night` | 大阪駅、中之島 |
| 札幌 | `?city=sapporo&time=day` | 大通公園、札幌駅 |
| 京都 | `?city=kyoto&time=morning` | 京都駅、東本願寺 |
| 福岡 | `?city=fukuoka` | 博多駅、キャナルシティ |
| 高知・安芸 | `?city=aki` | 安芸駅、安芸川 |
| 高知・香南 | `?city=konan&time=day` | 夜須駅、手結港 |
| 小笠原 | `?city=13421` | 小笠原村役場、三日月山 |
| 横浜港 | `?city=yokohama&plan=bridge` | 横浜ベイブリッジ |

### 収録範囲

2026年12月26日に[国土交通省のオープンデータ一覧](https://www.mlit.go.jp/plateau/open-data/)と [PLATEAU VIEW の建築物カタログ](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets)を照合しました。両方の掲載情報を合わせて街を重複なく数えると、45都道府県の306市区町村です。東京都の特別区は区ごとに、政令指定都市は市ごとに数えます。政令指定都市の行政区を分けて遊覧先にすると448地域です。

| 参照先 | 市区町村数 | 内訳 |
| --- | ---: | --- |
| 両方に掲載 | 301 | 東京都62区市町村を含む |
| オープンデータ一覧のみ | 2 | 高知県安芸市、香南市 |
| PLATEAU VIEW のみ | 3 | 大阪府守口市、門真市、愛媛県宇和島市 |

一覧の「東京都23区」は個別の23区に含め、竹芝のサンプルと大阪・関西万博会場の特別モデルは別の自治体として数えていません。多古町（テスト）は含みます。山形県と福井県は今回確認した公開データに対象の街がありません。各市区町村のモデルは整備区域の一部に限られる場合があり、街によって建物の形や写真の有無、表示範囲が異なります。

448地域に各1便（3分15秒〜4分30秒）、横浜港に従来の3便があり、合計451便です。全国便は機長が市区町村名を読み上げ、政令指定都市では区名までお伝えします。地域ごとに半径、発着方向、高度を調整した左旋回の航路を飛びます。機長が各便で2か所ずつ、延べ896地点を音声と字幕で案内し、その位置と標高に合わせて視点が動きます。

東京23区を含む71便は、名所に合わせて書き起こした解説付きです。収録した45都道府県で少なくとも1便ずつ、「名所めぐり」から選べます。ほかの377便では駅や公園、川、史跡など、周囲の地形や街並みを眺める目印を紹介します。方角や距離を伝える場合は、目印どうしの位置から概算しています。

発着場は架空の屋上です。全域の建物や実在の発着地・飛行制限を再現するものではありません。航空用途には使用できません。建築物データは整備当時のもので、自治体の区名もその時点の表記です。橋や史跡などは地表の写真のみで表現されることがあります。

### 街角で車の流れを見る

搭乗前の「街角を見る」で交差点の近くまで降りられます。画面が狭い場合は「航路を見る」からも開けます。画面下の左右の矢印で別の通りへ移動し、「上空へ」で航路上の景色に戻ります。ドラッグで向きを変え、ホイールや2本指で近づけます。中央の照準ボタンで初めの向きと倍率に戻ります。街角を開いている間は飛行位置と太陽の向きを固定し、車や歩行者、雨粒は動き続けます。

| 見どころ | URL に付ける指定 |
| --- | --- |
| 東京・墨田で青信号を待つ車列 | `?city=sumida&time=day&weather=clear&street=1&view=90&zoom=28` |
| 墨田の別の交差点を拡大 | `?city=sumida&time=day&weather=clear&street=2&view=95&zoom=35` |
| 雨の札幌で路面に映るライト | `?city=sapporo&time=day&weather=rain&street=2&view=92&zoom=33` |
| 大阪・梅田の夜の通り | `?city=osaka&time=night&weather=clear&street=1&view=96&zoom=26` |
| 利島の曲がりくねった道 | `?city=13362&time=day&weather=clear&street=1&view=70&zoom=23` |
| 青ヶ島の集落を通る坂道 | `?city=13402&time=day&weather=clear&street=1&view=70&zoom=23` |

地理院地図Vector の道路中心線と幅員を基に左側通行の車線を作り、乗用車や軽自動車、タクシー、バン、トラック、バスを走らせます。車体の長さに合わせて車間を空け、赤信号で減速して止まり、青信号で順番に発進します。交差点の形と車間に余裕があるところでは、一部の車がウインカーを出して左折します。

歩行者は歩道を歩き、信号を待って横断歩道を渡ります。雨の日は傘を差し、暗くなると人通りが減って看板や車のライトが点灯します。道路沿いの建物には架空の店名や広告を掲げ、街路樹や小さな駐車場も補っています。離島など細い道だけの地域では車を一方向に流し、路肩に反射標や防犯灯を置きます。

車や人の位置・交通量、信号、区画線、標識や店舗は作品内の演出です。実際の交通情報や道案内には使えません。橋やトンネルなど路面の高さを推定しにくい区間は車の走行対象から外しています。街角の数や並びは読み込めた道路・建物により変わります。適した道路がないときは上空から表示します。

### 建物の外観と画質

搭乗前に「航路を見る」から「3Dで見渡す」を選ぶと、街の上空で視点を止めて建物を見られます。ドラッグで見回し、ホイールや2本指で拡大・縮小できます。左右の矢印で3つの地点を移動し、中央の照準ボタンで正面に戻せます。音声は流れず、遊覧済みの記録にも含まれません。「遊覧プランへ」で便や時間帯を変更できます。

建物の位置と大まかな形は PLATEAU を基にしています。上空から見た街並みに自然な奥行きを出すため、窓、外壁、屋上には架空の意匠を加えています。現地の建物と外観や設備が異なる場合があります。

写真のない棟では、収録された用途や階数、屋根の向きと寸法に合わせて外壁を描きます。用途や階数が不明な棟では高さや面積などから推定します。住宅のバルコニー、外廊下、店先、工場の金属壁など、画像生成で作成した外壁18種と陸屋根4種を全地域で共有します。窓の大きさは階高に合わせ、素材の色や光沢は建物ごとに変えています。PLATEAU の写真がある場合も、高層ビルのガラス面には窓枠や反射を補います。反射には周囲の建物の高さ、空、地表の色を使います。

外形だけの住宅では、壁と上面の形に合わせて切妻や寄棟の屋根を補います。L字やT字の家も、壁の位置と屋根の面積が合う場合には、切り欠きを残したまま屋根を組み合わせます。近景の棟では、集合住宅のバルコニーや仕切り、ビルのひさしや階段室、空調設備、工場の天窓を立体で描きます。建物や樹木の影は、その便の時刻と太陽の方向から計算します。メモリに余裕のある端末では機器の根元やひさしの下など、狭い範囲の陰影も計算します。

屋根の色と地表には国土地理院のシームレス空中写真を使います。「標準」「高い」では、広域の写真を取得した後、案内地点の周辺に限りズームレベル18の画像を重ねます。欠測時には広域の写真を維持します。補った外観や樹木、路面の区画線、街灯、夜の窓明かりは演出です。撮影年や整備範囲の違いから、写真と建物がずれることがあります。

「高い」は外観写真の解像度と建物の詳細度を優先します。「軽い」と「標準」では、街区が細かく分割されたつくば市、墨田区、甲府市、京都市中京区に同じ年度の写真付き LOD2 を使います。遠景には周辺の自治体の LOD1 を利用します。「軽い」では隣の街区から順に最大5地域、通信量やメモリに制約のある端末では最大2地域を遠景として読み込みます。案内地点周辺の地域は別に読み込みます。補助の写真や道路データが取得できない場合も飛行を続けられます。

外観写真は、画面で大きく見える建物を優先して再展開します。高精細版にはダウンロード済みのデータを再利用し、画質ごとに画素数と圧縮画像の保持量に上限を設けています。省データ設定やメモリの少ない端末では高精細版を省略します。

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
| ドラッグ | 見回す |
| ホイール、2本指を広げる・閉じる | 拡大・縮小 |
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
- 446地域は PLATEAU VIEW の建築物（3D Tiles）を使用します。[安芸市](https://www.geospatial.jp/ckan/dataset/plateau-39203-aki-shi-2025)は、2025年度の国土交通省の配布 ZIP 内にある建築物の 3D Tiles を展開します。通常は建物に必要な約7 MBを範囲指定で取得します。
- [香南市](https://www.geospatial.jp/ckan/dataset/plateau-39211-konan-shi-2025)は、OpenStreetMap に取り込まれた PLATEAU 由来の建物のうち、夜須町周辺の4,825棟を使います。建物の外形と登録された高さから立体化し、壁と屋根の色は演出しています。建物データは [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) を加工したもので、[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) で配布します。[GeoJSON](src/assets/konan.geojson) は香南市の遊覧画面下部「建物データ」からも保存できます。手結港の案内は[高知県観光情報](https://kochi-tabi.jp/search_spot_event.html?id=16219)を参考にしました。
- 一部の周遊便の中心は国土交通省の[国土数値情報「市町村役場等及び公的集会施設データ」](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P05-v3_0.html)（2022年）を加工して決めています。
- 全国案内の地図は国土交通省の[国土数値情報「行政区域データ」](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html)（2025年1月1日）の都道府県別 GeoJSON を簡略化しました。[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。原典の承認表記は「測量法に基づく国土地理院長承認（複製）R 6JHf 503」です。
- 屋根・地表の写真、樹木の分布、水面の形、航路図、カメラの目標高度には[国土地理院のシームレス空中写真・標高タイル](https://maps.gsi.go.jp/development/ichiran.html)を加工して使用しています。[地理院地図Vector](https://maps.gsi.go.jp/vector/)（experimental_bvmap）の地名、位置、読み、道路、鉄道、水域も加工して使用しています。[地物等の属性一覧](https://maps.gsi.go.jp/help/pdf/vector/attribute.pdf)のズームレベル14の定義に従っています。待機画面もこれらの地理データを使って描画しています。
- 架空の機長には MakeHuman / MPFB の CC0 素材を加工して使用し、日本語の案内は Kokoro-82M で合成しています。

地形の承認表記、素材の入手先、ライブラリのライセンスは [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) にまとめています。

## 開発と検証

`src/flight.js` は航路、速度、高度、機首、視点と運航時刻を定義します。`src/guide.js` の案内時刻を、音源の再生、口の動き、画面と動画の字幕が共用します。前回の選択は端末内に保存します。URL に `?plan=bridge&time=morning&weather=cloudy&q=low` のように付けると初期値を指定できます。

- `city` は `all`、`yokohama`、5桁の地域コード、または [名所便](src/highlights.json) の英字名
- 横浜港の `plan` は `city`、`park`、`bridge`
- `time` は `morning`、`day`、`dusk`、`night`
- `weather` は `clear`、`cloudy`、`rain`
- `q` は `low`、`medium`、`high`
- `street` は街角の番号（1〜6）です。`view` を併記すると、その秒数から交通の時計が動きます。
- `view` は街を見渡す位置を搭乗開始からの秒数で指定します。`zoom` は通常の縦画角 55 度から引く値で、−12〜40 に制限します。`?city=sumida&time=day&weather=clear&view=124&zoom=40` で墨田の住宅街を最大倍率で開けます。

`npm test` は横浜の3コースを毎秒30点、全国448コースを毎秒10点で検査し、全時間帯・天気で台詞の時刻、字幕、音声素材を照合します。また、各地域の案内中の視線を0.25秒ごとに確認します。遮蔽物や実景の描画は別途ブラウザで確認します。次は Linux の Chromium を使う例です。通常の GPU 環境では `SHOT_LLVMPIPE` は不要です。

```sh
export CHROME_PATH=/usr/bin/chromium SHOT_HTTP=1
node build.mjs --japan --cloudflare
npm run test:atlas
npm run test:directory
npm run test:map
npm run test:site
npm run test:board -- tokyo
SHOT_ASSETS=1 npm run test:board -- 34203
SHOT_ASSETS=1 npm run test:scene -- sumida
SHOT_ASSETS=1 npm run test:street -- sumida
SHOT_CITY=tokyo npm run test:live
REAL=1 node test/shot.mjs title,70 low "&city=sumida&time=morning" 1280x720
REAL=1 SHOT_HDR=1 SHOT_ZOOM=30 node test/shot.mjs 70 low "&city=13111&time=day&weather=clear" 1440x810
npm run shot:real
npm run flow:real
npm run test:live -- city park bridge
REAL=1 node test/shot.mjs title,75,100,200 medium "&plan=bridge&time=day&weather=clear" 1440x810
```

`SHOT_HTTP=1` は HTML 本体だけを Playwright のローカル応答で渡します。`SHOT_ASSETS=1` では分割した静的サイト版を同様に検査します。`test:map` は4種類の画面で地図の全選択肢をたどります。`test:site` は全便の音声ファイル、初期読み込みの範囲、WebGL や通信が使えないときの表示を確認します。全国便は通常3配信元、香南市は2配信元、横浜港は4配信元から地図を取得します。`SHOT_DIR` で保存先を変更できます。ソフトウェア描画時は `SHOT_LLVMPIPE=1` で Mesa を選べます。テストのうち `flow:real` はボタン操作の合間に時計を進め、`test:live` は指定した全便を通常の時間で再生します。`REAL=1` のない従来の `shot` と `flow` は仮データ専用です。実景の確認には使いません。

`SHOT_HDR=1` は大気散乱の前に描画結果の全画素を読みます。遠景の建物や細い壁の計算で、色に NaN または無限大が含まれるとテストが失敗します。

### 保存済みの道路で走行を検査する

地理院地図Vector の道路タイルを保存している場合は、`14/{x}/{y}.pbf` の親ディレクトリを指定します。各地域の中心から東西南北に約 2.3 km の範囲にかかるタイルのうち、手元にある分を使います。通信は行いません。地域の指定を省くと全国448地域が対象です。

```sh
node test/road-sample.mjs /path/to/experimental_bvmap sumida osaka 13402
```

街角の候補を選べること、近くを車が走ることを確認します。信号の一周期を 0.12 秒刻みで調べ、出現・退出時の薄い車を除いて、車体の向きに合わせた長方形同士の重なりを検出します。地形や建物による遮蔽、路面の高さは別途 3D 画面で確認します。

### 同じ視点での比較

`test/shot.mjs` で修正前と修正後を同じ時刻・画質・解像度で撮影します。例では出力先をそれぞれ `shots/before/sumida-day-low` と `shots/after/sumida-day-low` とし、各ディレクトリに `124.jpg` を置きます。両方の `zoom/sumida-day-low/124.jpg` も用意すると、比較画面の「建物を拡大」で切り替えられます。拡大用の撮影は `SHOT_ZOOM=30` を付けます。

```sh
node test/compare.mjs shots/before shots/after shots/comparison.html sumida-day-low/124
node test/compare.mjs shots/before shots/after dist/cloudflare/comparison.html sumida-day-low/124 --web
npm run test:comparison
```

末尾に `tokyo-day-low/175` などの撮影場所と秒数を追加できます。通常は画像を埋め込んだ単体の HTML を生成します。`--web` を付けると同じフォルダに画像を書き出し、選択中の2枚だけを読み込みます。静的サイトと一緒に配信すると、比較した位置を3Dで開くリンクと、その街の搭乗画面に移るリンクも使えます。

## 公開地域の追加と検証

通常のビルドにカタログの再取得は不要です。更新時は Python 3.11 以降、NumPy、Pillow、PROJ の EGM96 グリッドを用意します。グリッドが別の場所にある場合は `--geoid /path/to/egm96_15.gtx` を付けます。`python3 scripts/catalog.py --check` は国土交通省のオープンデータ一覧と PLATEAU VIEW の建築物・CityGML のカタログを取得し、未収録の街、配信が終わった街、未対応の形式、選択中の建物の変更を報告します。差分があれば終了コード 1 を返し、収録データを書き換えません。`--cache` を付けると保存済みの目録があれば再利用するため、更新ごとに新しいディレクトリを指定してください。

```sh
python3 scripts/catalog.py --cache shots/catalog-YYYYMMDD
python3 scripts/scenery.py --cache shots/catalog-YYYYMMDD
python3 scripts/check_tiles.py --cache shots/catalog-YYYYMMDD
python3 scripts/check_tiles.py --cache shots/catalog-YYYYMMDD --supplementary
# 読み・案内地点・音声を更新した後に検査
FLIGHT_SAMPLES=1 npm test
python3 scripts/check_terrain.py --cache shots/catalog-YYYYMMDD
# 建物の形状まで詳細検査する場合は DracoPy 2.2.0 も必要
python3 scripts/check_buildings.py --cache shots/catalog-YYYYMMDD
python3 scripts/routes_csv.py --output shots/routes.csv
```

配布のみの街は [scripts/alternate.py](scripts/alternate.py) に登録しています。PLATEAU VIEW に追加された場合は、再生成時にそちらを優先します。香南市の建物の更新時だけ `python3 scripts/konan.py` で Overpass API を1回呼び出し、`source` に PLATEAU の香南市の建物 ID が付いた閉じた外形を抽出します。保存済みの応答には `--input /path/to/overpass.json` を使えます。ユーザーの閲覧時に Overpass API への問い合わせは発生しません。

1. `catalog.py` は建築物の末端タイルが集中する領域を探し、役所の位置が分かる街ではその周辺を優先します。地理院標高タイルと建物の範囲を使って航路を作ります。島や山間部の指定点は `CENTERS`、名所は `src/highlights.json` にあります。名所の形式は URL 名、表示名、英字名、便名、中心経度・緯度、2地点の [名称、経度、緯度、目標高さ]、追加の周辺地域コードです。結果は `src/areas.json` です。
2. `scenery.py` は隣接地域の建物、橋梁、軽量表示用のモデルを `src/scenery.json` に、周遊経路の外側で遠景に使う地域を `src/horizon.json` にまとめます。`check_tiles.py` は各地域の中心に近い1ファイルを部分取得し、形式やサイズを `shots/verification.csv` に書きます。香南市は同梱した建物の出典・外形・高さと中心からの距離を検査します。`--supplementary` は軽量表示や周辺の建物、橋梁が対象です。これは配信の疎通確認です。
3. 自治体が増えたら `src/readings.json` に読みを追加し、下記の `--cities` で音声を作ります。政令指定都市の区名は `src/wardReadings.json` に入れます。通常の周遊便には `src/places.json` に2地点を [名称、経度、緯度、地表からの高さ、ひらがな、種別] で登録します。`scripts/streets.py` が地名、方角、距離を使って案内を生成します。位置や読みは地理院地図などで確認し、`--streets` で音声を作成してください。
4. 「名所めぐり」にする場合は `places.json` と重複させず、`highlights.json` に登録します。検索用の読みは `src/sightReadings.json`、個別解説の台本は英字名とそれに `_return` を付けた2つのキーで `scripts/lines.json` に追加します。初めて収録する都道府県には少なくとも1つ、名所めぐりの便を設定してください。
5. 案内地点を確定したら `catalog.py` と `scenery.py` を再実行します。`FLIGHT_SAMPLES=1` で各便の経路を保存し、`check_terrain.py` で発着場、機体と地表との間隔、案内地点への見通しを検査します。建物や樹木による視線の遮蔽は対象外です。別途 `check_buildings.py` は0.5秒ごとの機体の位置に対して建物・橋の末端タイルの範囲を調べます。バルコニーと屋上設備の張り出しも考慮して水平方向に22.5 m、垂直方向に16 mの余裕を取ってタイルに近づく場合は、該当する b3dm を取得して棟ごとに再検査します。現在の詳細検査は座標の変換に CESIUM_RTC を使用する単一メッシュの Draco データに対応し、それ以外の形式で詳細検査が必要な場合は停止します。`routes_csv.py` は配信の検査結果と便の情報を一覧にします。配信先が決まっていれば `--base https://example.com/` で URL を指定できます。
6. ビルドとブラウザ検査で実際の見え方を確認します。待機画面の写真を更新するときは `SAVE_COVER=shots/city.webp` を付けて `REAL=1 node test/shot.mjs title` を実行し、描画内容を確認してから `src/assets` と `src/photos.js` を更新します。

全国地図の輪郭を更新する場合は、GDAL の Python バインディングを用意し、上記の国土数値情報から取得したデータを `python3 scripts/japan.py /path/to/N03-20250101_prefecture.geojson` で変換します。通常のビルドには不要です。

CSV には各便の「見どころ①」「見どころ②」を昼の晴天で開くリンクが入ります。時刻は `viewpoints` から書き出した値を使い、896か所すべてで機長の案内中に対象を向く区間に収まることを確認します。最後の2列からは、同じ街の昼と夜の街角を直接開けます。

## 静的サイト用のビルド

`npm run build:cloudflare` で `dist/cloudflare` に `index.html`、レスポンスヘッダー用の `_headers` と、分割した画像・スクリプト・音声を出力します。ファイルはディレクトリごと配信します。一覧では3Dエンジンを読まず、街を選ぶとその便の音声と共通部分を取得します。配信後は `?city=all` で全国の一覧、指定なしで横浜港が開きます。ローカルで1ファイルとして使う場合は `npm run build:japan` を実行します。リポジトリ直下の `index.html` はビルド用のひな型です。

## 動画

### 街角の映像

Chromium、FFmpeg（libx264）、Noto Sans CJK JP を用意します。ブラウザで3Dシーンを毎秒30コマ描画し、地名と出典を入れた 1920×1080 の無音 MP4 を書き出します。出力ファイル名、街、時間帯、天気に続けて、`街角番号/開始秒/ズーム/長さ（秒）` を必要な数だけ指定します。

```sh
npm run build:cloudflare
export CHROME_PATH=/usr/bin/chromium SHOT_ASSETS=1
npm run movie:street -- shots/sumida.mp4 sumida day clear 1/135/31/9 2/95/35/10
npm run movie:street -- shots/toshima.mp4 13362 day clear 1/70/23/12
npm run movie:street -- shots/sapporo.mp4 sapporo day rain 2/92/33/11
npm run movie:street -- shots/osaka.mp4 osaka night clear 1/96/26/18
```

### 全国版の試乗映像

FFmpeg（libx264、AAC、libass）、Noto Serif CJK JP、Noto Sans CJK JP と Chromium を用意します。下記のコマンドでは東京・押上、札幌、岐阜、東京・丸の内、大阪の実際の遊覧画面を 1280×720、24 fps で撮影します。合成音声と機内の効果音もブラウザ版と同じものを使用します。各区間と出発時刻は [test/japan-film.mjs](test/japan-film.mjs) にあります。

```sh
npm run build
export CHROME_PATH=/usr/bin/chromium SHOT_HTTP=1 REAL=1
node test/japan-film.mjs shots/japan-film
python3 test/movie-check.py shots/japan-film/reel shots/japan-film/minatobi-japan.mp4
```

出力は45秒の `shots/japan-film/minatobi-japan.mp4` です。標準画質で1920×1080、24 fps の試乗映像を作る場合は、別の出力先を指定して `MOVIE_FULL_HD=1 node test/japan-film.mjs shots/film-hd` を実行します。ほかの街で全行程を収録する場合は下記の `node test/movie.mjs` の行に `SHOT_CITY=sumida` のように英字名か5桁の地域コードを付け、プランは `city` を指定します。音声・動画の書き出し時は収録先の設定を引き継ぎます。

建物に寄って見る45秒版は、押上・蒲田・竹原・丸の内・梅田を収録します。各場面で機内カメラのズームを変えてから、その画角に合わせて建物を読み込みます。`MOVIE_ZOOM` で個別に収録するときの範囲はアプリと同じ −12〜30 です。

```sh
npm run test:film-routes
export CHROME_PATH=/usr/bin/chromium SHOT_HTTP=1 REAL=1
MOVIE_BUILDINGS=1 MOVIE_FULL_HD=1 node test/japan-film.mjs shots/buildings
python3 test/movie-check.py shots/buildings/reel shots/buildings/minatobi-buildings.mp4
```

### 横浜港の全行程とダイジェスト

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
python3 scripts/voice.py /path/to/model --streets
npm test
npm run build
```

キーを省くと選択した種類の全台詞を生成します。声は合成音声、機長は架空の3D人物です。地理データ、顔の素材、各ライブラリの出典とライセンスは [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) とビルド済み HTML に収録しています。
