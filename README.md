# AI Tracer Nazori-kun / AIトレーサー なぞり君 v1.3.2

[![Open the web app / Webアプリを開く](docs/assets/button-open.png)](https://furuyan1234.github.io/ai-tracer-nazori-kun/)
<a href="https://github.com/FURUYAN1234/ai-tracer-nazori-kun/archive/refs/heads/main.zip"><img src="docs/assets/button-download-zip.png" alt="Download the Windows source ZIP / Windows向けソースZIPをダウンロード" width="232" height="53"></a>
[![Download the bilingual manual PDF / 日英操作マニュアルPDFをダウンロード](docs/assets/button-manual.png)](https://raw.githubusercontent.com/FURUYAN1234/ai-tracer-nazori-kun/main/downloads/nazori-kun-manual.pdf)
[![Download the Nazori-kun skill ZIP / なぞり君専用スキルをダウンロード](https://img.shields.io/badge/ZIP-Nazori--kun%20Skill%20%2F%20専用スキル-804376?style=for-the-badge)](https://raw.githubusercontent.com/FURUYAN1234/ai-tracer-nazori-kun/main/downloads/nazori-kun-skill.zip)
[![Read the illustrated note guide / noteの画像付き解説を読む](https://img.shields.io/badge/note-Illustrated%20Guide%20%2F%20画像付き解説-804376?style=for-the-badge)](https://note.com/happy_duck780/n/n75301de9493a)

**To save a `.clip` file, run the Windows app locally.** The web demo supports tracing and browser export formats such as PNG, PSD and SVG. / **クリスタ形式（`.clip`）の保存には、Windowsローカル版の起動が必要です。** WebデモではトレスとPNG・PSD・SVGなどの保存を試せます。

[v0.1.4 walkthrough (YouTube) / v0.1.4の操作動画（YouTube）](https://youtu.be/Zf8ESjz5FSs) · [Releases / リリース](https://github.com/FURUYAN1234/ai-tracer-nazori-kun/releases) · [AI Manga Creative Suite](https://note.com/happy_duck780/n/nbdf826604ce7)

Watch a pen retrace the lines in an illustration. On a color original, a brush then applies colors sampled from the same image. When the drawing ends, the workspace puts the original beside the reconstructed result. / イラストを読み込み、ペン先が元絵をなぞって線を引き直すところを見られます。カラー原稿ではその後、筆が元絵から拾った色を塗ります。工程が終わると、作業画面に元絵とトレス結果が並びます。

The browser runs the entire drawing pipeline locally with explicit algorithms and equations. Line extraction, pen effects, color reconstruction, and replay use no AI model or inference API. No API key or AI subscription is required. Browser exports stay in the browser, and CLIP export uses a service on the same computer. / 線の抽出、ペンタッチ、元色の復元、描画の再生まで、すべてブラウザー内でアルゴリズムと数式を使って処理します。描画ルーチンにAIモデルや推論APIは使いません。原稿の外部送信、AIサービスへの登録、APIキーは不要です。

## Download and run locally / ZIPをダウンロードしてローカルで使う

### Windows launcher / Windowsのバッチ起動

1. [Download the Windows source ZIP / Windows向けソースZIPをダウンロード](https://github.com/FURUYAN1234/ai-tracer-nazori-kun/archive/refs/heads/main.zip) and choose **Extract All**. This ZIP contains the current source. Versioned packages are listed in Releases. / ZIPを保存して右クリックし、**すべて展開**を選びます。このZIPには現在のソースが入っています。バージョンを指定する場合はリリース一覧から取得できます。
2. Connect to the internet and double-click `start_nazori.bat` in the extracted folder. The launcher uses an installed Node.js 22.15 or later that matches your Windows architecture. It also reuses an existing Python environment if it passes the CLIP export check. That includes the runtime set up by Super FURU AI 4-koma System. Missing components are downloaded and verified automatically. It also checks the official GitHub release and verifies any update. / インターネットに接続し、展開先の `start_nazori.bat` をダブルクリックします。Windowsのアーキテクチャーに合うNode.js 22.15以降と、CLIP保存の動作確認を通ったPythonがあれば再利用します。Super FURU AI 4-koma Systemが用意したCLIP保存用の環境も使えます。不足する部品は自動で取得・検証します。公式GitHubの最新版を確認し、更新ファイルも検証します。
3. When setup finishes, the browser opens `http://127.0.0.1:8000/` and a local MCP endpoint becomes available. Keep the launch window open while you work. Press Ctrl+C there to stop. / 準備ができるとブラウザーで `http://127.0.0.1:8000/` が開き、ローカルMCPも起動します。使用中は起動ウィンドウを開いたままにします。終了はそのウィンドウでCtrl+Cです。

The launcher runs on Windows x64 or Windows 11 ARM64. It keeps the runtimes, app versions, and a separate MCP workspace under `%LOCALAPPDATA%\NazoriKun`. Setup requires no administrator access, separate installers, or terminal commands. The app can be operated manually. / Windows x64またはWindows 11 ARM64で動きます。実行環境、アプリのバージョン、MCP専用フォルダーは `%LOCALAPPDATA%\NazoriKun` に置きます。管理者権限、別途のインストール、コマンド入力は不要です。通常の画面操作はエージェントなしで使えます。

Once setup finishes, the launcher can reuse the installed components offline. If an app update fails, it uses a working local version. If the first download is interrupted, reconnect and double-click the batch again. / 初回の準備が完了すると、オフラインでも導入済みの実行環境を使って起動できます。アプリの更新に失敗した場合は、起動できる手元の版を使います。初回のダウンロードが中断されたときは、接続を確認してもう一度バッチをダブルクリックしてください。

### Edit a trace in CLIP STUDIO PAINT / クリスタでトレスを編集する

Launch the Windows app from `start_nazori.bat`, trace an illustration, and select **CLIP STUDIO PAINT (.clip)** under **File format**. Start with Palette A or B to keep its fills visible, or open the line-art result to start on white paper with the fills hidden. / `start_nazori.bat` からWindowsローカル版を起動し、イラストをトレスします。トレス結果の**保存形式**で **CLIP STUDIO PAINT (.clip)** を選びます。配色A・Bを選ぶと塗りが見える状態で保存でき、線画を選ぶと色別の塗りを非表示にした白地で開きます。

In CLIP STUDIO PAINT, select **ペン線（ベクター）** and use the Object tool to move a fitted stroke or the Line Width tool to adjust it. Separate raster layers hold the remaining black areas, the color fills, the hidden original and the paper. If an original-size export exceeds the processing limits, switch to **Preview size**. The local service keeps the artwork on your computer. / クリスタで **ペン線（ベクター）** を選び、オブジェクトツールで線を動かしたり、線幅修正で太さを変えたりできます。残りの線とベタ、色別の塗り、非表示の元絵、用紙は別レイヤーです。元寸が処理の上限を超えるときは **プレビュー寸法** を選びます。原稿は端末内で処理します。

## v1.3.2 · Clearer layer choices, visual guides, and export fixes / 迷わないレイヤー整理・操作写真・保存結果の図

When you open **Image preview**, **PNG** is selected first and displays an entry hint showing how to reveal **Layer organization**: from a traced result (Palette A/B or Line art), select **PSD**, **SVG (variable width)**, or Windows **CLIP** under **File format**; from **Original**, enable **Separate source layers** first and pick PSD, SVG, or CLIP. Once a layered format is chosen, **Layer organization** shows concrete layout names instead of "legacy", a live saved-folder preview, and wider button spacing on desktop and narrow screens.

**画像プレビュー**を開いた直後は **PNG** が選ばれ、レイヤー整理を出すための入口案内が表示されます。トレス結果（配色A・Bや線画）からは**保存形式**で **PSD・SVG（可変幅・筆圧風）・Windows版CLIP** のいずれかを選び、**元絵**から開いた場合は先に**元絵をレイヤー分解**をオンにして形式を選びます。初めて使う方でも迷わないよう「従来方式」の表記を廃止し、保存前の構成プレビュー・操作手順・ボタン間隔を見直しました。

### When to use each option / どういう時にどれを選ぶか

| Option / 選択肢 | When to use / 使う場面 | Saved result / 保存結果 |
| --- | --- | --- |
| **Material folders (default) / 素材別フォルダー（初期設定）** | Illustrations, single images, or whenever panel splitting is unnecessary. After choosing a layered format, keep this default and click **Save**. / 1枚絵やイラスト、コマ分けが不要なとき。レイヤー付き形式を選んだら初期設定のまま「保存」を押すだけで使えます。 | Folders for **Line art**, **Tones**, **Fills & shadows** (or **Color fills** on a normal trace), and **Guides** (empty folders omitted), plus whole **Paper** and hidden **Original** (normal-trace raster PSD saves Paper without embedding Original). / 「線画」「ベタ・トーン」「塗り・影」（通常トレスは「塗り（色別）」）「ガイド」に分かれ、最下部に用紙と元絵（非表示）が残ります（通常トレスのラスターPSDは元絵を含まず用紙まで保存します）。 |
| **Panels + material folders (manga) / コマ別＋素材別フォルダー（漫画）** | Manga pages you want to hide or edit panel by panel. / 漫画ページをコマごとに表示切替・修正したいとき。 | **Shared page** (margins & cross-panel strokes) above **Panel 01**, **Panel 02**…, each organized by material, plus whole **Paper** and hidden **Original** (except normal-trace raster PSD, which omits Original). / 「ページ共通」（枠外・コマをまたぐペン線）の下に「01コマ目」「02コマ目」…が並び、各コマ内も素材別に整理されます（通常トレスのラスターPSDは元絵を含みません）。 |
| **No folders (flat layer list) / フォルダー分けなし（そのまま並べる）** | When you want to skip material/panel organization folders, or when approaching layer-count or file-size limits. / 素材別・コマ別の整理フォルダーを作らずに保存したいとき、またはレイヤー数・容量上限に近いとき。 | Saves without material or panel folders; normal-trace color PSDs retain the **Color fills** folder for compatibility. / 素材別・コマ別の整理フォルダーを作らずに保存します（通常トレスのカラーPSDでは互換のため「塗り（色別）」フォルダーが残ります）。 |

![Material folders UI in Image preview / 素材別フォルダー（初期設定）の操作画面](docs/assets/layer-organize-materials.png)

### How to split panels: start, edit, undo, and save / コマ別の開始から修正・取り消し・保存まで

1. **Choose a layered format / 形式を選ぶ**: Under **File format**, choose **PSD**, **SVG (variable width)**, or Windows **CLIP** (if opened from **Original**, enable **Separate source layers** first; outline SVG is also available when separation is on). Then switch **Layer organization** to **Panels + material folders (manga)**. / まず**保存形式**で **PSD・SVG（可変幅・筆圧風）・Windows版CLIP** のいずれかを選びます（**元絵**から開いた場合は先に**元絵をレイヤー分解**をオンにします。分解オン時は輪郭SVGも使えます）。続いて**レイヤーの整理方法**を**コマ別＋素材別フォルダー（漫画）**に切り替えます。
2. **Start marking panels / コマを囲む**: Drag rectangles over the image in reading order (1–12 panels). / 画像上を読み順にドラッグしてコマを囲みます（1〜12個）。
3. **Edit & undo / 修正・取り消し**: Use **↑** / **↓** on each row to reorder panels, **×** to delete one panel, **Undo last** (`1つ戻す`) to revert the last add/reorder/delete/clear action (preserved even if you close and reopen Image preview), or **Clear all** (`すべて消去`). Press **Esc** while dragging to cancel a box before releasing. / 一覧の **↑**・**↓** で順序を入れ替え、**×** で1コマ削除できます。**1つ戻す**は追加・移動・削除・全消去の直前状態へ戻り、保存画面を閉じて開き直しても履歴を保持します。ドラッグ中は **Esc** で中断できます。
4. **Save & inspect / 保存と確認**: Click **Save**. In CLIP STUDIO PAINT, Photoshop, or Inkscape, toggle a panel folder or a material subfolder inside it to verify placement; keep your original artwork backed up. / **保存**を押して書き出します。クリスタ・Photoshop・Inkscapeでコマや素材フォルダーの表示を切り替えて配置を確認してください。

![Panels + material folders UI in Image preview / コマ別＋素材別フォルダーの操作画面](docs/assets/layer-organize-panels.png)

![Saved layer trees and layer-toggle outputs for Material folders and Panel folders / 素材別・コマ別フォルダーの実保存結果の比較図](docs/assets/layer-organize-output.png)

### v1.3.2 fixes / v1.3.2での修正点

- **Entry hint on PNG screen & accurate previews**: Shows a pathway-accurate hint on the initial PNG screen for both Original and traced results, omits hidden Original from the normal-trace raster PSD preview, and notes that normal-trace color PSDs retain the `塗り（色別）` folder in flat mode. / PNG初期画面に元絵・通常トレスそれぞれの整理入口案内を追加し、通常トレスのラスターPSDプレビューから未収録の「元絵」表示を外し、「フォルダー分けなし」時のPSD「塗り（色別）」フォルダー残存を明記しました。
- **True panel undo, reopen persistence & safe drag**: `Undo last` (`1つ戻す`) now restores the previous panel list after reorder, single delete, or clear-all, retains history across closing/reopening Image preview, cancels drags on `Esc`, and clears an active drag cleanly if source-separation analysis finishes mid-drag. / 「1つ戻す」が削除・順序入替・すべて消去も含めて直前の状態へ戻るよう修正し、保存画面の再オープン時も履歴を保持します。ドラッグ中のEsc中断と、分解解析完了時の枠残存防止も実装しました。
- **Single-worker separation preview**: Rapidly toggling **Separate source layers** during analysis reuses the in-flight worker and never leaves **Save** stuck disabled. / 「元絵をレイヤー分解」を解析中に切り替え直しても二重Workerを起動せず、「保存」ボタンが押せないまま残らないよう修正しました。
- **Line-art CLIP fill folder visibility**: Exporting color artwork from **Line art** as organized `.clip` hides the **塗り（色別）** folder while preserving each individual color layer's visibility, matching raster PSD behavior. / カラー原稿の「線画」を素材別・コマ別CLIPで保存するとき、各色レイヤーの個別表示状態を保ったまま「塗り（色別）」フォルダーを非表示にするよう修正しました。
- **Faint residual ink across all vector PSD layouts**: Windows local vector PSD exports (`vector-ink.js`) now place standalone faint residual ink (`0 < alpha < 64`) on a disjoint raster fallback layer across flat, material-folder, and panel-folder layouts, verified in both Node and headless Edge. / Windowsローカル版のベクターPSDで、不透明度64未満の独立した淡い残余インクをフラット・素材別・コマ別の全構成でラスター補完層として保持し、Nodeと実ブラウザー（ヘッドレスEdge）の両方で一致を確認しました。
- **Context-aware limit messages & English UI / 選択できる代替手段だけの容量案内と英語UI**: Export capacity/timeout messages now suggest **Preview size** only when that option is actually available, and otherwise list valid selectable alternatives (Material folders, No folders, raster PSD, or reducing panel margins) in both Japanese and English. Translated remaining panel/export messages and widened button gaps across the toolbar and panel list. / 容量・時間上限のエラー案内で、画面に無い「プレビュー寸法」を案内せず、現在選択できる有効な代替手段（素材別フォルダー・フォルダー分けなし・ラスターPSD・コマ枠を広げて余白を減らす等）だけを日英で案内するよう改善しました。英語UIの未翻訳解消とボタン間隔の拡大も実施しました。

## v1.3.1 · Layers by material or panel / 素材別・コマ別のレイヤー整理

画像プレビューでレイヤー付きの保存形式を選び、「レイヤーの整理方法」を切り替えます。「コマ別＋素材別フォルダー（漫画）」では画像上を読み順にドラッグしてください。PSD、可変幅SVG、Windows版CLIPに対応し、輪郭SVGは「元絵をレイヤー分解」をオンにしたときに使えます。

In the image preview choose a layered format, select the panel layout and drag over the image in reading order. This works for PSD, variable-width SVG and Windows CLIP. For outline SVG, enable original-image separation first.

Saved layers can be organized into folders **by material** or **by comic panel**. A flat no-folder layout remains available. Organization runs on your device; artwork is not uploaded.

- **By material**: line art, solids and screentones, fills and shadows, and guides. Colors of a normal trace go to a color-fill folder. Folders with nothing in them are omitted.
- **By panel**: mark 1 to 12 rectangles. Each numbered panel folder is further organized by material. Raster and outline lines are cut at panel edges, while a fitted pen stroke that crosses panels stays whole. Such strokes, and content outside every rectangle, go to the page-common folder (「ページ共通」).
- Raster layers are cut at rectangle edges. Where rectangles overlap, the smaller one takes the area. A rectangle left with no area of its own is rejected.
- The original artwork and paper stay whole.
- Panels are not detected automatically. Material classification includes estimates, so check the layers after saving.

保存するレイヤーを「素材別」または「コマ別」のフォルダーに整理できます。フォルダー分けなしのフラット構成も引き続き選べます。整理は端末内で行い、原稿を外部に送信しません。

- **素材別**: 線画、ベタ・トーン、塗り・影、ガイドに分けます。通常のトレス結果の色は「塗り（色別）」に収めます。該当する内容がないフォルダーは作りません。
- **コマ別**: コマの範囲を矩形で1～12個指定します。「01コマ目」「02コマ目」…の各フォルダーを、さらに素材別に整理します。どの矩形にも入らない部分は「ページ共通」に入ります。ラスターや輪郭の線は境界で切り分けます。中心線抽出で作るペン線がコマをまたぐ場合は、切らずに「ページ共通」に入ります。
- ラスターのレイヤーは矩形の境界で切り分けます。矩形が重なる場所は、小さい矩形のコマに入ります。重なりで中身の範囲がなくなる矩形は指定できません。
- 元絵と用紙は分割せず、1枚のレイヤーとして残します。
- コマの自動検出は行いません。素材の分類は推定を含むため、保存後にレイヤーを確認してください。

## v1.3.0 · Shared stroke fitting / SVG・PSDとCLIPの線を揃える

Start the Windows app and choose SVG (variable width), SVG (outlines) or PSD (vector ink) in Image preview. When CLIP export is available, all three use its stroke fitter. Use Palette A, Palette B, Line art or Separate source layers. Separation also finds fine lines in tone layers and removes transferred ink from those layers. No API key or cloud upload is needed.

Edit the center and width in Inkscape or move the edges of outlined SVG paths. In Photoshop use Direct Selection on a vector ink shape grouped by opacity. Unsupported fragments stay editable as residual contours. PSD stores width in the outline and has no CLIP pen-pressure controls. Raster PSD remains available. The static web app corrects contours from local coverage and finds supported width paths in JavaScript without running the Windows CLIP fitter.

Windows版で起動し、画像プレビューから「SVG（可変幅・筆圧風）」「SVG（輪郭）」「PSD（ベクターのペン線）」を選びます。CLIP保存が使える環境では、どれも同じ処理で中心線と太さを推定します。配色A・Bや線画のほか、「元絵をレイヤー分解」でも使えます。原稿の分解ではトーンに残る細い線も調べ、移した線を元の層から引きます。追加のキーやクラウドへの画像送信は不要です。

可変幅SVGはInkscapeで中心線や太さを、輪郭SVGは外形を編集します。Photoshopでは「線（ベクター）」の濃度別のシェイプを選び、ダイレクト選択ツールで輪郭を動かします。線に分けきれない部分は残りの輪郭として編集できます。PSDの太さは輪郭に反映され、CLIPの筆圧操作とは異なります。従来のラスターPSDも選べます。Web版は端末内のJavaScriptで濃淡から輪郭を補正し、可変幅化できる線を抽出します。Windows版のCLIP処理は実行しません。

We separated the bundled kite maker and watchmaker at 1122 × 1402. For each pixel we took the largest absolute RGB channel error against the source and averaged across the page (0–255, lower is closer). From v1.2.0 to v1.3.0 the variable-width SVG errors in Inkscape 1.2.2 changed from 1.90 to 1.46 and 11.11 to 5.87. Vector PSD errors in Photoshop 26.11.1 changed from 1.84 to 1.46 and 11.20 to 5.86. Width paths rose from 421 to 2,265 and 949 to 9,703 respectively. On the latter SVG, pixels above eight levels of error increased from 191,397 to 227,503 while those above 64 fell from 112,838 to 16,771. These measurements cover two images and cannot establish original pen order or accuracy on other pages.

付属の「凧職人」「時計職人」を1122 × 1402画素で分解し、v1.2.0と比較した。元画像と同じ寸法で開いた各画素のRGB絶対差の最大値を、全画素で平均した（0～255、小さいほど一致）。Inkscape 1.2.2の可変幅SVGは順に1.90→1.46、11.11→5.87。Photoshop 26.11.1のベクターPSDは1.84→1.46、11.20→5.86。可変幅パスは421→2,265本、949→9,703本。後者のSVGで差が8を超える画素は191,397から227,503に増え、64を超える画素は112,838から16,771に減った。小さな差まで一様に減るわけではない。2原稿の実測であり、元の筆順や他の原稿での精度は保証しない。

## v1.2.0 · From a hairline to an editable stroke / 髪の細い線を一本ずつ編集する

Open the bundled [clockmaker drawing](examples/detailed-mono.png) in the Windows app, select **Separate source layers**, then save an original-size CLIP. In CLIP STUDIO PAINT, hide the original and select a strand with the Object tool. The vector layer contains **9,703 strokes and 88,591 control points**. Both counts survived two saves and a reopen. / Windows版の画像一覧から[時計職人の原稿](examples/detailed-mono.png)を開き、**元絵をレイヤー分解**をオンにして元寸でCLIP保存します。クリスタで元絵を非表示にし、オブジェクトツールで前髪の線を選べます。この原稿では**9,703本の筆線と88,591個の制御点**を、保存、再読込、再保存の後も保持しました。

![Ink overlap and hairline recall / 線の重なりと極細線保持率](docs/assets/clip-ink-120.png)

At 100% zoom in CLIP STUDIO PAINT EX 4.1.4, we counted pixels at luminance ≤180 on white paper. The 1,122 × 1,402 px original has 172,130 ink pixels. IoU = matched ÷ (matched + missing + extra). Recall uses original ink as its denominator, precision uses output ink. / CLIP STUDIO PAINT EX 4.1.4で1,122 × 1,402画素の原稿を100％表示し、白地で輝度180以下を線と判定しました。元絵の線は172,130画素。IoUは一致画素を「一致＋欠け＋はみ出し」で割った値です。再現率は元絵、適合率は出力の線を分母にします。

| Visible layers / 表示する層 | Matched / 一致 | Missing / 欠け | Extra / はみ出し | IoU |
| --- | ---: | ---: | ---: | ---: |
| Vectors on paper / ペン線と用紙 | 168,080 | 4,050 | 2,659 | **96.162%** |
| Composite, source hidden / 元絵を除く全層 | 170,544 | 1,586 | 4,075 | **96.787%** |

For hairlines we sampled the skeleton within one pixel of the background, with at most four ink pixels in its 3 × 3 neighborhood. Vectors covered 79,139 of 80,386 samples and the composite covered 79,915. The mean absolute error in luminance was 7.747 and 5.226 on a 0–255 scale. / 極細線は、元絵の中心線のうち、背景までの距離が1画素以内で、周囲3 × 3画素に中心を含めて線が4画素以下の場所です。80,386画素のうち単独で79,139画素、合成で79,915画素が残りました。全画素での輝度の平均絶対誤差は、0〜255の尺度で単独7.747、合成5.226です。

![IoU at five luminance cutoffs / 輝度の上限とIoU](docs/assets/clip-threshold-120.png)

The same output scores differently when pale ink is included. At 220, the composite retains more faint detail. This drawing informed tuning. / 同じ描画でも、淡い線をどこまで数えるかでIoUは変わります。上限を220にすると、薄い影や網点を含む合成の特徴がよく表れます。この原稿は補正の調整にも使用しました。

### How the brush is fitted / 筆線の位置と濃さを決める仕組み

The exporter follows the skeleton, checks tangent continuity at junctions and models how brush footprints overlap. On pale, narrow contours it jointly adjusts subpixel positions, width and opacity. Aligned repair samples form a single stroke. Screen dots stay on a separate raster layer. / 中心線をたどり、交差では接線方向の連続性を調べます。クリスタで測ったブラシの濃度応答を使い、細い中間調の線では画素より細かい位置、線幅、不透明度を一緒に調整します。方向のそろう補正点は一本の線にまとめ、網点は別のラスター層に残します。線の縁ではベクターと下層の濃度が重なる分を補正します。

| Test region / 試験図の部位 | Vector IoU / 単独 | Composite IoU / 合成 |
| --- | ---: | ---: |
| Curves / 曲線 | 90.213% | 90.475% |
| Intersections / 交差 | 88.922% | 90.698% |
| Screen-tone region / 網点を含む部分 | 88.030% | 96.704% |
| Spirals and rays / 渦巻きと放射線 | 89.538% | 89.726% |

On the clockmaker drawing the median for stroke reconstruction alone was **7.887 s** across five runs on one Windows PC. Startup, decoding, writing and opening the file are excluded. / 時計職人の原稿で、線の復元処理（`prepare_brush_lines`）は同一のWindows PCで5回測った中央値が**7.887秒**でした。アプリ起動、入力の展開、ファイルの書き込み、クリスタの表示は含みません。

For scripted opening on Windows, [open-clip-windows.ps1](tools/open-clip-windows.ps1) accepts an absolute path to a local .clip file and normalizes separators before starting PAINT in its default installation folder. / Windowsでスクリプトから開くときは、固定ドライブ上のCLIPファイルの絶対パスを指定すると、区切り文字を統一して標準のインストール先のクリスタに渡せます。

```powershell
.\tools\open-clip-windows.ps1 -LiteralPath 'C:\Art\Clockmaker.clip'
```

## Archived measurements · v1.1.0 / 旧版の実測記録（v1.1.0）

### v1.1.0 · Editing fine pen strokes in CLIP STUDIO PAINT / 細い線をクリスタで直す

Start the Windows app with `start_nazori.bat`. Open an original in **Image library**, enable **Separate source layers** and export an original-size **.clip**. Keep the original hidden and use white paper. The Windows exporter looks for pale lines across layers, checks whether fragments follow the same curve and fits the brush width and opacity together. It keeps dots and broad fills on raster layers when they are unsuitable for editing as strokes.

Windowsで `start_nazori.bat` を起動し、「画像一覧」で元絵を開きます。「元絵をレイヤー分解」をオンにして元寸の **.clip** を保存し、元絵は非表示、用紙は白にします。複数の層に分かれた淡い線を探し、断片の向きや曲がり方からつながりを確かめ、線幅と不透明度を一緒に調整します。筆線として編集しにくい網点や広い塗りはラスターに残します。

To inspect editable lines, show only the vector strokes over paper. Then restore the visible raster layers to check tone and doubled edges. The Windows exporter uses fixed brush coefficients calibrated offline. It requires no API key or training on your drawing. The web demo supports PNG, SVG and PSD. CLIP export runs on local Windows.

クリスタでペン線のベクターと用紙だけを表示すると、編集できる範囲が分かります。次に残りの線やトーンを戻し、薄い線の濃さや輪郭の重なりを確かめてください。Windows版は事前に求めたブラシ補正係数を使います。原稿を学習に使うことはなく、APIキーも不要です。Web版ではPNG・SVG・PSDを保存できます。CLIP保存はWindowsローカル版で使えます。

### How much ink survives the edit? / 髪を1本動かしたいとき、どこまで線が残るか

Open the bundled [detailed monochrome drawing](examples/detailed-mono.png) at **1,122 × 1,402 px**. Set the reading threshold to **180** and follow the steps above. In CLIP STUDIO PAINT EX 4.1.4, moving one strand of hair one pixel right moved its 29 control points. The other 85,705 points stayed in place. All 6,203 strokes and 85,734 points survived saving. This checks one edit. It does not measure the time needed to retouch a page.

同梱の[細密モノクロ原稿](examples/detailed-mono.png)を元寸 **1,122 × 1,402画素**、濃さのしきい値 **180** で分解しました。クリスタEX 4.1.4のオブジェクトツールで髪の線を1本だけ右へ1画素動かすと、その線の29点だけが移動し、ほかの85,705点は動きませんでした。保存後も6,203本、85,734点をすべて保持しました。髪1本を独立して動かせた例で、1ページの修正時間は測っていません。

#### Counting gaps and excess ink / 欠けとはみ出しを分けて読む

We compared the original and the saved full-size previews on white. At luminance ≤180, the original contains 172,130 ink pixels. Recall divides matching pixels by the original ink count. Precision divides them by the output ink count. Intersection over union (IoU) divides them by all positions marked in either image. These percentages count pixels, not complete brush strokes.

元絵と保存プレビューを白地で重ね、輝度180以下を線とすると、元絵の線は172,130画素です。両方に線がある画素を、元絵の線で割ると「拾えた割合」、出力の線で割ると「元絵に合う割合」、どちらかに線がある範囲で割ると「重なり率（IoU）」になります。線の本数とは別の指標です。

| Saved preview / 保存後の表示 | Match / 一致画素 | Recall / 拾えた割合 | Precision / 元絵に合う割合 | IoU / 重なり率 |
| --- | ---: | ---: | ---: | ---: |
| Earlier vector fit / 同アプリの調整前 | 158,566 | 92.120% | 96.675% | 89.291% |
| v1.1.0 vectors / ベクター単独 | 162,706 | 94.525% | **98.023%** | **92.756%** |
| v1.1.0 composite / 全層合成 | 167,905 | **97.545%** | 92.822% | 90.704% |

![Missing and excess ink in three saved previews / 調整前・ベクター単独・全層合成の欠けとはみ出し](docs/assets/ink-errors.png)

Restoring raster details recovered 5,199 more original pixels and added 9,702 extra pixels outside the original mask. The mean absolute luminance error across all pixels fell from 7.398 to 4.572 on a scale of 0–255. Pale shading can look closer in tone while crossing the cutoff around the edges.

ラスターを戻すと、元絵の線をさらに5,199画素拾えます。同時に元絵の線の範囲から外れた画素が9,702増えます。全画素で明るさのずれを平均すると、255階調差を最大として7.398から4.572に減りました。薄い影の濃さが元に近づいても、線の縁が判定の境を越えると、はみ出しに数えられます。

![IoU measured at five cutoffs on the same files / 同じ保存画像を輝度5段階で採点した重なり率](docs/assets/ink-threshold.png)

We changed only the scoring cutoff. At 220, pale marks count and the composite reaches 94.42% IoU versus 77.52% for vectors. At 140 both fall below 50%. This drawing helped tune the correction strength. Results depend on the paper, screen tones, brush and drawing style.

変えたのは採点時の輝度だけです。同じファイルで薄い線まで含める220では合成94.42％、ベクター単独77.52％、濃い線に絞る140では両方とも50％を下回ります。下の開発記録にある予測値と、ここで測ったクリスタ保存後の値は別です。この原稿の一部は補正の強さの調整に使いました。紙色、網点、ブラシ、画風で結果は変わります。

### Development measurements / 開発段階ごとの記録

#### The pilot and the clockwork swallow / 飛行士と機械仕掛けのツバメ（開発版）

| Original illustration / 検証用に生成したオリジナル原稿 | Saved in CLIP STUDIO PAINT EX 4.1.4 / クリスタで編集・保存した結果 |
| --- | --- |
| ![Pilot looking up at a clockwork swallow / 機械仕掛けのツバメを見上げる飛行士](docs/assets/pilot-swallow-source.png) | ![Saved composite with one strand of hair moved / 髪の線を1本動かして保存した合成プレビュー](docs/assets/pilot-swallow-clip.png) |

To try this with the development build on Windows, open the left image in **Image library**, turn on **Separate source layers**, set the threshold to **180** and export a full-size **.clip** (1,122 × 1,402). In the Object tool, select the arc of hair below the cloud at the upper left. The right image is the composite preview embedded by CLIP STUDIO PAINT after moving that stroke one pixel to the right. The original layer is hidden. The black fills and remaining raster detail are visible.

Windows開発版で左の画像を「画像一覧」から開き、「元絵をレイヤー分解」をオンにします。「濃さのしきい値」を **180** にして、元寸（1,122 × 1,402 px）の **.clip** で保存します。クリスタのオブジェクトツールで、左上の雲の下を弧状に走る髪の線を選んでみてください。右はこの線を右に1px動かして保存したファイルの合成プレビューです。元絵は非表示で、黒ベタや細部のラスター層は表示しています。

| Same input / 同じ原稿・設定で比較 | v1.0.0 | Earlier build / 前の開発版 | Adaptive fit / 自動調整版 | Recovered fragments / 線片回収版 | Local correction / 局所補正版 | Brush correction / ブラシ補正版 | Faint strokes / 淡線回収版 | Adaptive correction / 適応補正版 | Joint fit / 輪郭・重なり補正 | Learned response / 実測学習版 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Editable strokes / 編集できる線 | 3,485 | 5,997 | 5,991 | 5,496 | 5,525 | 5,520 | 5,529 | 5,638 | 5,745 | 5,745 |
| Control points / 制御点 | 16,534 | 49,396 | 48,430 | 48,672 | 48,692 | 48,700 | 48,777 | 52,276 | 52,925 | 52,914 |
| Pen-layer ink transferred to strokes / ペン層でベクターに移せた画素の割合 | 53.1% | 76.2% | 76.1% | 77.1% | 77.8% | 77.8% | 77.8% | 77.9% | 78.0% | 78.0% |
| Vector mask IoU / ベクターだけの描き戻しとペン層の重なり率 | 52.36% | 75.43% | 75.19% | 73.65% | 74.23% | 74.23% | 74.22% | 74.15% | 74.08% | 74.08% |

These figures describe this illustration only. Both percentages use pen-layer pixels with alpha ≥ 64 out of 255. IoU divides the overlap by the union of the pen mask and the exporter's predicted stroke mask before brush rendering. The earlier build retained all 5,997 strokes after saving. Only the selected stroke’s 81 points moved. With adaptive fitting, all 5,991 strokes survived the same edit. Only the 79 points on the selected strand moved. We also tested fragment recovery. All 5,496 strokes survived, and only the same 79 points moved.

この原稿1枚の実測値です。分解したペン層で不透明度が64以上（0〜255）の画素を対象にしました。重なり率はクリスタのブラシ描画前に、ペン層とベクター線の予測範囲が重なる面積を両者の和集合の面積で割った値です。前の開発版では保存後も5,997本すべてが残り、選んだ1本の制御点81個だけが移動しました。自動調整版では5,991本が残り、同じ髪の線の79点だけが移動しました。線片回収版でも同じ操作を試しました。5,496本すべてが残り、同じ79点だけが動きました。

#### Hairlines and crossings / 細い線と交差の扱い

The Windows development build adjusts stroke width and opacity together. With **Separate source layers** on, it also checks for continuous gray lines split between layers on white paper. A faint line needs contrast on both sides and support along its length. Color, shading and marks that cannot be fitted reliably stay in the raster layers. At a crossing the exporter compares the directions and widths of the four arms and checks the ink between them. It keeps more control points on fine curves and changes of tone, and fewer on straight runs. No extra setting is needed.

Windows開発版では、細線が太く見えすぎないように線幅と不透明度を一緒に調整します。「元絵をレイヤー分解」をオンにすると、白地の薄い線が複数の層に分かれていても、両側との濃淡差と線の続き方から拾い直します。色の付いた部分や広い影、線と判断できない部分はラスターに残ります。交差では4方向の線の向きや太さと、交点を通る線上にインクがあるかを確かめます。制御点は原稿全体の濃淡に応じて、細かく曲がる部分や濃さの変わり目に多く、直線には少なく配置します。追加の設定は不要です。

When layer separation puts a few pixels of a line in Hatching or Detail, the exporter now tries to fit them with the pen line. It treats nearly gray marks (RGB channel range up to 4) as black ink with variable opacity. A slight tint may be lost. Overlaps and the pointed ends of broad, solid shadows stay on their original layers.

レイヤー分解で線の一部が「ハッチング」や「保留・細部」に分かれたときは、短い線片もペン線と合わせて判定します。RGBの最大値と最小値の差が4以内なら、わずかな色味があっても黒の濃淡で表すことがあります。層が重なる部分や、広い塗りから続く影の先端は元の層に残します。

| CLIP STUDIO PAINT EX 4.1.4 · Full-size IoU / 原寸で元絵と重なる割合 | Adaptive fit / 自動調整版 | Recovered fragments / 線片回収版 | Local correction / 局所補正版 | Brush correction / ブラシ補正版 | Faint strokes / 淡線回収版 | Adaptive correction / 適応補正版 | Joint fit / 輪郭・重なり補正 | Learned response / 実測学習版 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Monochrome, vectors only / 白黒線画・ベクターのみ | 93.47% | 95.25% | 95.50% | 95.85% | 95.85% | 95.88% | 96.92% | 96.90% |
| Detailed monochrome, vectors only / 細密原稿・ベクターのみ | 70.22% | 81.99% | 83.81% | 84.53% | 85.12% | 86.50% | 88.81% | 89.29% |
| Pilot, vectors only / 飛行士・ベクターのみ | 44.02% | 46.24% | 46.64% | 46.76% | 46.77% | 46.86% | 47.26% | 46.73% |
| Pilot after edit, composite / 飛行士・編集後の合成 | 95.74% | 95.46% | 95.37% | 95.54% | 95.53% | 95.59% | 96.57% | 96.72% |

This comparison uses the entire source and the saved preview on white, counting pixels at luminance 180 or below. The pen-only metric above counts recovered marks outside the pen layer as excess. With fragment recovery, all three vector previews matched more of the source, while the edited pilot composite lost 0.28 percentage points.

この表では元絵全体とクリスタの保存プレビューを白地で比較し、明度180以下を数えます。上のペン層基準の表では、別の層から拾った線もペン層の範囲外ならはみ出しに数えます。自動調整版から線片回収版への変更で、ベクター単独では3例とも元絵との重なりが増え、飛行士の編集後の合成では0.28ポイント下がりました。

We also tested local correction. All 5,525 strokes survived the edit and only the selected strand’s 79 points moved. The exporter compares a simulated stroke with the ink on both sides, adjusts its position and width, then checks the whole stroke again. It also tests short curves left in the separated layers. Repeated screen marks and uncertain joins stay raster where detected. The detailed drawing had 3,429 fewer missed pixels and 132 more excess pixels. The edited pilot composite lost 0.09 percentage points of IoU.

局所補正版でも保存結果を確認しました。5,525本すべてが残り、選んだ髪の線の79点だけが移動しました。線の両側で描き戻しと原稿を比べ、中心位置と太さを調整したあと、線全体でもう一度確かめます。分解層に残った短い曲線も調べ、規則的な網点と判定した部分や、つながりが不確かな部分はラスターに残します。線片回収版と比べて、細密原稿は取りこぼしが3,429画素減り、はみ出しが132画素増えました。飛行士の編集後の合成では重なり率が0.09ポイント下がりました。

We also tested brush correction. On white paper, the exporter checks faint connections at full and half resolution and uses stroke direction and curvature to decide which fragments to join. It adjusts centers and widths in fractions of a pixel, accounting for the brush and the raster layers underneath. The first table measures masks before brush correction. The second measures the actual saved rendering. All 5,520 strokes survived, and only the selected strand’s 79 points moved. Compared with local correction, the detailed drawing had 2,075 fewer excess pixels but 448 more missed pixels.

ブラシ補正版でもクリスタの保存結果を確認しました。白い用紙の上で、薄いつなぎ目を原寸と半分の解像度で調べ、線の向きと曲がり方からつなぐ断片を選びます。ブラシで描いたときの濃さと下のラスター層を考慮し、中心と太さを1画素未満の単位で調整します。最初の表はブラシ補正前のマスク、次の表はクリスタで保存した描画結果の比較です。保存後も5,520本すべてが残り、選んだ髪の線の79点だけが移動しました。局所補正版に比べ、細密原稿でははみ出しが2,075画素減り、取りこぼしは448画素増えました。

We also tested faint stroke recovery. The exporter looks for narrow, continuous marks across separated layers and checks the predicted brush footprint before moving pixels. On the detailed drawing there were 1,247 fewer missed pixels and 220 more excess pixels than with brush correction. On the pilot all 5,529 strokes survived the edit. Only the 79 points of the selected strand moved. The edited composite lost 0.007 percentage points of IoU.

淡線回収版でも保存結果を確認しました。複数の層に分かれた細い線をたどり、描き戻しの範囲を確かめてから画素を移します。ブラシ補正版と比べ、細密原稿では取りこぼしが1,247画素減り、はみ出しが220画素増えました。飛行士は保存後も5,529本の線が残り、選んだ髪の線の79点だけが動きました。編集後の合成では重なり率が0.007ポイント下がりました。

We tested the adaptive correction build in CLIP STUDIO PAINT. On white paper, it rechecks short marks across the separated layers and adds control points where the tone changes on a thin stroke. It compares small shifts, width and opacity adjustments against the unmodified profile. The detailed drawing had 2,060 fewer missed pixels and 499 fewer excess pixels than the faint stroke build. The edited pilot kept 5,638 strokes. Only the selected strand’s 86 points moved.

適応補正版もクリスタで編集・保存しました。白い用紙の上で分解層に残った線片を調べ、薄い線の濃度が変わる場所に制御点を追加します。補正前の線と、位置・線幅・不透明度を少しずつ変えた候補を比べます。淡線回収版に比べて、細密原稿では取りこぼしが2,060画素、はみ出しが499画素減りました。飛行士は5,638本の線を保持し、選択した髪の線の86点だけが移動しました。

#### Joint fit / 輪郭と線の重なりを補正

We saved the edited pilot in CLIP STUDIO PAINT. The exporter checks for faint strokes across layers at three contrast levels, then adjusts neighboring strokes together. The edited file kept 5,745 strokes and 52,925 control points. Only the 86 points on one strand moved. The composite had 5,247 fewer excess pixels and 627 more missed pixels than the adaptive correction build. The pen mask alone lost 0.07 percentage points of overlap before brush rendering.

輪郭・重なり補正版の飛行士もクリスタで編集・保存しました。分解した層に残る細線を3段階の濃さで調べ、隣り合う線の重なりを見ながら位置・幅・濃度を調整します。保存後も5,745本と52,925点が残り、選んだ髪の1本の86点だけが動きました。適応補正版と比べ、合成後のはみ出しは5,247画素減り、取りこぼしは627画素増えました。ブラシ描画前のペン層単独の重なり率は0.07ポイント下がりました。

#### Brush response measured in CLIP STUDIO PAINT / クリスタの実描画から学習した補正

The right image shows the original pilot drawing after editing and saving the new export in CLIP STUDIO PAINT EX 4.1.4. The file retained 5,745 strokes and 52,914 control points. Moving a single strand one pixel to the right changed only its 86 points. Use the existing layer separation and CLIP export on white paper with the source hidden. The exporter checks local contrast, joins supported fragments and compares the predicted ink at several scales. Its 23 fixed coefficients come from an earlier export of this pilot. No training or network connection is needed for this correction.

右はオリジナルの飛行士を実測学習版で出力し、クリスタEX 4.1.4で編集・保存した画像です。5,745本・52,914点を保ち、髪の線1本を右に1画素動かすと、その線の86点だけが移動しました。従来どおりレイヤー分解を使い、白い用紙で元絵を非表示にしてCLIP保存します。周囲との濃度差で薄い線を拾い、線の続きが判別できる断片をつなぎ、複数の倍率で描画のずれを比べます。補正には旧版の飛行士で学習した23個の固定係数を使います。利用時の追加学習や外部通信は不要です。

The monochrome and detailed drawings were excluded from fitting. At luminance ≤180, the detailed drawing had 13,564 missed and 5,453 excess pixels, compared with 14,382 and 5,495 in the joint fit. The pilot is a training example. Its composite includes raster shading.

白黒と細密の原稿は学習に使っていません。輝度180以下を線とすると、細密の取りこぼしは前版の14,382画素から13,564画素、はみ出しは5,495画素から5,453画素になりました。飛行士は学習に使った作例です。合成結果にはラスターの陰影が含まれます。

#### v1.1.0 fine lines on white paper / v1.1.0 白地の細密線画

The v1.1.0 Windows exporter automatically adjusts the centers, widths and opacity of fine midtone strokes while keeping their endpoints fixed. Enable layer separation, hide the source, keep white paper visible and save as CLIP. The exporter uses the previous fit for heavy shading or when the fine pass exceeds its processing budget. There is no training on user artwork.

Windows版v1.1.0で「元絵をレイヤー分解」をオンにし、元絵を非表示、用紙を白にしてCLIP保存します。薄い細線が多い原稿では、線の両端を固定し、線の中心・幅・不透明度を自動調整します。網点と広い塗りを保護し、重なりが多い原稿や処理量の上限を超えた場合は従来の補正に戻ります。追加設定や利用者の原稿による学習は不要です。

| Detailed drawing / 細密原稿 | IoU | Missed pixels / 欠け | Extra pixels / はみ出し | Tone MAE / 濃度の平均絶対誤差 |
| --- | ---: | ---: | ---: | ---: |
| Previous vectors / 前版のベクター単独 | 89.291% | 13,564 | 5,453 | 8.678 |
| Fine-line vectors / 改良版のベクター単独 | **92.756%** | **9,424** | **3,282** | **7.398** |
| Fine-line composite / 改良版の合成 | 90.704% | 4,225 | 12,984 | 4.572 |

We measured the full-size preview saved by CLIP STUDIO PAINT EX 4.1.4 over white. IoU counts pixels at luminance 180 or below. The composite retained more faint lines and added more excess pixels. The new 87-coefficient model uses pilot, monochrome and pencil samples. We used crops of this detailed drawing to tune the correction strength and excluded it from coefficient fitting. The table covers one drawing.

クリスタEX 4.1.4の保存結果を白地・原寸で比較しました。輝度180以下を線としたときの重なり率がIoUです。合成では薄い線が残る一方、はみ出しも増えました。飛行士・白黒・鉛筆の3原稿から学習した87個の係数を細密線画の補正に使います。細密原稿自体は係数の学習から外し、一部を補正の強さの調整に使いました。この結果は1原稿での測定です。

### macOS or Linux / macOS・Linuxの手動起動

With Node.js 22.15 or later and Python 3, run these commands from the extracted folder, then open `http://127.0.0.1:8000/`. / Node.js 22.15以降とPython 3を用意します。展開したフォルダーで以下を順に実行し、 `http://127.0.0.1:8000/` を開きます。

```shell
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

![Color workspace with the original on the left and the traced result on the right / カラー作業画面、左に元絵、右にトレス結果](docs/assets/workspace-color.jpg)

## Try the built-in examples / 付属作例で試す

1. Open the web app and click **トレスする** (Trace) on the color kite-maker example. The cursor switches from a pen to a brush. A color result appears on the right when tracing ends. / Webアプリを開き、カラー作例「凧職人」で **トレスする** を押します。ペン先が筆先に切り替わり、最後は右に色付きの結果が並びます。
2. From **画像一覧** (Image list), find the monochrome clock-maker, then choose **作業画面で開く**. Trace it to see how a monochrome original becomes line art. The list also includes two courier samples. / **画像一覧**で白黒の「時計職人」を探し、**作業画面で開く**を押します。白黒原稿は線画まで仕上がります。配達員の白黒・カラー作例も使えます。
3. Choose **画像を取り込む** to work with your own PNG, JPEG or WebP files. You can select multiple files, then switch between them from the image list. / 自分の原稿を使う場合は、上部の **画像を取り込む** からPNG・JPEG・WebPを選びます。複数選択でき、読み込み後は画像一覧から作業する原稿を開けます。

![Original and reconstructed monochrome line art side by side / 白黒原稿の元絵と線画の比較](docs/assets/workspace-mono.jpg)

## Change the pen and review the process / ペンタッチを調整し、工程を見る

Choose G-pen, round pen, brush pen, or the extracted outline under **ペンタッチ**. **Gペンの強さ** changes the contrast between thinner and heavier parts of a G-pen stroke. For pale monochrome lines, adjust **線の読み取り → 濃さのしきい値** and run the trace again. / **ペンタッチ** でGペン、丸ペン、筆ペン、輪郭そのままを選べます。**Gペンの強さ** で入り抜きや太さの差を調整します。白黒の淡い線を拾いたい場合は **線の読み取り → 濃さのしきい値** を調整してトレスし直します。

**描画速度** sets the speed of the initial trace. **工程を再生** plays the sequence from the beginning. Pause or seek with the timeline, and change **再生速度** independently. **動画を保存** exports the replay as WebM when the browser provides a supported encoder. / **描画速度** はトレス時の速さです。**工程を再生** で最初から見直せます。一時停止やシークバーで途中へ移動し、**再生速度** を別に調整できます。対応ブラウザーでは **動画を保存** からWebMに保存できます。

The replay monitor follows the pen or brush tip in a magnified view. During tracing it shows the current coordinates, outline and recorded-point counts, and estimated ink width. During coloring, it shows the current color, target pixel count, and progress. Use **計器を隠す** to collapse it. / 再生中はモニターがペン先や筆先を拡大表示します。トレス中は座標・輪郭数・記録点数・推定線幅、彩色中は塗っている色・対象画素数・進捗が見られます。**計器を隠す** で折り畳めます。

![The coloring replay and its brush-tip monitor / 彩色工程と筆先を拡大した彩色モニター](docs/assets/drawing-replay.jpg)

For a color result, select a palette swatch, choose a replacement color, and click **適用**. Regions sharing that color layer change together. **配色 AとBを比べる** previews two alternatives. **元に戻す** and **やり直す** can restore changes. / カラー結果の色チップを開き、色を選んで **適用** を押すと、その色レイヤーに入っている箇所が変わります。**配色 AとBを比べる** で二つの配色を見比べることができます。色の変更は **元に戻す**・**やり直す** に対応します。

## v1.0.0 · Separate source layers / 元絵をレイヤー分解

Open the original in **Image library**, then enable **Separate source layers**. You can start before tracing. This mode uses the source and reading threshold. Turn it off to export your pen and palette edits. / 「画像一覧」で原稿の元絵を開き、「元絵をレイヤー分解」にチェックを入れます。トレス前の画像からも使えます。選択中のペンタッチや配色 A・B は使いません。通常のトレス結果や着色を保存するときはチェックを外します。線の読み取りのしきい値は分解にも反映します。

1. Inspect **Preview layer**. Ink, solid black, repeated dots, hatching, grayscale washes and uncertain details appear when detected. The process keeps small isolated marks. / 「表示する層」で主線、黒ベタ、網点トーン、ハッチング、濃淡トーン、保留・細部を単独で確認します。検出した層だけが候補に出ます。孤立した点を一律に消さず、保留・細部などに残します。
2. For color art, inspect base colors, two shadow levels, highlights and colored lines. Nearby hues, area and luminance supply estimates. Backlighting, gradients and dark materials can confuse the grouping. Blue shadow guides and the original start hidden. / カラーでは基本色、1影、2影、ハイライト、色トレス線を確認します。近所の同系色の広さと明るさから推定するため、逆光、厚塗り、暗い服では分類が入れ替わることがあります。影の境界線は青い補助線で、元絵とともに非表示で保存します。
3. Check the composite. The reported difference counts white-backed pixels with an absolute error over eight levels in any RGB channel after raster recomposition. It measures neither semantic accuracy nor the final rendering in another editor. / 合成結果に戻し、推定線幅と補正画素数を確認します。再合成後の差は白地の原稿と分解レイヤーの合成を比べ、RGBのいずれかが8階調を超えて異なる画素数です。層の意味の正しさや編集ソフトでの描画誤差は測りません。
4. Save all layers, even when previewing one. SVG offers outlines or variable-width paths with embedded PNGs for multicolor and textured planes. PSD offers raster ink or a vector mask. Windows CLIP offers editable strokes and residual raster ink. Original size recalculates the masks at source resolution. / 保存形式を選びます。単独表示中でも全層を保存します。SVGは主線が輪郭または可変幅パス、PSDはラスターまたはベクターマスク、Windows版のCLIPは編集できるペン線と残りのラスターです。SVGの複数色やテクスチャは層別の埋め込みPNGです。元寸保存は元画像から再計算するので、表示中の解析値と異なる場合があります。

Tracing and separation run locally. Windows CLIP export uses fixed coefficients calibrated from saved brush strokes. No training on your artwork or external API is required. / トレスと分解は端末内で行います。WindowsのCLIP保存では、クリスタの実描画から事前に求めた係数で線幅と濃度を補正します。利用者の原稿の学習や外部APIは不要です。

## Pick an image, then a format / 画像を選び、保存形式を指定する

Open a thumbnail from **画像一覧**, or use **保存…** above an image in the workspace. Confirm the selected image in **画像プレビュー**, choose **保存形式**, and press **保存**. To export only the line art of a color original, open **元絵と線画** and select the line art. To open a PSD with the colors already visible, select the color result or the desired palette. / **画像一覧** のサムネイルか、作業画面で絵の上にある **保存…** を押します。**画像プレビュー** で対象を確かめ、**保存形式** を選んで **保存**。カラー原稿の線画だけを保存するなら **元絵と線画** から線画を、色を表示した状態でPSDを開くには、色付きのトレス結果や配色を選びます。

![Image list with original and result thumbnails / 画像一覧で原稿と作業後の絵を選ぶ](docs/assets/image-list.jpg)

| Format / 形式 | Use / 使い分け |
| --- | --- |
| PNG | Share the selected image, or save the original as PNG. / 選んだ絵を表示・共有したいとき。元絵の保存にも使います。 |
| PSD (vector ink) / PSD（ベクターのペン線） | Move the pen contour as a Photoshop shape, work on each raster fill, and compare it with the hidden original. / Photoshopでペン線の輪郭を動かし、色ごとのラスター塗りを編集できます。非表示の元絵と見比べられます。 |
| PSD (raster ink) / PSD（ラスターのペン線） | Edit ink, individual color layers, and paper in Photoshop or a compatible editor. Layer visibility is preserved. / Photoshopなどでペン線・色別レイヤー・用紙を編集したいとき。色レイヤーの表示状態も保持します。 |
| SVG | Scale the result or edit the shapes in a vector editor. Color areas and ink outlines are saved as vector paths. / 絵を拡大したいときや、ベクター編集ソフトで色面・線の輪郭を調整したいとき。 |
| SVG (variable width) / SVG（可変幅・筆圧風） | Save editable vector lines above vector fills and an initially hidden copy of the original raster. The line-art view exports lines and the original only. / 配色A/Bから保存すると上から「線・塗り・元絵」、線画から保存すると「線・元絵」になります。 |
| Coordinate JSON / 座標JSON | Send outlines, replay order and color assignments to another program. The schema is nazori-coordinates/1; pixel coordinates start in the top left. / 自作の再生ツールや変換スクリプトに輪郭・再生順・色の割り当てを渡したいとき。左上が原点で、単位はピクセルです。 |

![PSD export selected in the image preview / 画像プレビューでPSDを選んだ保存画面](docs/assets/export-psd.jpg)

**プロジェクトを保存** stores original images, palettes, region boundaries, pen and speed settings, and the selected image in a project JSON file. Open it with **プロジェクトを開く** to resume. **原稿の操作 → 同じ設定で原稿を差し替え** lets you use your current pen settings with a new image. / **プロジェクトを保存** は原稿・配色・塗り分け境界・ペン・速度・選択中の画像をプロジェクトJSONに記録します。**プロジェクトを開く** で続きから作業できます。**原稿の操作 → 同じ設定で原稿を差し替え** は、今のペン設定で別の原稿をトレスするときに使います。

Choose **English** or **日本語** in the header. The current artwork, palette, and replay position carry over when you switch, and the browser remembers your choice. / 画面上部の **日本語 / English** で表示を切り替えます。作業中の原稿、配色、再生位置は引き継がれ、選んだ言語はブラウザーに保存されます。

Open **User manual PDF / 操作マニュアル PDF** in the header. One file includes the Japanese and English instructions, with links to jump between languages. It covers installation, tracing, export formats, project recovery, and local MCP setup. / 画面上部の **操作マニュアル PDF** から、日英両方の操作手順を収めたPDFを開けます。文書内のリンクで言語を移動でき、起動、トレス、保存形式、作業の再開、ローカルMCPの接続を確認できます。

### Choose PNG, outlines or variable-width SVG / PNGと2種類のSVGの選び方

| 保存形式 / Format | 使いどころ / When to choose it |
|---|---|
| PNG | 見たままの絵を投稿したり他の原稿に貼ったりするとき。 / Share or place the rendered pixels. |
| SVG（輪郭） / SVG (outlines) | 太細を含む線の形を保って拡大し、輪郭の点を直すとき。 / Scale the silhouette or edit its outline nodes, including any tapers. |
| SVG（可変幅・筆圧風） / SVG (variable width) | Inkscapeで線を一本動かし、曲げたり部分的に太くしたりするとき。 / Move or bend a fitted stroke in Inkscape and adjust its width at individual points. |

この3形式はすべて端末内で保存できます。 / All three formats are saved locally without an image API.

**筆圧のような強弱を編集できるベクター線**。Gペンで描いたような入り抜きはPNGに見えている線幅から推定します。Inkscapeでは、中心線が取れた一本を移動し、途中の点を動かして曲げ、幅ハンドルでその位置だけ太くできます。ペンタブで描いたときの筆圧値は復元できません。

**Editable variable-width vector lines.** Visible tapers supply the width estimates. In Inkscape you can move a fitted stroke, bend its centerline and adjust the width at one point. The file contains the estimated widths. Original tablet pressure readings are unavailable.

トレス結果の「配色 Aを保存」、または「元絵と線画」の「線画を保存」を開き、保存形式を選びます。「SVG（輪郭）」は元絵を埋め込まず、仕上がりの色面と線の輪郭を保存します。「SVG（可変幅・筆圧風）」を選ぶと、保存ボタンの下に、選んだ画像のレイヤー名と順番が表示されます。線と塗りを同時に表示すれば完成図になり、どちらかを隠せば片方だけ編集できます。元絵は初期状態では非表示です。元絵を見るときは上のベクターレイヤーを隠してください。

In the image preview, choose **SVG (outlines)** for the existing paths or **SVG (variable width)** to keep vector lines, vector fills (palette A or B), and the original raster in one file. The save panel lists the layers from top to bottom. Toggle the vector layers to work on an individual part. Hide them and show the raster to inspect the input pixels. The embedded original increases file size.

Inkscapeでは、細長く枝分かれのない線はパスエフェクトの幅ハンドルで途中の太さを変えられます。2本に分けられなかった交差線やベタ面は輪郭のノードを編集します。線幅は画像からの推定値です。フキダシ、文字、看板も元絵の一部として残ります。変換は端末内で完結します。

Inkscape can change the local width of fitted strokes using its PowerStroke handles. Unresolved intersections and filled shapes retain editable outlines. The width estimate comes from the image. Balloons, text and signs remain part of the drawing. For local MCP, set `includeLayeredSvg: true` to receive `trace-layers.svg` alongside the standard exports.

ローカルMCPでも `includeLayeredSvg: true` を指定すると、従来の出力と合わせて `trace-layers.svg` を受け取れます。

### SVGを拡大して線を見る / Zoom into exported vectors

「詳細カラー・凧職人」の髪、旗のロープ、ゴーグルを800％で比較しました。新しい輪郭SVGと可変幅SVGは、斜線やカーブを曲線で結びます。色面の境目では下の色を少し重ねて、細い白いすき間を抑えます。反射や原稿の網点には細かな色が残ります。

The comparison uses the same coordinates in two saved SVGs. Both export modes fit curves to ink contours and color boundaries. In the variable-width file, isolated strokes also carry editable width controls for Inkscape. Re-export the original artwork to use the updated geometry.

[![従来版と修正版のSVGを同じ箇所で800％表示 / Previous and current SVG at 800%](docs/assets/svg-contours-800.png)](docs/assets/svg-contours-800.png)

### Optional agent skill / AIエージェント用スキル

Download the skill ZIP above and extract the `nazori-kun` folder into your agent's skills directory. It contains one `SKILL.md` with guidance for choosing exports, inspecting results and using local MCP. The app works independently of the skill. / 上のスキルZIPを展開し、`nazori-kun` フォルダーを使っているAIエージェントのスキル置き場にコピーします。同梱の `SKILL.md` に、保存形式の選び方、結果の確認、ローカルMCPの使い方を記載しています。アプリを手動で使う場合は導入不要です。

### Paint on separate layers in a PSD / PSDで色を編集する

Open the chosen result with **Save… / 保存…** and select **PSD (raster ink) / PSD（ラスターのペン線）**. A line-art export opens with ink on white paper. For color artwork, reveal the **Color fills / 塗り（色別）** folder to see the recovered colors. A Palette A or B export opens with that palette and the current visibility of each fill. / 保存したい画像の **保存…** を押し、**PSD（ラスターのペン線）** を選びます。線画のPSDは白地に線を表示して開きます。カラー原稿で復元した色を参照するには **塗り（色別）** フォルダーを表示します。配色A・Bの画像を保存したPSDでは、選んだ配色と色別レイヤーの表示状態を引き継ぎます。

In CLIP STUDIO PAINT or Photoshop, open the PSD with **File → Open**. To repaint a jacket or add a shadow, add a layer directly below **ペン** and above the color folder. Hide the color folder if you want to start from white paper. / クリスタまたはPhotoshopで **ファイル → 開く** からPSDを開きます。服を塗り替えたり影を足したりする場合は、**ペン** の下、色フォルダーの上にレイヤーを追加します。白地から塗る場合は色フォルダーを非表示にします。

For monochrome artwork, save the line art the same way. If original-size processing fails, choose **Preview size / プレビュー寸法** in the same panel and save again. / 白黒原稿でも同じ手順で線画を保存できます。元寸保存に失敗した場合は、同じ画面の **保存サイズ** で **プレビュー寸法** を選んで保存し直せます。

### PSD with editable pen contours / ベクターのペン線を収めたPSD

Trace an image and choose a result in **画像プレビュー** (Image preview). In **保存形式** (Format), select **PSD (vector ink) / PSD（ベクターのペン線）**, select Palette A or B for a color result, and save. Open the PSD in Photoshop, select the pen shape, then use the Direct Selection Tool to move its contour nodes. / 原稿をトレスして **画像プレビュー** を開き、**保存形式** で **PSD（色別の塗り＋ベクターのペン線）** を選びます。カラーの場合は使いたい配色AまたはBの結果を保存します。PhotoshopでPSDを開き、ペン線のシェイプを選ぶと、ダイレクト選択ツールで輪郭の点を動かせます。

The visible **Lines (vector) / 線（ベクター）** shape sits above the **Color fills / 塗り（色別）** folder. Expand it to edit independently named raster fills. Toggle the folder to hide all fills. The PSD retains the selected palette and each fill’s visibility. It also embeds the matching **Original / 元絵** raster with visibility off, and the paper remains at the bottom. A monochrome trace has no color-fill layers. / 表示状態の **線（ベクター）** の下に **塗り（色別）** フォルダーがあり、開くと色ごとのラスターレイヤーを編集できます。フォルダーの表示を切ると、塗り全体を隠せます。選んだ配色と色ごとの表示状態を引き継ぎ、同じ原稿の **元絵** は非表示で収録します。最下段は用紙です。白黒原稿には色別の塗りを作りません。

Choose PSD (raster ink) when you want to paint on raster layers. Use the separate variable-width SVG to change widths along the centreline of recovered strokes in Inkscape. / ラスターの筆で塗り直すときは「PSD（ラスターのペン線）」を選びます。復元した線の中心に沿って太さを変えるときは、可変幅SVGをInkscapeで開きます。

The built-in kite maker is shown in its save panel and after opening the exported PSD in Photoshop. The second image contains the original PSD render and explains the layer list. / 付属の「凧職人」を画像プレビューから保存し、Photoshopで開きました。2枚目は保存したPSDの初期表示と、レイヤーの内訳です。

[![Kite maker in the PSD save panel / 凧職人をベクターのペン線付きPSDとして保存](docs/assets/vector-psd-save-v031.png)](docs/assets/vector-psd-save-v031.png)
[![Kite-maker PSD layers and initial view / 凧職人のPSDを開いた初期表示とレイヤー](docs/assets/vector-psd-layers.png)](docs/assets/vector-psd-layers.png)

[View a demonstration that moves the ink while keeping the fills in place / 塗りを残して線だけを動かした実演画像](docs/assets/vector-psd-ink-moved.png)

### Original-size export / 元寸保存

Each import retains its aspect ratio. The workspace and WebM replay use a preview of up to 1,600 pixels on the long edge. For larger inputs up to 16 million pixels, the image preview offers **元寸** (original size, selected by default) and **プレビュー寸法** (preview size). Original-size PNG, PSD, SVG and coordinate JSON are traced from the original pixels on save, with the selected pen and color edits. Project JSON retains the compressed original when original-size export is available. / 原稿ごとに縦横比を保ち、作業画面とWebMは長辺1,600pxまでで再生します。より大きく1,600万画素以下の原稿では、画像プレビューの **保存サイズ** で **元寸**（初期選択）または **プレビュー寸法** を選べます。元寸では保存時に元の画素をトレスし、ペン・配色の設定を反映してPNG・PSD・SVG・座標JSONを保存します。元寸保存可能な原稿の圧縮原本はプロジェクトJSONにも入ります。

Inputs above 16 million pixels are saved at preview size. Import is limited to 32 million pixels, 8,192 pixels per edge and 24 MiB per file. Complex contours or layer data can also exceed the original-size budget. The save screen gives the reason and keeps preview-size export available. / 1,600万画素を超える原稿はプレビュー寸法で保存します。取り込みは3,200万画素、各辺8,192px、1枚24 MiBまでです。輪郭やレイヤーの量が上限を超えたときも、理由を画面に表示し、プレビュー寸法で保存できます。

## Design and provenance / 設計と来歴

The application extracts closed outlines around ink, preserves enclosed holes, reconstructs ink from crossings of those outlines, and applies pen weight to the reconstructed ink. The perimeter traversal determines when ink appears. A separate connected-region pass assigns colors, and a clipped back-and-forth brush pass makes the paint visible during replay. / インクの外周と中の穴を閉経路として抽出し、経路との交点から線を再構成してペンタッチを加えます。輪郭を通過した時刻に合わせて線が現れます。彩色は別に領域を抽出し、領域内を往復する筆の動きに合わせて色を出します。

The public X demo and the independent line-trace-strokes repository were concept references. The X demo's internal implementation is unknown. This implementation, UI, replays, and example assets were made for this project. The sample illustrations were created with the built-in ImageGen tool. / Xの公開デモと、別の公開リポジトリであるline-trace-strokesを着想の参考にしました。Xのデモの内部方式は未確認です。実装・画面・再生・作例素材は本プロジェクト用に制作しました。作例の生成には内蔵のImageGenを使用しました。

[X demo / Xの公開デモ](https://x.com/masamune_sakaki/status/2125131744991199307) · [line-trace-strokes](https://github.com/nekomimianko/line-trace-strokes) · [Adobe PSD specification / Adobe PSD仕様](https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/)

[Technical report (EN)](docs/technical-paper-en.md) / [技術報告（日本語）](docs/technical-paper-ja.md)

The system is intended for illustrations with identifiable ink and flat colors. It builds the replay order from the visible contours. Closely related hues can share a representative swatch. / 線とベタ色のあるイラスト向けです。再生順は画像から読み取った輪郭をもとに組み立てます。似た色は一つの代表色にまとめる場合があります。

## Mathematics of the drawing pipeline / 描画ルーチンの数理

The equations below describe the drawing engine. AI-assisted development and the ImageGen sample artwork are part of the project's provenance. The engine uses fixed numerical rules on the supplied raster and settings. / 以下は描画エンジンの実装に沿った数式です。開発ではAIのコーディング支援を、付属作例の制作ではImageGenを使いました。実行時のエンジンは、入力画像と設定に対してコードで定めた計算を行います。

### 1. Pixel scores and thresholding / 画素のスコアと二値化

For 8-bit channels $R,G,B,A$, set $a=A/255$. Compute a weighted RGB brightness $Y$ and channel spread $C$. The alpha terms treat transparency as white. / 8ビットのRGBA値に対し、白地に重ねたときの明るさ $Y$ と色の強さの指標 $C$ を計算します。完全透明なら $Y=255$、 $C=0$ です。

```math
\begin{aligned}
Y&=\mathrm{round}\big(255+a(0.2126R+0.7152G+0.0722B-255)\big)\\
C&=\mathrm{round}\big(a(\max(R,G,B)-\min(R,G,B))\big)
\end{aligned}
```

If the count of pixels with $C\ge18$ exceeds $\max(3,0.004WH)$ for width $W$ and height $H$, the color branch runs. Monochrome uses the score $D=Y$. For color, the code samples four opposing pairs around a pixel, along the horizontal, vertical, and two diagonals. Let $S$ be the maximum of the four pairwise minima. The difference $S-Y$ grows when at least one axis has brighter pixels on both sides of a dark line. / $C\ge18$ の画素数が $\max(3,0.004WH)$ を超えるとカラー処理に進みます。白黒の線スコアは $D=Y$ です。カラーでは水平・垂直・斜め2方向から対象画素を挟む点を取り、ペアごとの小さい明るさのうち最大の値を $S$ とします。少なくとも1方向で両側が明るい暗線ほど $S-Y$ が大きくなります。

```math
\begin{aligned}
D_{\mathrm{dark}}&=2.1Y+4.2C+30\\
D_{\mathrm{ridge}}&=222-2.7\max(0,S-Y)\\
&\quad+0.9C+1.8\max(0,Y-112)\\
D&=\left\lfloor\mathrm{clip}_{[0,255]}\big(\min(D_{\mathrm{dark}},D_{\mathrm{ridge}})\big)\right\rfloor
\end{aligned}
```

Here $\mathrm{clip}_{[l,r]}(z)=\min(r,\max(l,z))$. / $\mathrm{clip}$ は値を指定区間に収める処理です。

A pixel enters the ink mask when $D<\tau$, where the default threshold $\tau$ is 180. Either a low dark-pixel score or a low ridge score can bring a color pixel below the threshold. / しきい値 $\tau$ の初期値は180です。各画素を $D<\tau$ で判定し、カラーでは暗く色味が少ない画素や、周囲に対して細く暗く落ち込む画素が線の候補になります。 [engine.js](engine.js#L233-L271)

### 2. Grid boundaries and even–odd filling / 格子の輪郭と偶奇則

Treat every ink pixel as a unit square. Keep the directed edges that touch background or the image border, then link them into closed paths. At a corner shared only diagonally, the traversal prefers a right turn. Outer rings and hole rings run in opposite directions. At row $y$, intersect the paths with the line through pixel centers at height $y+\tfrac12$. If the sorted crossing coordinates are $x_1,\ldots,x_{2m}$, the ink intervals are

```math
[x_1,x_2)\ \cup\ [x_3,x_4)\ \cup\ \cdots\ \cup\ [x_{2m-1},x_{2m}).
```

インク画素を単位正方形とし、背景や画像の外に接する辺を有向辺として残して閉経路を作ります。斜めに点で接する箇所では右折を優先し、外周と穴の周囲では経路の向きが逆になります。各行の画素の中心を通る走査線では、交点を左から数え、奇数番目で塗り始め、偶数番目で止めます。For crossings at 2, 5, 8 and 11, the result fills $[2,5)$ and $[8,11)$, leaving the middle open. / 交点が2、5、8、11なら、塗るのは $[2,5)$ と $[8,11)$ です。中央の穴が残ります。 [engine.js](engine.js#L81-L139)

### 3. Local ink density and G-pen opacity / 局所インク密度とGペンの不透明度

Let $B(x,y)=1-I(x,y)/255$ for the rebuilt ink value $I$. The engine builds a summed-area table $J(u,v)=\sum_{x \lt u,\,y \lt v}B(x,y)$. Four table lookups give the average ink density $s$ in the clipped window $[l,r)\times[t,b)$, with a radius of one to three pixels depending on image size. / 復元したインク値 $I$ を濃さ $B$ に変換し、二次元の累積和を作ります。画像の大きさに応じた半径1〜3画素の近傍について、累積和の四隅だけで平均インク密度 $s$ が求まります。

```math
s=\frac{J(r,b)-J(l,b)-J(r,t)+J(l,t)}{(r-l)(b-t)}.
```

For a pixel with ink opacity $\alpha=B(x,y)$ and strength $g$ equal to the G-pen slider percentage divided by 100, the output opacity is $\alpha'$. / Gペンでは、元の不透明度 $\alpha$ に密度から求めた係数 $q$ を掛けます。インクの周りにも、密度に応じて濃さを足します。強さ $g$ はスライダーの百分率を100で割った値です。

```math
\begin{aligned}
q&=0.27+0.73\mathrm{clip}_{[0,1]}\big((s-0.22)/0.41\big)\\
h&=\alpha q+(1-\alpha)\min(0.68,\,2.15\max(0,s-0.19))\\
\alpha'&=\alpha+g(h-\alpha)
\end{aligned}
```

Sparse ink is softened, while dense neighborhoods retain stronger ink and can darken adjacent pixels. This gives the pen its thin and heavy areas through local density. / 周囲のインクが少ない先端などは薄くなり、密度の高い場所は濃さを保ち、周りにもインクが広がります。 [engine.js](engine.js#L191-L231)

### 4. RGB quantization and connected regions / RGBの量子化と連結領域

The color pass builds a histogram with 5 bits per channel. It considers histogram bins in descending frequency, uses their mean RGBs as candidates, skips candidates within RGB distance 25 of an accepted color, and keeps up to 34 swatches. A pixel's bin is assigned by the squared Euclidean distance from its representative point $b$, computed as $8\lfloor v/8\rfloor+4$ for each channel $v$, to each swatch $c_j$. / 色ごとにRGBの各チャンネルを8刻みで区切り、出現頻度順に各区画の平均色を候補にします。採用済みの色からRGB距離25未満の色は飛ばし、最大34色を採ります。画素はRGB空間で区画の代表点 $b$ から一番近い色 $c_j$ に割り当てます。

```math
d_j^2=(b_R-c_{j,R})^2+(b_G-c_{j,G})^2+(b_B-c_{j,B})^2.
```

Treat non-ink pixels as vertices of a grid graph. An edge joins horizontal or vertical neighbors of the same color class. Breadth-first search labels each connected component. The assignment preserves separate regions when the same color appears in disconnected parts of an illustration. / 線や境界で遮られず、同じ色クラスの画素が上下左右でつながる範囲を、幅優先探索で領域に分けます。同じ色でも離れたパーツには別々の領域番号が付きます。 [Palette / 代表色](engine.js#L273-L322) · [Regions / 領域](engine.js#L19-L56)

### 5. Pen and brush timing / ペンと筆の時間配分

During replay, contours run from longest to shortest. A contour of perimeter $L$ receives a time window proportional to $w(L)=L^{0.82}$, multiplied by $0.17$ when $L\le8$. For contour $i$, a point at distance $d$ along its path seeds an ink reveal time $T_i(d)$. The 4-neighbor queue propagates these times inward, adding $0.002$ per step and capping at 1. / 再生時は周長の長い輪郭から回ります。輪郭 $i$ の開始時刻を先行する輪郭の持ち時間の合計として、輪郭上の距離 $d$ に比例してインクの表示時刻を割り当てます。近接するインク画素へ上下左右に伝え、1歩ごとに $0.002$ を足します。時刻の上限は1です。

```math
T_i(d)=\frac{\sum_{j=1}^{i-1}w(L_j)}{\sum_j w(L_j)}
       +\frac{d}{L_i}\frac{w(L_i)}{\sum_j w(L_j)}.
```

In the color phase, a color layer of area $A_j$ pixels receives a fraction $\sqrt{A_j}/\sum_k\sqrt{A_k}$ of the paint time. Its bounding box is divided into five horizontal bands. In band $b=0,\ldots,4$, let $u$ be the normalized horizontal position across the box. The fraction within the layer's window is $(b+u)/5$ in even bands and $(b+1-u)/5$ in odd bands. Only assigned pixels get a paint time. / 彩色では、色レイヤーごとの画素数 $A_j$ の平方根で持ち時間を配分します。外接矩形を横に5帯に分け、帯番号 $b$ が偶数なら左から右、奇数なら右から左へ進みます。色が割り当てられた画素だけに時刻を付けるので、筆が往復する帯でも領域の外には色が広がりません。

The contour and color schedules reconstruct a plausible drawing process from a still image. A raster by itself provides no record of the artist's original stroke order or pen pressure. / この時間割は完成画像から再生用に組み立てたものです。元の作者の筆順や筆圧の記録は、静止画像に含まれていません。 [Ink timeline / 線の時刻](engine.js#L141-L189) · [Replay setup and color timing / 再生の準備と彩色の時刻](app.js#L879-L955)

### 6. Editable strokes in CLIP export / CLIP保存で編集できる線を作る

The Windows exporter starts with the traced or separated ink’s alpha channel $A(p)$ (0–255). Let $M=\{p:A(p)\ge64\}$ and let $D(p)=\min_{q\notin M}\lVert p-q\rVert_2$ on the pixel grid. Let $P$ contain positive 3 × 3 local maxima of $D$. The initial radius limit is $L=\operatorname{clip}_{[4,18]}(\operatorname{round}(1.25\,\operatorname{median}(P)))$, taking the median as 1 for an empty set. With enclosed holes and median at least 3, cap it at $\max(4,1+\lfloor Q_{0.15}(P)\rfloor)$. The exporter uses the core $D>L+1$ and a distance-based expansion to identify wide ink. It checks small enclosed gaps while estimating the solid silhouette, then intersects that silhouette with the original ink. / Windows版のCLIP保存では、トレス結果または分解した主線の不透明度 $A(p)$（0〜255）から始めます。$A(p)\ge64$ の画素をインク候補 $M$ とし、白側の最も近い画素までの距離を $D(p)$ とします。距離が正で周囲3×3の最大値となる画素を集め、距離の中央値（空なら1）を1.25倍し、丸めて4〜18に収めた値を半径の目安 $L$ とします。穴があり中央値が3以上なら、15パーセンタイルを切り捨てて1を加えた値で上限を絞ります（最低4）。このため白い余白を増やしても基準が変わりません。$D>L+1$ の太い芯を周囲に広げてベタ面を推定します。小さな穴を考慮し、最後に元のインクと重なる部分だけを採用するため、元の白抜きが残ります。

The rest of the ink is thinned to a one-pixel graph. At a junction, $\mathbf t_i,\mathbf t_j$ are unit vectors pointing out along two branches, measured a few pixels from the junction. Their local radius estimates are $r_i,r_j$. / 残ったインクを細線化し、隣接画素をつないだグラフを作ります。交差点から数画素進んだ位置で、二つの枝の外向き単位ベクトル $\mathbf t_i,\mathbf t_j$ と、線の半径の推定値 $r_i,r_j$ を測ります。

~~~math
\Delta_{ij}=\frac{|r_i-r_j|}{\max(r_i,r_j)},\qquad
S_{ij}=\mathbf t_i\cdot\mathbf t_j+0.2\Delta_{ij}.
~~~

For the general junction rule (after the four-way test in §9), candidates must have $\mathbf t_i\cdot\mathbf t_j<-0.45$ and $\Delta_{ij}<0.55$. Smaller $S_{ij}$ favors opposite directions and similar widths. If another candidate shares a branch and its score is within $0.10$, the pair stays separate. / 第9節の4分岐判定で決まらなかった場合などに使う一般判定では、内積が $-0.45$ 未満で、半径の相対差が $0.55$ 未満の組を候補にします。$S_{ij}$ が小さいほど、左右の向きがなめらかにつながり、太さも近い組です。同じ枝を使う別の候補との点差が $0.10$ 未満なら、その組はつなぎません。

**v1.0.0 baseline / v1.0.0の処理**

The exporter simplifies the $(x,y,r)$ samples together, tracking position and radius errors on scales of 0.55 and 0.45 pixels. It previews the resulting spline, interpolates its width, and checks the area $P$ it would paint. After one local radius adjustment for excessive spill, the fit may paint at most $\max(3,0.18|P|)$ pixels where the original alpha is under 32. A candidate must also own at least half of its proposed area in the remaining ink. / 位置と半径を一緒に整理し、位置0.55pxと半径0.45pxを誤差の目安に制御点を残します。その点から曲線と線幅を再構成し、描き戻す領域 $P$ を調べます。はみ出しが多ければ局所的に半径を縮めて一度再検査します。元の不透明度が32未満の場所に重なる画素が $\max(3,0.18|P|)$ を超えたり、候補領域の半分を残りのインクから割り当てられなかったりする線は、ラスターに残します。

**Development build / 開発版の変更**

The exporter follows both edges across the local stroke direction and uses their midpoint to refine the centerline. It fits position and radius at 0.20 and 0.24 px. When a second fit at 0.44 and 0.42 px saves more than 15% of the points, the exporter compares the painted masks and keeps the simpler curve only within a limited score loss. It also checks short marks for independent ink support and adjusts brush radius by line width for CLIP STUDIO PAINT.

線の進行方向と直交する向きに左右の縁を探し、中点を使って中心線の位置を補正します。位置0.20px、半径0.24pxを目安に制御点を残し、位置0.44px、半径0.42pxの候補で点数が15％を超えて減る場合は、両方の曲線を描き戻して比較します。再現度の低下が許容範囲に収まるときだけ点の少ない曲線を採用します。短い線には他の線が使っていないインクが十分にあるかを確認し、クリスタに渡すブラシの半径は線の太さに応じて補正します。

The .clip records the accepted strokes with their widths and per-point opacity. Other ink stays on a separate raster layer, with palette colors, the hidden original and the paper on their own layers. The client sends the export data to the loopback server on the same computer. / 採用した線は中心線・太さ・制御点ごとの濃さをクリスタのベクター線にします。残りの線とベタ、色別の塗り、非表示の元絵、用紙は別レイヤーに入れます。書き出しデータは同じPC内のローカルサーバーに渡します。 [Stroke analysis / 線の解析](scripts/clip_strokes.py) · [CLIP writer / CLIP書き出し](scripts/clip_export.py)


### 7. Which pixels look like strokes? / 黒ベタの隣で、線の太さをどう測るか

At each ink pixel, count the run through it horizontally, vertically and along both diagonals, up to 32 neighbors per side. Convert diagonal runs to pixel distances by multiplying by √2 and rounding. Write s and l for the shortest and longest lengths. Long, thin runs vote for the typical width w. / インクの各画素を通る横・縦・斜め2方向で、両側に最大32画素ずつ、中心を含めて連続長を数えます。斜めは√2倍して丸めます。最短を s、最長を l として、細長い部分から代表線幅 w を推定します。

~~~math
H(k)=\#\{p:s_p=k,\ l_p\geq\max(7,3k)\},\quad w=\underset{1\leq k\leq64}{\arg\max}\ \frac{H(k)}{\sqrt{k}}
~~~

For example, if the only votes are 90 at 2 px and 120 at 4 px, their scores are 63.6 and 60. The 2 px width wins. This reduces the advantage of thick strokes covering more pixels. Ties favor the smaller width. No votes gives 2 px. A broad fill candidate needs s ≥ max(6, ⌈2.3w⌉) and l < 3s. Repetition and color supply additional clues for dots, hatching and colored ink. / 例えば2 pxに90票、4 pxに120票だけが集まったとします。太い線ほど面積が広く、票を集めやすいので、幅の平方根で割ります。得点は63.6対60で、代表線幅は2 px。同点なら細い方、票がなければ2 pxです。面の候補は s ≥ max(6, ⌈2.3w⌉) かつ l < 3s。さらに繰り返し間隔や色の差も使い、網点やハッチング、色トレス線を分けます。

### 8. Is the dark patch a second shadow? / 同じ暗い色でも、なぜ1影と2影に分かれるか

Count related palette colors in a 3 × 3 neighborhood of 48 px tiles. The central tile votes three times. Among eligible colors, the winner b defines a local reference. Use RGB values on a 0–255 scale. / 一つの色が、服では影、髪では基本色になることがあります。そこで48 px四方の区画を縦横3個ずつ見ます。同系色などの条件を満たす代表色の画素数 n を集計し、中央だけ3倍にします。最多得票の色 b が局所的な基準です。RGBは各0〜255で計算します。

~~~math
V(c)=3n_0(c)+\sum_{i=1}^{8}n_i(c),\quad Y(c)=\frac{54R+183G+19B}{256},\quad \Delta=Y(c)-Y(b)
~~~

Above +22 is a highlight, −15 through +22 is base color, and below −15 is shadow. To assign the darker shadow, require an intermediate candidate d satisfying both inequalities. / Δ が22を超えればハイライト、−15以上22以下なら基本色、−15未満なら影です。影のうち、次の両方を満たす中間色 d があるときに2影と推定します。

~~~math
Y(c)+13 \lt Y(d) \lt Y(b)-13,\qquad V(d) \gt 0.08\,V(b)
~~~

For example, let Y(b) = 180, Y(c) = 110 and V(b) = 1,000. An eligible tone at 145 with 90 votes supports a second shadow. With only 80 votes it fails the strict test. Connected areas of the same palette color then vote on a shared label. Inspect dark designs and gradients in isolation. / 例えば基準の明るさが180、調べる色が110、基準が1,000票なら、明るさ145の中間色が90票あれば2影と判定できます。80票ちょうどでは条件を満たしません。続いて同じ代表色が上下左右につながる範囲で分類をそろえます。暗い模様やグラデーションでは単独表示で確かめてください。

### 9. Which two strokes cross? / 交差点の4本の枝を、どの2本につなぐか

For a four-way CLIP junction, use outward unit tangents t and local radii r. Score the three pairings (12,34), (13,24) and (14,23) by the sum of their two costs. / CLIPでは、細線化した交差点から外へ向かう単位接線を t、局所半径を r とします。4本の枝を2組に分ける方法は (12,34)、(13,24)、(14,23) の3通り。それぞれ2組のコストの和を比べます。

~~~math
c_{ij}=1+\mathbf t_i\cdot\mathbf t_j+0.15\,\frac{|r_i-r_j|}{\max(r_i,r_j)}
~~~

With opposite directions and radii 3 and 4, the cost is 0.0375. A right angle with equal radii costs 1. Use the lowest sum only if both costs are below 0.18. Otherwise use the general junction rules in §6. SVG separately tests four endpoints against the actual ink. It rejects a crossing fit if missing and excess coverage together exceed 23% of the ink area. The fallback is an outline. / 真逆を向き、半径が3と4ならコストは0.0375。太さが同じでも直角なら1です。合計が最小の組み合わせで両方が0.18未満のときに採用し、それ以外は第6節の一般判定に進みます。SVGは別の判定で、4端点から引いた線と実際のインクを重ねます。塗り残しとはみ出しの合計がインク面積の23％を超える候補を退け、適合しなければ輪郭を残します。

Synthetic crossings at 10°, 15°, 20°, 25°, 30°, 45°, 60° and 90° each yielded two editable strokes in CLIP and two variable-width paths in SVG. These eight cases test continuity. They do not establish the pen order in a drawing. / 10、15、20、25、30、45、60、90度の人工交差パターンで検証し、8例ともCLIPはペン線2本、可変幅SVGはパス2本に分かれました。ここで確かめたのは線のつながりです。作者の筆順までは分かりません。

### 10. What does a zero difference mean? / 再合成後の差が0でも、影の確認が必要な理由

Back the original I and the corrected raster composite J with white. Count pixels whose worst RGB channel differs by more than eight levels. / 白地で見た元絵を I、補正後に各ラスター層を重ねた画像を J とします。RGBの3成分のうち、最もずれた成分で判定します。

~~~math
N_8=\sum_p \mathbf{1}\!\left[\max_{k\in\{R,G,B\}}|I_k(p)-J_k(p)|>8\right]
~~~

A difference of (8,0,0) contributes zero. (9,9,0) contributes one pixel. The four built-in preview examples returned zero. Moving an opaque patch between two otherwise empty layers can leave the composite unchanged. Inspect the isolated shadows before editing. Repeat at export resolution if the source is larger. / 差が (8,0,0) なら0画素、(9,9,0) なら1画素と数えます。付属作例4点のプレビューではいずれも0画素でした。例えば、下が空の場所で不透明な色を1影から2影へ移しても、重ねた色は変わりません。編集前には各層を単独表示してください。元寸保存では元の画素から再計算するため、結果が変わり得ます。

## MCP

On Windows, connect a Streamable HTTP client to `http://127.0.0.1:8000/mcp` while the launcher is running. Read the `token` from the connection file shown in the launch window. Send it as an `Authorization: Bearer …` header and keep it private. The workspace is shown in the same window. / Windowsではバッチ起動中に、Streamable HTTP対応のMCPクライアントを `http://127.0.0.1:8000/mcp` へ接続できます。起動ウィンドウが示す接続ファイルの `token` を `Authorization: Bearer …` ヘッダーに設定し、共有しないでください。入出力先も同じウィンドウに表示されます。

An MCP client that launches a local stdio command on Windows can use the same batch with `--mcp` as the first argument. Use a dedicated input/output directory. This command checks for an update before it starts the session. / Windowsで標準入出力のMCPを登録する場合も、同じバッチの最初の引数に `--mcp` を指定できます。入出力には専用フォルダーを指定してください。セッションを始める前に更新を確認します。

```bat
start_nazori.bat --mcp --workspace "<absolute-workspace-path>"
```

Direct stdio remains available on any supported OS. / 各対応OSで直接STDIO接続する場合は次のコマンドを使えます。

```text
node mcp.cjs --workspace <absolute-workspace-path>
```

Call `nazori_trace_png` with a relative `input` path to a non-interlaced 8-bit PNG under the workspace. The server writes PNG, PSD, SVG, and coordinate JSON to a newly created subfolder, and returns their relative paths. The MCP handles original-color and monochrome tracing. Replay and color-layer editing are available in the browser UI. / `nazori_trace_png` の `input` に専用フォルダー内の相対パスで非インターレースの8-bit PNGを渡します。新規サブフォルダーにPNG・PSD・SVG・座標JSONを書き、相対パスを返します。MCPはカラー原稿の色復元とモノクロトレスに対応します。工程再生と色レイヤーの編集はブラウザー版で利用できます。

Independent engine tests / エンジンの単体検証

```text
node --test engine.test.cjs
```

MCP reports the method as "vectorMethod". The Windows HTTP server uses its configured CLIP runtime. Direct STDIO uses the installed managed runtime when present. Otherwise it uses the portable JavaScript method. / MCPの結果に処理方法を示す「vectorMethod」が入ります。WindowsのHTTP版では起動時に接続したCLIP環境を、直接起動するSTDIO版では導入済みの専用環境を使います。環境がない場合はJavaScriptで処理します。

Set `includeVectorPsd: true` on `nazori_trace_png` to also save `trace-vector-pen.psd`. The regular raster PSD is written as usual. / `nazori_trace_png` で `includeVectorPsd: true` を指定すると `trace-vector-pen.psd` も保存します。従来のラスターPSDも出力します。

## AI Manga Creative Suite applications / 関連アプリ・プラグイン

| Application / アプリ | Use / 用途 | Links / リンク |
| --- | --- | --- |
| Super FURU AI 4-koma System | Create single-page and multipage manga. / 1ページ・複数ページ漫画を制作します。 | [Web](https://furuyan1234.github.io/nano-banana-pro/) · [GitHub](https://github.com/FURUYAN1234/nano-banana-pro) · [Guide / 解説](https://note.com/happy_duck780/n/ndf063558c1f5) |
| AI Story Maker | Build a plot from a topic. / お題からストーリーやプロットを組み立てます。 | [Web](https://furuyan1234.github.io/story-maker/) · [GitHub](https://github.com/FURUYAN1234/story-maker) · [Guide / 解説](https://note.com/happy_duck780/n/nd3d972922868) |
| AI Character Sheet Maker | Create character reference sheets. / キャラクターの設定画を作ります。 | [Web](https://furuyan1234.github.io/character-sheet-maker/) · [GitHub](https://github.com/FURUYAN1234/character-sheet-maker) · [Guide / 解説](https://note.com/happy_duck780/n/neccbebd7d957) |
| AI Comic Translation Tool / AI漫画翻訳ツール | Translate manga and review the translated text. / 漫画の翻訳文を確認・編集して、翻訳画像を生成します。 | [Web](https://furuyan1234.github.io/comic-translation/) · [GitHub](https://github.com/FURUYAN1234/comic-translation) · [Guide / 解説](https://note.com/happy_duck780/n/ne462dfc55ec8) |
| PanoForge / 360° AI Panorama Generator | Build and explore a 360° panorama from one image. / 一枚の画像から360度パノラマを作成し、構図を探せます。 | [Web](https://furuyan1234.github.io/panoforge/) · [GitHub](https://github.com/FURUYAN1234/panoforge) · [Guide / 解説](https://note.com/happy_duck780/n/nb53b121fef88) |
| AI Voice Comic Maker | Turn comic panels into voiced videos. / 4コマ漫画を声とカメラ演出付きの動画にします。 | [GitHub / 配布](https://github.com/FURUYAN1234/ai-voice-comic-maker) · [Guide / 解説](https://note.com/happy_duck780/n/ndc6533c1512f) |
| Monogatari Buzz Maker / 物語バズメーカー | Use public topics as material for comics, videos, or fiction. / 公開WebやRSSの話題を漫画・動画・小説の企画にまとめます。 | [Web](https://furuyan1234.github.io/viral-radar/) · [GitHub](https://github.com/FURUYAN1234/viral-radar) · [Guide / 解説](https://note.com/happy_duck780/n/ncc593101d77f) |
| Narrated Video Maker / ナレーション動画メーカー | Make videos with Japanese narration and subtitles. / 日本語のナレーション・字幕・映像を合わせて動画を作ります。 | [GitHub / 配布](https://github.com/FURUYAN1234/gemini-narration-studio) · [Guide / 解説](https://note.com/happy_duck780/n/n97d49c1c98b1) |
| FURU Animation Studio / アニメ制作スタジオ | Animate manga with dialogue, music and sound effects / 漫画の人物を動かし、台詞・劇伴・効果音を合わせる | [GitHub](https://github.com/FURUYAN1234/furu-animation-studio) · [Guide / 解説](https://note.com/happy_duck780/n/nf9a11835069c) |
| FURU Voice Lens | Two-model speaker comparison / 2モデルによる声紋照合 | [GitHub](https://github.com/FURUYAN1234/furu-voice-lens) · [Guide / 解説](https://note.com/happy_duck780/n/n500688eb2cb5) |
| AI Image Bridge | Edit CLIP STUDIO PAINT EX layers from text prompts. / CLIP STUDIO PAINT EXのレイヤーを文章の指示で編集します。 | [GitHub / 配布](https://github.com/FURUYAN1234/ai-image-bridge) · [Guide / 解説](https://note.com/happy_duck780/n/n6747a089fce7) |

## ComfyUI workflows / ComfyUIワークフロー

| Workflow / ワークフロー | Use / 用途 | Links / リンク |
| --- | --- | --- |
| MiniMax H3 Video | Generate videos with sound from text, a starting image, or references. / 文章・開始画像・参照画像から音声付き動画を作ります。 | [GitHub](https://github.com/FURUYAN1234/comfyui-h3-workflows) · [Guide / 解説](https://note.com/happy_duck780/n/n15e732b3147b) |
| MiniMax H3 MV | Make a music video from an existing song. / 完成した楽曲からミュージックビデオを作ります。 | [GitHub](https://github.com/FURUYAN1234/comfyui-h3-workflows) · [Guide / 解説](https://note.com/happy_duck780/n/ne8a84cb6db37) |
| KomaOrbit | Explore viewpoints in 3D from one illustration. / 一枚のイラストから別の視点や構図を探します。 | [GitHub](https://github.com/FURUYAN1234/comfyui-h3-workflows) · [Guide / 解説](https://note.com/happy_duck780/n/n3f68482d5edd) |
| AnimeSharp Long Video Upscaler / 長尺動画アップスケーラー | Upscale long videos while retaining sound. / 元の音声を引き継ぎながら長尺動画を拡大します。 | [GitHub](https://github.com/FURUYAN1234/comfyui-long-video-upscaler) · [Guide / 解説](https://note.com/happy_duck780/n/n0f190160e307) |
| Japanese Songwriting with YuE2 / 日本語おまかせ作曲 | Generate lyrics and songs from Japanese instructions. / 日本語の指示から歌詞と歌を作ります。 | [GitHub](https://github.com/FURUYAN1234/ComfyUI-YuE2-Japanese) · [Guide / 解説](https://note.com/happy_duck780/n/n57df44cf7fd2) |
| Japanese Narration / 日本語おまかせナレーション | Review readings and synthesize narration. / 読みを確認して日本語のナレーションを作ります。 | [GitHub](https://github.com/FURUYAN1234/ComfyUI-Local-Narration-Japanese) · [Guide / 解説](https://note.com/happy_duck780/n/nda7ed302d544) |
| MangaScreen JP | Convert images into manga line art, solids, and screentones. / 画像を漫画向けの線画・ベタ・網点に仕上げます。 | [GitHub](https://github.com/FURUYAN1234/ComfyUI-MangaScreen-JP) · [Guide / 解説](https://note.com/happy_duck780/n/n5c89a250fb82) |

### Companion tools / 補助ツール

- **AI Usage / 残量（旧：Codex Usage）** — A Windows overlay for Codex, Antigravity, Claude, and Muse Code usage limits. / Codex・Antigravity・Claude・Muse Codeの残り％やリセット予定をWindows上に表示します。 [GitHub](https://github.com/FURUYAN1234/codex-usage-overlay) · [Guide / 解説](https://note.com/happy_duck780/n/n98e53f17d74a)
- **Local Handoff MCP** — Pass the current workspace and next steps between local coding agents. / CodexとAntigravityの間で作業フォルダーや次の工程を引き継ぎます。 [GitHub](https://github.com/FURUYAN1234/local-handoff-mcp) · [Guide / 解説](https://note.com/happy_duck780/n/n806c7bc6de94)

## CLIP Drop / 習作・ベータ版

クリスタの .clip を SVG・PSD・PNG に変換するWindows用の習作です。 / An experimental Windows converter for Clip Studio Paint files.

- [GitHub](https://github.com/FURUYAN1234/clip-drop) · [note](https://note.com/happy_duck780/n/n8a38199a75db)

## ChangeLog / 更新履歴

### v1.3.2

- Replaced "legacy" wording with concrete layer-layout labels, added live folder previews, step-by-step panel instructions, wider button spacing, operation screenshots, and output diagrams in the README and manual. Fixed panel undo history, separation preview re-toggling, organized line-art CLIP fill-folder visibility, faint residual ink in panel vector PSD, and English UI translations. / 「従来方式」の表記を「フォルダー分けなし（そのまま並べる）」へ改め、使い分け案内・保存構成プレビュー・コマ操作手順・ボタン間隔の改善と、README・マニュアルへの操作写真と保存結果図の掲載を行いました。コマ一覧の「1つ戻す」履歴、分解解析中の再トグル、線画CLIPの塗りフォルダー非表示、コマ別ベクターPSDの淡い残余インク保持、英語UIの翻訳漏れも修正しました。

### v1.3.1

- Layer organization by material or manually marked comic panel. / 素材別、または指定したコマ別のレイヤー整理を追加しました。

### v1.3.0

- Shared Windows stroke fitting, editable PSD shapes and subpixel contours. / Windows版の中心線抽出を共通化し、PSDのシェイプと濃淡の輪郭を改善しました。

### v1.2.0

Fine-line recovery and brush fitting in Windows CLIP export, with original-size measurements and a local PAINT launch helper. / Windows版のCLIP保存で極細線の復元とブラシ補正を改良。原寸での測定結果とクリスタの起動補助を追加しました。

### v1.1.0

- Calibrated Windows CLIP brush fitting, recovery of faint lines and separate checks for editable strokes and composite tone. / WindowsのCLIP保存で、実描画に基づくブラシ補正と淡線の復元を改良。ベクター単独と合成の確認手順を追加。

### v1.0.0

- Source separation, local composite checks and editable layer export. Improved through-strokes at crossings and adaptive CLIP widths. / 原稿のレイヤー分解、再合成の検査、層別保存を追加。交差線の接続とクリスタ用の線幅判定を改良。

### v0.4.2

- Windows setup reuses a compatible Node.js installation and a Python environment verified for CLIP export, including one installed by Super FURU AI 4-koma System. / Windowsの起動時に、対応するNode.jsとクリスタ保存の動作確認を通ったPython環境を再利用します。Super FURU AI 4-koma Systemで準備した環境も対象です。

### v0.4.1

- **One-step Windows setup / Windowsの初回セットアップを自動化**. Double-click `start_nazori.bat` to prepare the local app and CLIP export together. / `start_nazori.bat` をダブルクリックすると、ローカル版の起動とCLIP保存に必要な環境をまとめて準備します。

### v0.4.0

- **Windows CLIP export / Windows版のクリスタ保存**. Save editable pen strokes, separate color fills, a hidden original, and residual raster ink as .clip from Image preview. / 画像プレビューから、編集用のペン線、色別の塗り、非表示の元絵、残りの線とベタを .clip に保存できます。
- **Stroke analysis / 線の解析**. The new exporter uses local direction and width to resolve intersections and records per-point opacity. / 交差点の線を方向と太さから組み合わせ、制御点ごとの濃さも保持します。


### v0.3.1 (2026-12-03)

- **[Image export / 画像保存](#paint-on-separate-layers-in-a-psd--psdで色を編集する)** Choose PNG, either PSD format, SVG, or coordinate JSON in Image preview. Raster PSD keeps the selected palette and its layer visibility. The line-art result opens on white paper and keeps the recovered colors in a hidden folder. / PNG、2種類のPSD、SVG、座標JSONを画像プレビューの保存形式から選びます。ラスターPSDは選んだ配色とレイヤーの表示設定を引き継ぎます。線画では白地で開き、復元した色は非表示フォルダーに残ります。

### v0.3.0 (2026-12-02)

- **[PSD export / PSD保存]** Added a Photoshop shape for the pen outline, separate raster fills for the selected palette, and a hidden original. Existing save options and painting presets remain available. / ペン線の輪郭をPhotoshopのシェイプ、選んだ配色の塗りを色別ラスター、元絵を非表示レイヤーとして収録するPSDを追加しました。従来の保存形式と塗り直し用のプリセットも使えます。


### FURU Terminal Tidy / Windowsの補助窓を整理

Keep quiet helper consoles in the notification area while jobs continue. / 実行中の処理を止めずに、静かな補助窓を通知領域に収納できます。

[GitHub](https://github.com/FURUYAN1234/furu-terminal-tidy) · [Guide and experiment / 使い方と実験](https://note.com/happy_duck780/n/n77bd4ec04e70)
