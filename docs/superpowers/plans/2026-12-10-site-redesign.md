# 紹介サイト 全面リニューアル 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 全16ページを、PV・ポスターと同じ白地＋青のデザインの仕組みで作り直し、トップを「3D の機体が主役」（案A）にする。

**Architecture:** URL とファイルの並びはそのまま。`style.css`（色・文字・部品）と `site.js`（メニュー・見出しの出方・数字が転がる・線が引かれる）を全ページで共有し、3D は `robot-scene.js`（機体の読み込みと姿勢）を土台に、トップ用 `home-hero.js` と既存の `lift-viewer.js` が使う。ヘッダー・フッターは今までどおり各ページに直書きし、そろっているかは検査スクリプトで確かめる。

**Tech Stack:** 素の HTML / CSS / JS（ビルドなし）、three.js r160（同梱済み）、Google Fonts（Noto Sans JP・Inter Tight）、検査は Python 3 標準ライブラリだけ、画面の確認は Playwright。

**Spec:** `docs/superpowers/specs/2026-12-10-site-redesign-design.md`

## Global Constraints

- URL は全部そのまま：`index.html`、`404.html`、`day/index.html`、`move/index.html`、`move/tech.html`、`lift/index.html`、`lift/tech.html`、`lift/strength.html`、`measure/index.html`、`measure/tech.html`、`records/index.html`、`records/tech.html`、`project/index.html`、`project/lessons.html`、`project/development.html`、`glossary/index.html`
- 色は6色＋赤だけ：`#0785D5` `#91BDE8` `#D9EAF5` `#FF823F` `#FFFFFF` `#111111`、例外 `#D7261E`。オレンジは文字に使わない。灰は `rgba(17,17,17,.62)`
- 文字：Noto Sans JP（400/700/900）、数字は Inter Tight（800）。本文はスマホ 17px・PC 18px、行間 1.9
- ナビの順（全ページ同じ）：概要 → お立会試験の1日 → 見る（`lift/`）→ 走る（`move/`）→ 測る（`measure/`）→ 記録する（`records/`）→ プロジェクトについて → 用語集
- 動きは設計書 §6 の表の5種類だけ。JS が無いとき・動きを減らす設定のときも、文字はすべて見える
- 外部ライブラリは新しく入れない。画像は 500KB 以下・alt 必須
- 概要の数字だけポスターに合わせる：盤の高さ「約2.3〜3.3m」、カメラ「最大 約3.5m」。カメラのいちばん低い高さは決まるまで「約2.5m」（設計書 §12）
- 事実（数字・仕様・結果）は今のサイトの文から変えない。言い回しを短く・やさしくするのはよい
- 作業はブランチ `redesign-2026-12`。commit はしてよいが、`main` へのマージと push はユーザーの承認後

## Review Focus

1. **3D が動かない端末・読み込み失敗**：機体の静止画が出て、文字はすべて読める → Task 3 の確認手順（robot.glb の読み込みを止めて撮る）
2. **幅の狭いスマホ（320px）**：「記録する」などの大きな一語、大きな数字、表が画面からはみ出さない（横スクロールが出ない）→ `check_overflow` を各タスクの確認に入れる
3. **文字と機体・数字と次の枠が重ならない**（ユーザーが一度指摘した点）→ Task 3 でスクロールの 0・途中・終わり・次の枠の4か所を撮る
4. **動きを減らす設定・JS なし**：見出しが隠れたまま、数字が 0 のまま、にならない → Task 2 の検査（`.js` クラスが無いと隠さない作り）と確認
5. **長い表（技術詳細）**：スマホで表の中だけ横に送れ、ページ全体ははみ出さない → Task 7 の確認

---

### Task 1: ブランチと検査スクリプト

**Files:**
- Create: `tools/check/check_site.py`

**Interfaces:**
- Produces: `python tools/check/check_site.py` — 問題があれば1行ずつ出して終了コード 1、無ければ `OK (16 pages)` で 0

- [ ] **Step 1: ブランチを切る**：`git pull` のあと `git switch -c redesign-2026-12`
- [ ] **Step 2: 検査を書く**（`html.parser` だけ使う）。検査する内容：
  - 上の16ファイルがある
  - サイト内の `href`・`src`（相対パス）が実在するファイル・フォルダを指す（`404.html` は `/TAKA-MEER_page/` を `site/` に読み替える）
  - すべての `<img>` に空でない `alt`
  - `<html lang="ja">` と viewport の meta がある
  - ヘッダーのメニューとフッターのナビのリンク文字が、Global Constraints の順で全ページ同じ
  - 古い名残が無い：`BIZ+UDPGothic`、`Barlow+Condensed`、`prefers-color-scheme: dark`
- [ ] **Step 3: 今のサイトで走らせ、ナビの順・古いフォントで落ちることを確かめる**：`python tools/check/check_site.py` → 終了コード 1
- [ ] **Step 4: Commit**：`git add tools/check/check_site.py` → `git commit -m "サイトの検査スクリプトを足す"`

### Task 2: デザインの仕組み（CSS・共通 JS・画像）と 404

**Files:**
- Rewrite: `site/assets/css/style.css`
- Create: `site/assets/js/site.js`、`site/assets/img/logo.png`（`mirs2602/1212/PV_v2/motion/out/logo_100.png` を 1520×660 に切り抜いたもの）、`site/assets/img/robot-still.png`（`mirs2602/1212/PV_v4/編集_仮/public/w3d/hero/hero_0001.png` の機体の部分を切り抜いたもの）
- Rewrite: `site/404.html`

**Interfaces:**
- Produces（全ページが使う）：
  - CSS 変数 `--blue --sky --pale --orange --ink --grey --line --red --jp --num --ease`
  - 部品のクラス：`.site-header` `.menu-button` `.site-menu` `.depth`、`.page-hero`（`.page-hero__word` 一語、`.page-hero__lead`、`.page-hero__system`）、`.statement`、`.figure-num`、`.compare`（`.compare__before` `.compare__after`）、`.steps`、`.checks`、`.table-wrap`、`.timeline`、`.toc`、`.deeper`、`.siblings`、`.band`（ペールブルーの面）、`.tag-dev`（開発中の印）、`.site-footer`
  - `site.js`（`<script src defer>`）：`<html>` に `js` クラスを付ける。`[data-reveal]` の見出しを行ごとに出す（1回だけ）。`[data-odo="3.5"]` を画面に入ったら転がす。`[data-draw]` の SVG の線を画面に入ったら引く。`.menu-button` でメニューを開閉（`aria-expanded`）。`prefers-reduced-motion` なら全部最後の状態にする
  - 隠すのは `.js [data-reveal]` のように `js` クラスがあるときだけ
- 3D の部品で使う変数名は変えない：`lift-viewer.js` が読む `--panel-soft --line --panel --muted` は、新しい色（`--pale` `--sky` など）を指す別名として残す

- [ ] **Step 1: `style.css` を書く**：設計書 §6 の色・文字の大きさ（スマホ／PC）・余白、上の部品。PC は 960px 以上で広げる
- [ ] **Step 2: `site.js` を書く**
- [ ] **Step 3: 画像2枚を作る**（PV 用の ffmpeg：`mirs2602/1212/PV_v2/motion/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe` の `-vf crop=`）。どちらも 500KB 以下
- [ ] **Step 4: `404.html` を新しいヘッダー・フッターで書き直す**（ヘッダー・フッターの完成形をここで決め、ほかのページはこれを写す）
- [ ] **Step 5: 確かめる**：`python -m http.server 8000 -d site` → `/404.html` を 390px と 1440px で撮る。メニューの開閉、JS を切ったときも文字が見えること
- [ ] **Step 6: Commit**：`git commit -m "新しいデザインの仕組み（色・文字・部品）と404を作る"`

### Task 3: 3D の土台とトップページ（案A）

**Files:**
- Create: `site/assets/js/robot-scene.js`、`site/assets/js/home-hero.js`
- Rewrite: `site/index.html`

**Interfaces:**
- Consumes: Task 2 の部品、`robot.glb`（`robot` ノードの `extras.taka`、ノード `lift_mid` `lift_top` `lift_drum` `pinion` `arm` `arm_drum` `tip`、モーフ `mid` `top` `arm<角度>`。読み方は今の `lift-viewer.js` と同じ）
- Produces: `createRobotScene(canvas, { target: [x,y,z], distance, shiftX, rings })` → `Promise<{ setLift(f /*0〜1*/), setArm(f /*0〜1*/), setYaw(rad), render(), dispose() }>`。読み込みに失敗したら reject

- [ ] **Step 1: `robot-scene.js` を書く**（試作 `top-a-v4.html` の `robotView` を元に、腕の姿勢も足す）
- [ ] **Step 2: `index.html` を書く**：設計書 §5・§8 のトップの順。大見出しの文は「配電盤の上を、／床に立ったまま／確かめる。」、添え書き「お立会試験を手伝うロボット／高見舎（たかみや）」。3D の後ろに `robot-still.png` を置き、3D が出たら消す
- [ ] **Step 3: `home-hero.js` を書く**：試作 v4 の値（固定する区間の高さ 2700px、カメラは進み 0.14〜0.94 で伸びる、数字は 0.12 から出る、文字側に白いスクリーン）。数字は「約2.5m → 3.5m」で転がす（設計書 §12）。画面外では描かない
- [ ] **Step 4: 確かめる**：390px で、スクロール 0・途中・伸びきり・次の枠が来たところの4枚を撮り、文字と機体・数字と次の枠が重ならないこと。320px で横にはみ出さないこと（`document.documentElement.scrollWidth <= innerWidth`）。`robot.glb` の読み込みを止めて静止画が出ること。1440px でも撮る
- [ ] **Step 5: 検査**：`python tools/check/check_site.py`（この時点ではほかのページのナビで落ちてよい。`index.html` と `404.html` についての指摘が無いこと）
- [ ] **Step 6: Commit**：`git commit -m "トップページを3Dの機体が主役の形に作り直す"`

### Task 4: 見る・測るのページ（3D）

**Files:**
- Rewrite: `site/lift/index.html`、`site/measure/index.html`
- Modify: `site/assets/js/lift-viewer.js`（色の読み方だけ。動きは変えない）

**Interfaces:**
- Consumes: `createRobotScene`（頭の 3D：見るは `setLift` をスクロールに合わせる、測るは `setArm`）、`.page-hero` `.compare` `.figure-num` `.steps` `.checks` `.toc` `.tag-dev` `.deeper`

- [ ] **Step 1: `lift/index.html`**：一語「見る」＋添え書き「盤の上を見る」＋`hve-system`。今まで → 高見舎なら、大きな数字（最大 約3.5m）、今の手順・3D ビューア・安全・別システムの節は中身そのまま新しい部品で
- [ ] **Step 2: `measure/index.html`**：一語「測る」＋「開発中」の印。長いので目次。節の中身はそのまま
- [ ] **Step 3: `lift-viewer.js` の `applyTheme` を新しい色に合わせ、ダークモードの切り替えを外す**
- [ ] **Step 4: 確かめる**：2ページを 390px・1440px で撮る。3D ビューアのスライダーとボタンが動くこと。320px ではみ出さないこと
- [ ] **Step 5: Commit**：`git commit -m "見る・測るのページを作り直す"`

### Task 5: 走る・記録するのページ（線と文字の動き）

**Files:**
- Rewrite: `site/move/index.html`、`site/records/index.html`

**Interfaces:**
- Consumes: `[data-draw]`（走る：保管場所 → 盤の前の道のり、30cm 手前で止まる）、`[data-odo]`、`.compare` `.steps`

- [ ] **Step 1: `move/index.html`**：一語「走る」＋「盤の前まで運ぶ」＋`th-system`。頭に道のりの線。追従走行と教示再生の比べを大きな数字で（10分50秒・5回 → 6分13秒・0回、校舎3階 約170m・各1回の値と添える）
- [ ] **Step 2: `records/index.html`**：一語「記録する」＋「試験を記録する」。頭に文字起こしが1行ずつ流れる動き（中身は今のページにある内容の言い換えだけ。発言の実例を作らない）。数字（11件中0件・3件中0件・約83%）を大きく
- [ ] **Step 3: 確かめる**：390px・1440px・320px
- [ ] **Step 4: Commit**：`git commit -m "走る・記録するのページを作り直す"`

### Task 6: お立会試験の1日と、プロジェクト・用語集

**Files:**
- Rewrite: `site/day/index.html`、`site/project/index.html`、`site/project/lessons.html`、`site/project/development.html`、`site/glossary/index.html`

- [ ] **Step 1: `day/`**：前もって → 当日 → 盤ごと（見る）→ 盤ごと（測る）→ 試験のあいだ → 試験のあと を `.timeline` で。各段から機能ページへのリンク
- [ ] **Step 2: プロジェクト3ページと用語集**：読み物の型（大見出し＋一文＋目次＋本文）。年表は `.timeline`
- [ ] **Step 3: 確かめる**：5ページを 390px・320px で撮り、はみ出しが無いこと
- [ ] **Step 4: Commit**：`git commit -m "1日の流れ・プロジェクト・用語集のページを作り直す"`

### Task 7: 技術詳細の5ページ

**Files:**
- Rewrite: `site/move/tech.html`、`site/lift/tech.html`、`site/lift/strength.html`、`site/measure/tech.html`、`site/records/tech.html`

- [ ] **Step 1: 5ページを読み物の型で**。表は `.table-wrap`、図（`assets/img/*.svg`・写真）はそのまま使う
- [ ] **Step 2: 確かめる**：390px で一番横に長い表のあるページを撮り、表の中だけ横に送れてページ全体ははみ出さないこと
- [ ] **Step 3: 検査が通ること**：`python tools/check/check_site.py` → `OK (16 pages)`
- [ ] **Step 4: Commit**：`git commit -m "技術詳細のページを作り直す"`

### Task 8: 文書を直し、見せて、公開する

**Files:**
- Modify: `docs/site-plan.md`（ナビの順・概要の数字・デザインの決まり）、`docs/operations.md`（ダークモードをやめたこと、共通 JS の説明）

- [ ] **Step 1: 文書を直して commit**：`git commit -m "サイト計画と運用の文書を新しいデザインに合わせる"`
- [ ] **Step 2: 全ページを 390px で撮り、ユーザーに見せる**（`main` との差分の要約も添える）
- [ ] **Step 3: 承認を受けたら**：`git pull --rebase origin main`（管理者の更新を取り込む）→ `main` にマージして push → Actions のデプロイ成功を確認 → 本番の URL をスマホ幅で開いて確かめる
