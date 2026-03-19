# 📼 Tape Player

Web Audio API を使ったカセットテープ風オーディオプレーヤー。  
ブラウザ上でリアルなテープサウンドを再現します。

## ✨ 特徴

- **テープエミュレーション DSP**
  - ワウ・フラッター（Wow + Flutter 2系統 LFO）
  - 非対称サチュレーション（偶数次倍音による磁気飽和感）
  - ヒスノイズ（低速 LFO によるゲイン変調で自然な揺らぎ）
  - ハイカットフィルター（テープ帯域の再現）
  - ウォームネスフィルター（低中域 300Hz ブースト）
  - ピッチシフト（テープモーターの速度偏差）
  - アジマスずれ（LR 位相差によるステレオ劣化）

- **テープ品質プリセット**
  - **Type I 劣化品** — 使い込まれたノーマルテープ、こもった温かみ
  - **Type I 標準** — ラジカセ・ウォークマン世代の定番
  - **Type II Chrome** — 高バイアス、音楽録音の上位モデル
  - **Type IV Metal** — カセット最高峰、クリアで広帯域

- **UI**
  - カセットデッキ風デザイン（リール回転アニメーション付き）
  - ドラッグ＆ドロップでファイル読み込み
  - エフェクト ON/OFF スイッチ（原音との比較）
  - 各パラメータのリアルタイム調整スライダー

## 🚀 セットアップ

```bash
# クローン
git clone https://github.com/TomXV/tape-player.git
cd tape-player

# 依存関係インストール
bun install

# 開発サーバー起動
bun run dev
```

## 🛠️ テクノロジー

- [React](https://react.dev/) 19
- [TypeScript](https://www.typescriptlang.org/)
- [Vite](https://vite.dev/)
- [Bun](https://bun.sh/)
- [Web Audio API](https://developer.mozilla.org/ja/docs/Web/API/Web_Audio_API)

## 📁 構成

```
src/
├── hooks/
│   └── useTapeEngine.ts    # DSP エンジン（Web Audio API）
├── components/
│   ├── TapePlayer.tsx      # プレーヤー UI
│   └── TapePlayer.css      # スタイル
├── App.tsx
└── main.tsx
```

## 🎛️ パラメータ一覧

| パラメータ | 説明 | 範囲 |
|-----------|------|------|
| HIGH CUT | 高域カットオフ周波数 | 3,000 – 20,000 Hz |
| WOW/FLT | ワウ・フラッターの強さ | 0 – 1 |
| SATUR. | サチュレーション（歪み） | 0 – 1 |
| NOISE | ヒスノイズレベル | 0 – 1 |
| WARMTH | 低中域の厚み | 0 – 1 |
| PITCH | 再生ピッチ（モーター速度） | 0.950 – 1.050 |

## 📝 ライセンス

MIT

## 👤 作者

[TomXV](https://github.com/TomXV)
