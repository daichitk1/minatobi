# minatobi

港灯（みなとび）— PLATEAUの3D都市モデルを使った、横浜ヘリ遊覧の試作です。

作業を続けるときは、先に [HANDOFF.md](HANDOFF.md) を読んでください。

```
npm ci --legacy-peer-deps
npm run build
```

`dist/minatobi-heli-yokohama.html` ができます。PCのChromeかEdgeで開いてください。

## 実データの描画テスト

配信元への通信が必要です。1回の検証で数百MB以上を読み込むことがあります。

```sh
npm run shot:real
REAL=1 npm run flow
```

画面は `shots/` に保存されます。撮影ログの `sets` は各データの可視タイル数、失敗数、写真マップ付きメッシュ数です。`cacheMB` は 3d-tiles-renderer の共有キャッシュ推計で、GPU 全体のメモリ使用量とは異なります。

Chrome のパスが異なる場合は `CHROME_PATH` を指定します。file: を開けない環境では `SHOT_HTTP=1` で HTML 本体だけを Playwright から渡せます。HTTP サーバーは起動しません。次の例では外部の地図・建物データをすべて配信元から読み込みます。

```sh
CHROME_PATH=/usr/bin/chromium SHOT_HTTP=1 REAL=1 node test/shot.mjs 59.4,29.5,42 medium "&noclouds" 1440x810
```

`SHOT_DIR` で画像の保存先を変えられます。実データを使う場合は必ず `REAL=1` または `npm run shot:real` を指定してください。
