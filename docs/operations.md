# 運用方針

## 基本方針

| 項目 | 方針 |
|---|---|
| 公開範囲 | 一般公開 |
| ホスティング | GitHub Pages（GitHub Actions でデプロイ） |
| リポジトリ | public（ソース・参考資料も公開される前提） |
| 技術 | 素の HTML / CSS / JS。ビルド工程なし |
| リポジトリURL | https://github.com/TAKA-MEER/TAKA-MEER_page |
| 公開URL | https://taka-meer.github.io/TAKA-MEER_page/ |
| 管理者 | 1名（yisahia787） |
| ブランチ | `main` のみ。push = 本番反映 |
| 作業環境 | Windows と Ubuntu の両方（下記「複数環境での作業」参照） |
| 独自ドメイン | 任意。URL を外部（チラシ・発表資料等）に載せる前に決める |

## 公開してよい情報の基準

リポジトリもサイトも誰でも見られる。迷ったら `reference/private/` に置き、載せない。

**載せない／確認してから載せるもの**

- 現場（設置先の建物・設備）を特定できる写真や名称
- 配電盤内部の詳細な写真、配線図、設備の型番（セキュリティ上の配慮）
- 本人の同意がないメンバーの氏名・顔写真
- 共同研究先・企業との契約上、非公開の情報
- 未発表の論文・特許出願前の技術詳細
- 個人の連絡先（問い合わせ先はプロジェクト用のアドレスかフォームにする）

## ディレクトリの使い分け

```
site/                  公開されるファイル（ここだけがWebに出る）
  index.html
  404.html
  assets/css|js|img|models/
reference/             参考資料（公開OKのもの）
  private/             公開NGの資料（gitignore、ローカルのみ）
docs/                  運用ドキュメント
.github/workflows/     デプロイ設定
```

`reference/private/` は Git 管理外なので、**作成したPCにしか存在しない**（Windows と Ubuntu の間でも同期されない）。必要なら USB・クラウドストレージ等で個別に共有し、バックアップも取ること。

## 複数環境での作業

| 環境 | 主な役割 |
|---|---|
| Windows | SolidWorks での CAD 画像作成、サイト編集 |
| Ubuntu | ロボット制御ソフト（実機の写真・動画・ログ取得）、サイト編集 |

- **作業開始時に必ず `git pull`、終了時に commit & push**。片方で push し忘れると、もう片方で競合する
- 改行コードは `.gitattributes` で LF に統一済み。エディタは `.editorconfig` に従う（VS Code は EditorConfig 拡張を入れる）
- ファイル名は半角英数字・ハイフンのみ。大文字小文字だけ違うファイル名は作らない（Windows では同じファイル扱いになる）
- CAD 由来の画像は Windows で書き出し、加工後 `site/assets/img/` に置いて push する。Ubuntu 側では pull して使う
- ロボット制御ソフト本体のコードはこのリポジトリに置かない（別リポジトリで管理し、必要ならリンクする）

## 更新フロー

1. `git pull`
2. `reference/` に資料を追加（必要なら）
3. `site/` を編集
4. ローカルで確認
   ```
   python -m http.server 8000 -d site     # Windows
   python3 -m http.server 8000 -d site    # Ubuntu
   ```
   → http://localhost:8000 を開く。スマホ幅（DevTools のデバイスモード）でも確認する
5. コミットして `main` に push
6. GitHub の Actions タブでデプロイ成功を確認（1〜2分）

大きな変更（デザイン刷新など）はブランチを切って作業し、確認後に `main` へマージする。

## 共通の CSS・JS

2026-12 に全ページを作り直したときの形。ヘッダー・フッターは各ページに直書き（CLAUDE.md の「ページ構成」）。

| ファイル | 役目 | 使うページ |
|---|---|---|
| `assets/css/style.css` | 全ページの見た目。色・文字の大きさは先頭の `:root` の変数 | 全ページ |
| `assets/js/site.js` | メニューの開閉、大見出しが1行ずつ出る、`data-odo` の数字が転がる、`data-draw` の線が引かれる | 全ページ（`defer`） |
| `assets/js/robot-scene.js` | 頭の3D の共通部分。robot.glb を白い地に置き、昇降と腕の姿勢を 0〜1 で決める | 下の2つから読む |
| `assets/js/home-hero.js` | トップの頭。下へ送るとカメラが上がり「カメラの高さ」の数字が転がる | `index.html` |
| `assets/js/head-robot.js` | 機能ページの頭の3D（`data-head-robot="lift"` はカメラが伸びる、`"arm"` は伸びてから腕が起きる） | `lift/`、`measure/` |
| `assets/js/lift-viewer.js` | 機体の3Dビューア（スライダーで動かせる。`data-lift-viewer="look"` は外観確認：カメラを上げて盤の上へ向け、見ている所を枠で示す。値なしは測定の流れ） | `lift/`（look）、`measure/` |

- **JS が無くても全部読める**ように作る。隠す CSS は `<html>` に `.js` が付いたとき（site.js が付ける）だけ効かせる。動きを減らす設定（prefers-reduced-motion）では、動かさずに最後の状態を見せる
- **数字が転がる**：`<span data-odo>3.5</span>` のように、要素の文字が最後の値。site.js がその場で桁を組み立てる
- **線が引かれる**：SVG に `data-draw` を付け、引く線に `class="draw"`（`data-delay`・`data-dur` で秒数）。線のあとに出す文字は `class="after-draw"`（`style="--after: 2.2s"`）
- **頭の3D**：3D を読む前と、読めない端末では静止画 `assets/img/robot-still.png` を出す。静止画と3D は同じ構図（カメラの向き・距離・ずらし）で重ねているので、`robot-scene.js` のカメラの値を変えたら静止画も書き出し直す
- **ダークモードはやめた**（2026-12。PV・ポスターに合わせて白に統一）。`prefers-color-scheme` は使わない
- 動きを足すときは docs/site-plan.md「デザインの決まり」の5つの動きの中で考える
- 変更したら `tools/check/check_site.py` を実行し、`OK` になるのを確かめる（ページの共通部分・リンク・画像の alt などを調べる）

## 画像・動画のルール

- **位置情報を消す**：スマホ写真は EXIF に GPS 情報が入っている。公開前に必ず除去する
- **サイズ**：横幅は最大 1920px 程度、1枚 500KB 以下を目安。形式は写真なら JPEG / WebP、図なら PNG / SVG
- **ファイル名**：半角英数字・ハイフンのみ（例：`robot-overview-2026-10.jpg`）
- **動画**：リポジトリに直接置かない（GitHub は 100MB 制限、Pages にも容量制限がある）。YouTube 等に上げて埋め込む
- **alt 属性**：すべての画像に内容を説明する alt を付ける
- CAD 画像は SolidWorks からスクリーンショット／エクスポートして使う。元の CAD ファイル（.SLDPRT 等）は置かない

## 独自ドメインを導入する場合

1. ドメインを取得（Cloudflare Registrar、お名前.com など）
2. DNS に GitHub Pages 用のレコードを設定
   - サブドメイン（例 `www.example.com`）：`CNAME` → `taka-meer.github.io`
   - ルートドメイン：`A` レコードを GitHub 指定の4つの IP に向ける
3. GitHub の Settings → Pages → Custom domain に入力し、「Enforce HTTPS」を有効化
4. ドメイン更新期限をカレンダーに登録する（失効すると第三者に取得されるリスクがある）

## 定期的に見直すこと

- 開発進捗セクションの更新（目安：マイルストーンごと）
- リンク切れの確認
- 掲載情報が古くなっていないか（メンバー、所属、連絡先）

## 外部ライブラリ

| ライブラリ | 用途 | 置き場所 | 導入 |
|---|---|---|---|
| three.js r160（MIT） | トップ・`lift/`・`measure/` の頭の3D と、`lift/`・`measure/` の機体3Dビューア | `site/assets/js/vendor/three/` | 2026-10-17 承認 |

- 文字は Google Fonts（Noto Sans JP・Inter Tight）を読み込む。読めないときは端末の日本語フォントで表示される

- CDN ではなくリポジトリに同梱し（ビルド不要、importmap で読み込む）、外部サービスの停止に左右されないようにしている
- 使っている addons は `controls/OrbitControls.js`、`loaders/GLTFLoader.js`、`utils/BufferGeometryUtils.js`（GLTFLoader が使う）

## 3Dモデル（Blender モデルからの書き出し）

`lift/` と `measure/` の3Dビューアは `site/assets/models/robot.glb` を表示する（同じ `lift-viewer.js`）。
元は「測定期統合設計」の Blender モデル（`測定期統合設計.blend`。SOLIDWORKS の `統合設計.SLDASM` から作り、CAD に無い配線・ロープなどを写真から足したもの）。
モデルが更新されたら、Blender（4.2 以降。Windows・Ubuntu どちらでも）で書き出し直す。

```
blender -b "<どこか>/測定期統合設計3Dモデル/測定期統合設計.blend" --python tools/cad/export_measure_glb.py
```

- .blend は変更しない（読み込んだ中で姿勢を変えて書き出すだけ）。.blend 自体はリポジトリに置かない
- 可動部（昇降の中段・上段、腕、先端、カメラ、ドラム）はノードに分けて書き出し、動かし方（ドライバの式を直したもの）を `robot` ノードの extras に入れる。ロープ・ケーブルは姿勢ごとの形をモーフターゲットにする。.blend の可動部やドライバの式が変わったら、スクリプトの `MOVING`・`POSE`・`MORPHS` と extras を直す
- 面数の多い部品は `FACE_KEEP`・`FACE_RATIO`・`FACE_MAX` で間引き、頂点を量子化する（約54万面 → 約11万面、約3MB）
- 昇降の量（中段 557mm・上段 250mm）と先端の押し出し量（150mm、仮）はスクリプトの定数。モデルの「使い方.md」の値に合わせている
- ページの「〇年〇月時点」は書き出した日付から自動で入る
- 3Dモデルは画像より設計の情報量が多い。公開してよい範囲か（「公開してよい情報の基準」）を書き出しのたびに確認する。機体の下の回路の中身は乱数で敷き詰めた雰囲気の再現で、実物の配置ではない（ページの注記にも書いている）

`tools/cad/export_robot_glb.py`（SolidWorks から直接書き出す旧方式。Windows・pywin32 が必要）は、2026-12 に Blender 経由へ切り替えたので使っていない。
