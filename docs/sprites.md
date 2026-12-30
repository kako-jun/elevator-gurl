# Sprite Assets

上書きすれば即反映されるプレースホルダ PNG 一覧。

## ファイル一覧

| ファイル                            | サイズ  | 内容                             |
| ----------------------------------- | ------- | -------------------------------- |
| public/assets/turing-idle.png       | 20×32   | チューリン 待機ポーズ（コマ0）   |
| public/assets/turing-reading.png    | 20×32   | チューリン 読書中ポーズ（コマ1） |
| public/assets/resident-normal-0.png | 16×24   | 一般住民 コマ0                   |
| public/assets/resident-normal-1.png | 16×24   | 一般住民 コマ1                   |
| public/assets/resident-elder-0.png  | 16×24   | 長老タイプ コマ0                 |
| public/assets/resident-elder-1.png  | 16×24   | 長老タイプ コマ1                 |
| public/assets/resident-child-0.png  | 16×24   | 子供タイプ コマ0                 |
| public/assets/resident-child-1.png  | 16×24   | 子供タイプ コマ1                 |

## 背景スプライト（香港夜景・Issue #66）

プレイ画面の遠景は、ビル1棟ずつのスプライトを多層に重ねて描く
（1枚絵への焼き込みはしない。1棟だけ描き直せばその棟だけ差し替わる）。
配置（座標・層・描画順）は `src/assets/bgLayout.ts` が正本。

| ファイル                                     | 内容                                            |
| -------------------------------------------- | ----------------------------------------------- |
| public/assets/bg/sky.png                     | 夜空（グラデ・星・三日月・山影）                |
| public/assets/bg/towers/f01〜f10-\*.png      | 遠景の高層（棟別。尖塔・段型・双塔・工事中など） |
| public/assets/bg/towers/ridge-1〜5.png       | 高層と雑居ビルの間の稜線の塔（棟別。層は far）  |
| public/assets/bg/buildings/b1〜b6-\*.png     | 中景の雑居ビル（棟別。棟ごとに描き分け）        |
| public/assets/bg/buildings/b1〜b6-\*-glow.png | 各棟の看板グロー（光の滲み）                    |
| public/assets/bg/street.png                  | 電線 + 路面の店舗帯                             |

- パララックス: 遠景（sky / towers）= カメラの 0.3 倍、中景（buildings / street）= 0.6 倍。現行の階数上限ではビルが常に全景に収まりカメラがスクロールしないため、現行ビルドでの移動量は 0（配線はスクロール時用。DESIGN.md Phase 4 参照）
- 夜空（sky）と店舗帯・電線（street）はビルではないため各1枚のスプライト。棟別スプライトの原則はビル（棟）に対するもの
- 再生成: `python3 tools/gen_hk_bg.py`（PNG と `bgLayout.ts` をまとめて生成する）
- 旧プレースホルダ `public/assets/building-bg.png` は #66 で廃止した

## 差し替え手順

1. 上記パスに同サイズ（推奨）の PNG を上書き
2. `npm run build` または `npm run dev` で確認
3. alpha 値が薄い場合は PlayScene.ts の該当箇所（コメント `プレースホルダは薄く`）を `alpha = 1.0` に変更

## アニメーション仕様

- 住民スプライトは 2 コマ（コマ0 / コマ1）を 400ms 交互に切り替え
- チューリンは待機中 = turing-idle.png、移動中 = turing-reading.png
