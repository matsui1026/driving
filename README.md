# 雪嶺ラリー

夕暮れの雪山を走る、ブラウザ用の3Dラリーゲームです。P4からスタートし、前の3台を抜いてP1を目指します。同じ部屋に入った人とは、リアルタイムに並んで走れます。

![12の描画技術を1つずつ積み上げた様子](docs/steps.jpg)

## 起動

Node.js 20 以上が必要です。

```bash
npm install
npm start          # http://localhost:8080
PORT=3000 npm start # ポートを変える場合
npm test           # 物理・コース・通信の自動テスト（17件）
```

ビルド工程はありません。`public/` を静的ホスティングに置くだけでも動きます。

## 遊び方

| メニュー | 内容 |
|---|---|
| レースを始める | CPU3台と1周（約5km） |
| 友だちと走る | 名前と合言葉を入れて合流。`Enter` で全員同時スタートのレース |
| ひとりで流す | 順位なし。ベストラップを記録。湖の氷上にも出られる |
| 12ステップ・デモを見る | 全技術OFFから約4秒ごとに1つずつON。自動運転でP4→P1 |

| キー | 操作 | キー | 操作 |
|---|---|---|---|
| `W` `S` / `↑` `↓` | アクセル / ブレーキ・後退 | `T` | 描画技術パネル |
| `A` `D` / `←` `→` | ハンドル | `1`〜`0` `-` `^` | 各技術のON/OFF |
| `Space` | サイドブレーキ（ドリフト） | `C` / `B` | カメラ切替 / 後ろを見る |
| `Shift` | ブースト | `H` | 録画用にUIを隠す |
| `R` | 道に戻る（長押しでやり直し） | `V` | 縦画面 9:16 |
| `F` / `G` | ホーン / ひとこと | `Esc` `P` / `M` | 一時停止 / 消音 |

ゲームパッド（RT/LT/A/B/左スティック）とスマートフォンのタッチ操作にも対応しています。

**速く走るコツ**: 曲がる前にアクセルを抜き、`Space` を短く入れて滑らせます。ドリフトと、前車の真後ろにつくスリップストリームでブーストがたまります。

## 12の描画技術

| # | 技術 | 実装箇所 |
|---|---|---|
| 1 | Procedural noise | `materials.js`（雪・轍・岩・樹氷）、`carmodel.js`（車体の汚れ） |
| 2 | Normal maps | `materials.js` の `normalTexture()` と `BUMP` |
| 3 | Roughness | `materials.js` 各素材の `rough` |
| 4 | Ambient occlusion | `post.js` の `mAO`（半解像度のスクリーンスペースAO） |
| 5 | HDRI sky | `env.js`（夕空を計算してHDR環境マップへ焼き込み） |
| 6 | Soft shadows | `env.js` の `sun.shadow`（プレイヤー周辺のみ） |
| 7 | Planar reflection | `scenery.js` の `renderReflection()`（湖の近くだけ低解像度で描画） |
| 8 | Subsurface scattering | `materials.js` の `SSS`（近似） |
| 9 | Particles | `fx.js`（雪煙・雪の塊・降雪） |
| 10 | Volumetric light | `post.js` の `mAO`（影マップを使うレイマーチ） |
| 11 | Motion blur | `post.js` の `mOut`（車は除外） |
| 12 | Color grade | `post.js` の `mOut`（色調・滲み・周辺減光・粒子） |

切り替えの状態は `effects.js` にまとまっています。画質は Low / Medium / High の3段階です。重い端末では自動で下げます（`?q=high` のように指定すると固定）。

## 構成

```
public/index.html, style.css   画面とHUD
public/src/main.js             ゲームループ、カメラ、レース、HUD、デモ
public/src/vehicle.js          車両物理（120Hz、4輪サスペンション、タイヤ、ドリフト補助）と自動運転
public/src/track.js            コース　　terrain.js  地形・森・当たり判定
public/src/scenery.js          景色　　　carmodel.js 車の3Dモデル（4車種）
public/src/net.js              通信　　　audio.js    エンジン音・環境音・音楽（すべて合成）
server/server.js               配信とWebSocket中継
test/                          自動テスト
```

## 通信

各プレイヤーが自分の車の状態を毎秒約20回送り、受け取った側が補間して表示します。経路は自動で選ばれます。

1. **Claudeのアーティファクト上**: 組み込みのルーム機能
2. **`npm start` のサーバー**: WebSocket 中継。1部屋12人まで
3. **静的ホスティング**: WebRTC の直接通信（接続の仲介に公開サーバー PeerJS を使用）

確認用に `?net=rtc`、`?net=local`（同じPCの別タブ）で固定できます。

## 既知の制限

- 開発環境にGPUがないため、実機でのフレームレートは未計測です。
- 車どうしの接触は各自の画面で計算します。通信の遅れにより、当たり方が人によって少し違って見えます。
- 不正対策はありません。友人どうしで遊ぶ前提です。
- WebRTC は、企業や学校など制限の厳しい回線ではつながらない場合があります。
- 裏に回したタブは送信が止まり、8秒で退室扱いになります。

## ライセンス表記

three.js（MIT）、PeerJS（MIT）を `public/vendor/` に同梱しています。
