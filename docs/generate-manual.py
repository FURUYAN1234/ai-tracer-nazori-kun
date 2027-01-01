"""Build the illustrated Nazori-kun manual with ReportLab.

Run from any directory with: python docs/generate-manual.py
NAZORI_PDF_FONT may point to a Japanese TrueType font or collection.
"""
import json
import os
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "docs" / "assets"
OUTPUT = ROOT / "downloads" / "nazori-kun-manual.pdf"
APP = "https://furuyan1234.github.io/ai-tracer-nazori-kun/"
GIT = "https://github.com/FURUYAN1234/ai-tracer-nazori-kun"
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
INK = HexColor("#33213c")
MUTED = HexColor("#635266")
ACCENT = HexColor("#803b71")
PAPER = HexColor("#fcf5f7")
LINE = HexColor("#e6d5df")
WIDTH, HEIGHT = A4
LEFT = 42
BODY_WIDTH = WIDTH - LEFT * 2


class Manual:
    def __init__(self):
        default = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts" / "meiryo.ttc"
        if not default.exists():
            default = Path("/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf")
        regular = Path(os.environ.get("NAZORI_PDF_FONT", default))
        bold = regular.with_name("meiryob.ttc")
        pdfmetrics.registerFont(TTFont("Nazori", str(regular), subfontIndex=0))
        pdfmetrics.registerFont(TTFont("NazoriBold", str(bold if bold.exists() else regular), subfontIndex=0))
        OUTPUT.parent.mkdir(exist_ok=True)
        self.pdf = canvas.Canvas(str(OUTPUT), pagesize=A4, invariant=True)
        self.pdf.setTitle("AI Tracer Nazori-kun v" + VERSION + " | 操作マニュアル / User Manual")
        self.pdf.setAuthor("FURU")
        self.page = 0
        self.y = 0
        self.language = "ja"

    def paragraph(self, text, *, size=11, leading=17, color=INK, bold=False, left=LEFT, width=BODY_WIDTH):
        style = ParagraphStyle(
            "manual", fontName="NazoriBold" if bold else "Nazori", fontSize=size,
            leading=leading, alignment=TA_LEFT, wordWrap="CJK" if self.language == "ja" else None, textColor=color,
        )
        block = Paragraph(escape(text), style)
        _, height = block.wrap(width, HEIGHT)
        if self.y - height < 46:
            raise ValueError(f"Page {self.page} overflows at {text}")
        block.drawOn(self.pdf, left, self.y - height)
        self.y -= height + 6

    def section(self, title, text):
        self.y -= 4
        self.paragraph(title, size=14, leading=20, bold=True, color=ACCENT)
        self.paragraph(text)

    def screenshot(self, name, caption, *, limit=295):
        image = ImageReader(str(ASSETS / name))
        w, h = image.getSize()
        scale = min(BODY_WIDTH / w, limit / h)
        width, height = w * scale, h * scale
        x = (WIDTH - width) / 2
        self.y -= height + 7
        if self.y < 46:
            raise ValueError(f"Page {self.page} overflows at {name}")
        self.pdf.drawImage(image, x, self.y, width, height)
        self.y -= 6
        self.paragraph(caption, color=MUTED, size=9, leading=13)

    def link(self, title, url):
        y = self.y
        self.paragraph(title, color=ACCENT, bold=True)
        self.pdf.linkURL(url, (LEFT, self.y + 4, LEFT + BODY_WIDTH, y), relative=0)

    def language_link(self, title, destination):
        y = self.y
        self.paragraph(title, color=ACCENT, bold=True)
        self.pdf.linkRect(title, destination, (LEFT, self.y + 4, LEFT + BODY_WIDTH, y), relative=0)

    def bookmark(self, title, key):
        self.pdf.bookmarkPage(key)
        self.pdf.addOutlineEntry(title, key)

    def start(self, title, label):
        if self.page:
            self.pdf.showPage()
        self.page += 1
        c = self.pdf
        c.setFillColor(PAPER)
        c.rect(0, 0, WIDTH, HEIGHT, fill=1, stroke=0)
        c.setStrokeColor(LINE)
        c.line(LEFT, 48, WIDTH - LEFT, 48)
        c.setFont("Nazori", 9)
        c.setFillColor(MUTED)
        product = "AIトレーサー なぞり君" if self.language == "ja" else "AI Tracer Nazori-kun"
        c.drawString(LEFT, 30, product + "  v" + VERSION)
        c.drawRightString(WIDTH - LEFT, 30, str(self.page))
        self.y = HEIGHT - 45
        self.paragraph(label, color=ACCENT, size=11, leading=15, bold=True)
        self.paragraph(title, size=23, leading=30, bold=True)
        self.y -= 8

    def finish(self):
        self.pdf.save()


def build():
    m = Manual()
    m.start("AIトレーサー なぞり君", "操作マニュアル  v" + VERSION)
    m.bookmark("日本語 | 操作マニュアル", "ja")
    m.language_link("English user manual →", "en")
    m.paragraph("元絵を読む → ペンで線を描く → カラー原稿の色を塗る → 結果を保存する。ブラウザーでその工程を見られます。原稿の画像処理に生成AI・APIキーは不要です。")
    m.link("公開アプリを開く", APP)
    m.paragraph("画面上部の「日本語 / English」で表示言語を切り替えます。現在の原稿、配色、再生位置を保ったまま切り替えられます。")
    m.section("Windowsでバッチ起動する", "GitHubのソースZIPをすべて展開し、インターネットに接続して start_nazori.bat をダブルクリックします。既存の対応Node.jsと、動作確認を通ったCLIP保存用Pythonを再利用します。初回は不足する部品を自動で準備します。準備が済むとブラウザーとローカルMCPが起動します。更新できないときは手元の版を使えます。終了は起動ウィンドウで Ctrl+C です。")
    m.link("GitHubでWindows版の入手方法を確認する", GIT)
    m.section("最初の一枚", "起動時のカラー作例「凧職人」で「トレスする」を押します。白黒の作例は「画像一覧」で「時計職人」を選び、「作業画面で開く」を押します。手持ちの画像は上部の「画像を取り込む」からPNG・JPEG・WebPを選びます。複数枚も読み込めます。")
    m.screenshot("image-list.jpg", "画像一覧で元絵と作業後を確認。サムネイルを押すと画像プレビューを開きます。", limit=180)
    m.section("このマニュアルの内容", "2 原稿とペンタッチ／3 描画の再生と色の調整／4 書き出し／5 PSDで色を編集する／6 作業の再開・API設定・MCP／13 編集用SVG／17 ベクターのペン線を持つPSD／19 クリスタ形式で保存／23 素材別・コマ別の整理")

    m.start("原稿を選んでトレスする", "原稿とペンタッチ")
    m.section("カラー原稿と白黒原稿", "カラー原稿では、ペン入れの後に筆へ切り替わり、元絵から拾った色を塗ります。白黒原稿は線画まで進みます。処理が終わると、元絵と作業後の絵が横に並びます。")
    m.screenshot("workspace-color.jpg", "カラー作例「凧職人」。左は元絵、右は元絵の色を使ったトレス結果。", limit=238)
    m.section("線の設定", "「ペンタッチ」でGペン・丸ペン・筆ペン・輪郭そのままを切り替えます。Gペンを使うときは「Gペンの強さ」で線の入り抜きや太さの差を調整します。白黒で淡い線を拾うには「線の読み取り」の「濃さのしきい値」を調整して、トレスし直します。")

    m.start("ペン先と筆先の動きを見る", "描画と再生")
    m.section("工程をもう一度見る", "「工程を再生」で最初から見られます。「一時停止」と再生位置のスライダーで工程の途中へ移動できます。「描画速度」はトレス時、「再生速度」は再生時の速さです。「動画を保存」は対応ブラウザーで工程をWebMに書き出します。")
    m.section("トレスモニターと彩色モニター", "ペン先や筆先を拡大します。トレス中は座標、輪郭数、記録点数、推定線幅を表示します。彩色に入ると、色見本、対象画素数、この色と全体の進捗へ切り替わります。「計器を隠す」で折り畳めます。")
    m.screenshot("drawing-replay.jpg", "彩色中は、拡大窓の中心が筆先を示します。", limit=218)
    m.section("カラー結果の一色だけを変える", "配色欄の色チップを開き、色を選んで「適用」を押します。同じ色レイヤーに入っている箇所が一緒に変わります。「配色 AとBを比べる」で二つの配色を見比べられます。「元に戻す」「やり直す」も使えます。")

    m.start("画像の用途に合わせて保存する", "書き出し")
    m.paragraph("「画像一覧」でサムネイルを選ぶか、絵の上の「保存…」を押します。画像プレビューで形式と保存サイズを選んで「保存」を押します。")
    m.section("元寸とプレビュー寸法", "作業画面・WebMは原稿の比率を保ち、長辺1,600pxまでで再生します。大きな原稿は、保存サイズで「元寸」か「プレビュー寸法」を選べます。元寸では原本を読み直し、線と色を元の画素から処理します。")
    m.section("大きな原稿", "元寸保存は1,600万画素以下が対象です。取り込みは3,200万画素、各辺8,192px、1枚24 MiBまで。輪郭や色レイヤーが複雑で元寸処理の上限に達した場合は、プレビュー寸法を選びます。")
    m.section("PNG と PSD", "PNGは完成した画像の表示や共有に使います。元絵の保存もPNGです。PSDはペン・色別・用紙のレイヤーを分けて保ち、Photoshopなどで編集するときに使います。")
    m.section("SVG と座標JSON", "SVGは拡大やベクター編集用です。色面とペンの輪郭をパスとして保存します。座標JSON（nazori-coordinates/1）は描画の輪郭・再生順・色の割り当てを他のプログラムに渡す形式です。左上が原点で、単位はピクセルです。")

    m.start("PSDで色を編集する", "ラスターのペン線")
    m.paragraph("トレス結果や線画の「保存…」を押し、画像プレビューの「保存形式」で「PSD（ラスターのペン線）」を選びます。")
    m.section("白地から塗る", "「元絵と線画」の線画を保存します。カラー原稿の色は、非表示の「塗り（色別）」フォルダーに入ります。参考にしたいときはフォルダーを表示します。白黒原稿も同じ手順で保存します。")
    m.section("今の色を引き継ぐ", "配色AまたはBの画像を保存すると、その配色と色別レイヤーの表示状態を引き継ぎます。服を塗り替えたり影を足したりするときは、「ペン」の下、色フォルダーの上にレイヤーを追加します。")
    m.section("クリスタとPhotoshopで開く", "「ファイル → 開く」でPSDを選びます。白地から塗り始めたい場合は「塗り（色別）」フォルダーを非表示にでき、残したい色は個別に表示できます。")
    m.section("保存寸法を確認する", "保存画面に寸法が表示され、元寸に対応する原稿は元寸が優先されます。元寸で処理できない場合は、同じ画面で「プレビュー寸法」を選んで保存し直します。")

    m.start("作業の再開と外部ツール連携", "プロジェクト・API設定・MCP")
    m.section("続きから開く", "「プロジェクトを保存」で、原稿・配色・ペン・速度などをまとめます。元寸保存できる原稿は圧縮原本も入ります。上限は85 MiBです。「プロジェクトを開く」で再開できます。「同じ設定で原稿を差し替え」で別原稿にもペン設定を使えます。")
    m.section("APIキー・外部サービス", "トレス・色の復元・画像保存はブラウザー内の画像処理で完結します。APIキーや外部AIサービスの契約は不要です。ローカル起動では、作例とマニュアルも同梱ファイルから読み込みます。")
    m.section("MCPから処理する", "Windowsではバッチの起動中、http://127.0.0.1:8000/mcp に接続できます。起動ウィンドウに表示された接続ファイルの token を認証ヘッダー Authorization: Bearer に設定します。トークンは共有せず、入出力は起動ウィンドウが示す専用フォルダーに置きます。")
    m.paragraph('start_nazori.bat --mcp --workspace "<絶対パス>"', size=10, leading=15, bold=True)
    m.paragraph("Windowsで標準入出力を使う場合は、このバッチをMCPクライアントに登録します。各OSで直接起動する場合は下のコマンドを使います。")
    m.paragraph("node mcp.cjs --workspace <絶対パス>", size=10, leading=15, bold=True)
    m.paragraph("nazori_trace_png の input に専用フォルダー内の相対パスで8ビット・ノンインターレースPNGを渡します。PNG・PSD・SVG・座標JSONは新規サブフォルダーへ保存されます。工程再生と色の編集はブラウザーで行います。")
    m.section("線が拾いにくいとき", "輪郭が見える、線とベタ色がはっきりしたイラストが適しています。淡い線やグラデーションが多い原稿では、線が途切れたり、近い色が一つにまとまったりします。最初は付属作例で違いを確認してください。")
    m.link("GitHubで対応形式と技術報告を読む", GIT)
    m.section("なぞり君専用の制作スキル", "AIエージェントに手順案内やローカルMCPでのPNG処理を任せるときは、READMEから専用スキルのZIPを入手できます。アプリだけを使う場合は導入不要です。")
    build_english(m)
    m.language = "ja"
    m.start("PNG・輪郭SVG・可変幅SVGを使い分ける", "編集用SVG")
    m.bookmark("日本語 | 編集用SVG", "svg-ja")
    m.paragraph("Gペンの入り抜きのような太細を、画像に見えている線から推定します。中心線が取れた一本は、Inkscapeで移動したり途中を曲げたりできます。")
    m.section("PNGと輪郭SVGを使う", "仕上がりをそのまま投稿するならPNGを選びます。線の外形を拡大・編集するなら「SVG（輪郭）」を選びます。線画は輪郭だけ、配色A/Bは選んだ色面と線の輪郭を保存します。単一の絵として使う場合はこちらを選べます。")
    m.section("線と色を別々に編集する", "「SVG（可変幅・筆圧風）」を選ぶと、保存前にレイヤー名が表示されます。配色では上から「線」「塗り」「元絵」の3層、線画では「線」「元絵」の2層です。元絵は入力画像を埋め込んだラスターです。初期状態では非表示なので、元絵を見比べるときは上の層を隠して元絵を表示します。")
    m.section("線幅と色を変える", "Inkscapeで「線」の細長い1本を選び、パスエフェクトの幅ハンドルを動かすと、その位置の太さを変えられます。交差した線や黒い面は外周のノードを動かします。「塗り」では変えたい色のパスを選びます。完成絵は「線」と「塗り」を同時に表示します。")
    m.section("クリスタで線を編集する", "Inkscapeで「線」だけを表示して原寸の透明PNGを保存します。クリスタで開き、「レイヤーの変換」でベクターレイヤーを選びます。画像の形から線幅を推定する工程です。")
    m.section("原画に文字があるとき", "なぞり君では、文字やフキダシも絵の一部としてトレスします。外部APIを呼ばず、元の画像データを端末内で扱います。ローカルMCPでレイヤー付きを追加するには includeLayeredSvg を true にします。")
    m.language = "en"
    m.start("Choosing PNG, outline SVG or variable-width SVG", "LAYERED SVG")
    m.bookmark("English | Variable-width SVG", "svg-en")
    m.paragraph("Visible tapers supply the width estimates. A fitted line can be moved as a whole or bent at a centreline node in Inkscape.")
    m.section("PNG and outline SVG", "Choose PNG to share the finished pixels. Select SVG (outlines) to scale the drawing or edit the contours. Line art exports the ink outlines. A palette exports its selected fills and ink together.")
    m.section("Edit the parts separately", "Select SVG (variable width). The save panel lists the layers before download. A palette includes Lines, Fills and Original from top to bottom. Line art includes Lines and Original. The embedded raster is initially hidden. Hide the vector layers and show the original to compare it with your edits.")
    m.section("Change width and color", "In Inkscape, select a fitted open stroke in the Lines layer and move a PowerStroke width handle. Edit outline nodes for junctions or broad ink areas. Select a path in Fills to recolor it. Show Lines and Fills together for the finished drawing.")
    m.section("Working in CLIP STUDIO PAINT", "Show only Lines in Inkscape and export a transparent original-size PNG. In CLIP STUDIO PAINT, open it and use Convert Layer to make a vector layer. The width is estimated from the rendered image.")
    m.section("Lettering and local export", "Lettering and balloons stay in the drawing. All tracing runs on your device. Set includeLayeredSvg to true when calling the local MCP tool to receive the additional layered SVG.")
    m.language = "ja"
    m.start("同じ輪郭を800％で見比べる", "SVGの拡大表示")
    m.paragraph("組み込みサンプル「詳細カラー・凧職人」をトレスし、配色Aの可変幅SVGを保存しました。ブラウザーとInkscapeで元絵レイヤーを隠したまま、髪、旗、ゴーグルの同じ座標を拡大しています。")
    m.screenshot("svg-contours-800.png", "左は従来版、右は修正版。細い反射や色の粒は元画像や配色によって残ります。", limit=388)
    m.link("拡大比較画像を原寸で開く", GIT + "/blob/main/docs/assets/svg-contours-800.png")
    m.language = "en"
    m.start("Compare the same contours at 800%", "SVG ZOOM")
    m.paragraph("Trace the bundled kite-maker sample, select Palette A and save the variable-width SVG. With the source raster hidden, zoom to inspect the hair, flag line and goggles. The same coordinates were checked in a browser and Inkscape.")
    m.screenshot("svg-contours-800.png", "Previous export on the left, current export on the right. Small reflections and palette texture can remain.", limit=388)
    m.link("Open the full-size comparison", GIT + "/blob/main/docs/assets/svg-contours-800.png")
    m.language = "ja"
    m.start("ベクターのペン線を持つPSDを開く", "色別の塗り＋ベクターのペン線")
    m.bookmark("日本語 | ベクターのペン線を持つPSD", "vector-psd-ja")
    m.section("保存する", "原稿をトレスして「画像プレビュー」を開きます。カラーでは配色AまたはBの結果を選び、「保存形式」で「PSD（ベクターのペン線）」を指定して保存します。")
    m.section("ペン線の輪郭を調整する", "PhotoshopでPSDを開き、レイヤーパネルの「線（ベクター）」を選びます。ダイレクト選択ツールで輪郭の点を選んで動かします。線の途中の太さを幅ハンドルで変える場合は、可変幅SVGをInkscapeで開きます。")
    m.section("塗り・用紙・元絵を見比べる", "ペン線の下の「塗り（色別）」を開くと、色ごとのラスターレイヤーを編集できます。フォルダーごと表示を切ることもできます。選んだ配色と、非表示にした色も保存に反映されます。「元絵」は非表示で、最下段に用紙があります。白黒原稿には色別の塗りがありません。")
    m.paragraph("同じプルダウンから「PSD（ラスターのペン線）」も選べます。ローカルMCPでは includeVectorPsd を true にすると、通常の出力に trace-vector-pen.psd を追加します。")

    m.screenshot("vector-psd-save-v031.png", "付属の「凧職人」で設定を選んだ保存画面。", limit=206)

    m.language = "en"
    m.start("Open a PSD with vector ink", "SEPARATE COLOR FILLS AND VECTOR INK")
    m.bookmark("English | Vector ink PSD", "vector-psd-en")
    m.section("Save the trace", "Trace the artwork and open Image preview. Select the desired Palette A or B result for color artwork. In File format, select PSD (vector ink) and save.")
    m.section("Edit the pen contour", "Open the file in Photoshop, select the Lines (vector) shape in the Layers panel, then move contour points with the Direct Selection Tool. To adjust widths using centreline handles, open the separate variable-width SVG in Inkscape.")
    m.section("Read the layer stack", "The Color fills folder sits below the pen shape. Open it to edit separate raster layers for the selected palette. Toggle the folder to hide them together. Each fill keeps its visibility. The document embeds the original raster with visibility off and puts paper at the bottom. A monochrome trace has no color-fill layers.")
    m.paragraph("You can also choose PSD (raster ink) from the same menu. With local MCP, set includeVectorPsd to true to add trace-vector-pen.psd to the usual outputs.")
    m.screenshot("vector-psd-layers.png", "The exported kite-maker PSD opened in Photoshop. Labels in the illustration are Japanese.", limit=220)
    m.language = "ja"
    m.start("クリスタ形式で保存する", "Windowsローカル版のCLIP保存")
    m.section("初回の準備", "インターネットに接続して start_nazori.bat をダブルクリックすると、CLIP保存の準備まで自動で進みます。管理者権限や別途のインストールは不要です。ダウンロードが途中で止まった場合は、接続を確認してもう一度ダブルクリックしてください。準備後はオフラインでも使えます。")
    m.section("保存画面でCLIPを選ぶ", "Windowsの start_nazori.bat で起動し、原稿をトレスします。配色A・Bまたは線画の「保存…」を押し、「CLIP STUDIO PAINT (.clip)」を選びます。元寸が大きすぎる場合は「プレビュー寸法」に切り替えます。")
    m.section("クリスタで線と色を直す", "「ペン線（ベクター）」で線をオブジェクトツールで選びます。ベタや分けにくい線は「残りの線・ベタ（ラスター）」に入ります。色は色別に選べ、元絵は非表示で収録されます。線画として保存した色付き原稿は、色レイヤーを表示すると復元色を確認できます。")
    m.paragraph("CLIP保存はWindowsのローカルサーバーで処理します。原稿、線、配色を外部サービスに送信することはありません。")

    m.language = "en"
    m.start("Save a CLIP Studio document", "CLIP EXPORT FOR WINDOWS")
    m.section("Set up once", "Connect to the internet and double-click start_nazori.bat. The launcher prepares everything for CLIP export without administrator access or separate installers. If a download stops, reconnect and double-click the batch again. Once setup finishes, you can work offline.")
    m.section("Export your trace", "Start the Windows app with start_nazori.bat and trace an image. Open Save… on Palette A, Palette B, or line art and choose CLIP STUDIO PAINT (.clip). If the original-size file is too large, choose Preview size.")
    m.section("Edit the ink and colors", "Use the Object tool on the vector ink layer. Solid black areas and ambiguous lines are kept in a separate raster layer. Each fill is a separate layer, and the original is hidden. Show the fills in a line-art export to see the recovered colors.")
    m.paragraph("The Windows local server writes the file on your computer. Your artwork, strokes, and palettes stay on your device.")
    m.language = "ja"
    m.start('v1.3.0\u3000元絵をレイヤー分解', "SVG / PSD / CLIP")
    m.paragraph("Windows版でCLIP保存が使えるときは、SVGとベクターPSDも同じ中心線を使います。PSDは濃度別のシェイプを選んで輪郭を編集します。Web版は画素の濃淡から輪郭を補正します。")
    m.paragraph('「画像一覧」で原稿の元絵を開き、「元絵をレイヤー分解」にチェックを入れます。トレス前の画像からも使えます。選択中のペンタッチや配色 A・B は使いません。通常のトレス結果や着色を保存するときはチェックを外します。線の読み取りのしきい値は分解にも反映します。')
    m.paragraph('1. 「表示する層」で主線、黒ベタ、網点トーン、ハッチング、濃淡トーン、保留・細部を単独で確認します。検出した層だけが候補に出ます。孤立した点を一律に消さず、保留・細部などに残します。')
    m.paragraph('2. カラーでは基本色、1影、2影、ハイライト、色トレス線を確認します。近所の同系色の広さと明るさから推定するため、逆光、厚塗り、暗い服では分類が入れ替わることがあります。影の境界線は青い補助線で、元絵とともに非表示で保存します。')
    m.paragraph('3. 合成結果に戻し、推定線幅と補正画素数を確認します。再合成後の差は白地の原稿と分解レイヤーの合成を比べ、RGBのいずれかが8階調を超えて異なる画素数です。層の意味の正しさや編集ソフトでの描画誤差は測りません。')
    m.paragraph('4. 保存形式を選びます。単独表示中でも全層を保存します。SVGは主線が輪郭または可変幅パス、PSDはラスターまたはベクターマスク、Windows版のCLIPは編集できるペン線と残りのラスターです。SVGの複数色やテクスチャは層別の埋め込みPNGです。元寸保存は元画像から再計算するので、表示中の解析値と異なる場合があります。')
    m.paragraph('5. クリスタで元絵を非表示にし、用紙とペン線（ベクター）だけで途切れを見ます。残りの線とトーンを戻し、同じ倍率で太りを確認します。コピーで線を1本動かし、保存後も隣の線が動いていないか確かめます。')
    m.paragraph('トレスと分解は端末内で行います。WindowsのCLIP保存では、クリスタの実描画から事前に求めた係数で線幅と濃度を補正します。利用者の原稿の学習や外部APIは不要です。')
    m.paragraph('スクリプトから開く場合は tools/open-clip-windows.ps1 に固定ドライブ上のコピーの絶対パスを指定します。区切りを統一し、標準のインストール先のクリスタに渡します。')
    m.language = "en"
    m.start('v1.3.0 · Separate source layers', "SVG / PSD / CLIP")
    m.paragraph("When Windows CLIP export is available, SVG and vector PSD share its stroke fitter. Edit the shapes by opacity in Photoshop. The web app fits outlines from pixel coverage.")
    m.paragraph('Open the original in Image library, then enable Separate source layers. You can start before tracing. This mode uses the source and reading threshold. Turn it off to export your pen and palette edits.')
    m.paragraph('1. Inspect Preview layer. Ink, solid black, repeated dots, hatching, grayscale washes and uncertain details appear when detected. The process keeps small isolated marks.')
    m.paragraph('2. For color art, inspect base colors, two shadow levels, highlights and colored lines. Nearby hues, area and luminance supply estimates. Backlighting, gradients and dark materials can confuse the grouping. Blue shadow guides and the original start hidden.')
    m.paragraph('3. Check the composite. The reported difference counts white-backed pixels with an absolute error over eight levels in any RGB channel after raster recomposition. It measures neither semantic accuracy nor the final rendering in another editor.')
    m.paragraph('4. Save all layers, even when previewing one. SVG offers outlines or variable-width paths with embedded PNGs for multicolor and textured planes. PSD offers raster ink or a vector mask. Windows CLIP offers editable strokes and residual raster ink. Original size recalculates the masks at source resolution.')
    m.paragraph('5. In CLIP STUDIO PAINT, hide the original. Inspect vectors over white paper for gaps. Restore residual ink and tones at the same zoom to check thick edges. On a copy, move one stroke and reopen after saving to check nearby lines.')
    m.paragraph('For scripts, tools/open-clip-windows.ps1 accepts an absolute path to a local .clip copy on a fixed drive. It normalizes separators for the default PAINT installation.')
    m.paragraph('Tracing and separation run locally. Windows CLIP export uses fixed coefficients calibrated from saved brush strokes. No training on your artwork or external API is required.')
    m.language = "ja"
    m.start('v1.3.1\u3000素材別・コマ別の整理', "レイヤー整理")
    m.paragraph('画像プレビューでレイヤー付きの保存形式を選び、「レイヤーの整理方法」を切り替えます。「コマ別＋素材別フォルダー（漫画）」では画像上を読み順にドラッグしてください。PSD、可変幅SVG、Windows版CLIPに対応し、輪郭SVGは「元絵をレイヤー分解」をオンにしたときに使えます。')
    m.section("素材別", "線画、ベタ・トーン、塗り・影、ガイドに分けます。通常のトレス結果の色は「塗り（色別）」に収めます。該当する内容がないフォルダーは作りません。")
    m.section("コマ別", "コマの範囲を矩形で1～12個指定します。「01コマ目」などのフォルダーを、さらに素材別に整理します。どの矩形にも入らない部分は「ページ共通」に入ります。ラスターや輪郭の線は境界で切り分けます。中心線抽出で作るペン線がコマをまたぐ場合は、切らずに「ページ共通」に入ります。")
    m.section("境界と重なり", "ラスターのレイヤーは矩形の境界で切り分けます。矩形が重なる場所は小さい矩形のコマに入ります。重なりで範囲がなくなる矩形は指定できません。元絵と用紙は1枚のまま残ります。")
    m.section("保存後の確認", "コマの自動検出は行いません。素材の分類は推定を含みます。編集ソフトでフォルダー名、コマの割り当て、表示状態を確認し、元原稿は保管してください。")
    m.language = "en"
    m.start('v1.3.1 · Layers by material or panel', "LAYER ORGANIZATION")
    m.paragraph("In the image preview choose a layered format, select the panel layout and drag over the image in reading order. This works for PSD, variable-width SVG and Windows CLIP. For outline SVG, enable original-image separation first.")
    m.section("By material", "Layers are grouped into line art, solids and screentones, fills and shadows, and guides. Colors of a normal trace go to a color-fill folder. Empty folders are omitted.")
    m.section("By panel", "Mark 1 to 12 rectangles. Each numbered panel folder is further organized by material. Raster and outline lines are cut at panel edges, while a fitted pen stroke that crosses panels stays whole. Such strokes, and content outside every rectangle, go to the page-common folder.")
    m.section("Edges and overlaps", "Raster layers are cut at rectangle edges. Where rectangles overlap, the smaller panel takes the area. A rectangle left with no area is rejected. The original artwork and paper stay whole.")
    m.section("Check the saved file", "Panels are not detected automatically, and material classification includes estimates. Check folder names, panel assignment and visibility in your editor, and keep the original.")
    m.finish()


def build_english(m):
    m.language = "en"
    m.start("AI Tracer Nazori-kun", "USER MANUAL  v" + VERSION)
    m.bookmark("English | User manual", "en")
    m.language_link("日本語の操作マニュアル →", "ja")
    m.paragraph("Import an illustration, watch the pen trace its lines and the brush recover its colors, then save the result. Image processing runs locally in your browser and requires no API key.")
    m.link("Open the web app", APP)
    m.paragraph("Choose English from the language menu in the header. You can switch back to 日本語 while keeping your current artwork, palettes, and playback position.")
    m.section("Run the Windows version", "Extract the GitHub source ZIP. Connect to the internet and double-click start_nazori.bat. Setup reuses a supported Node.js installation and a Python runtime that passes the CLIP export check. It prepares any missing components automatically. The launcher checks for an official update, starts local MCP, and opens the app in your browser. If the update fails, it keeps a working local version. Press Ctrl+C in the launcher window when finished.")
    m.link("Open the source repository for downloads", GIT)
    m.section("Trace your first image", "Start with the color Kite maker example and select Trace. Open Watchmaker from the Image library to try monochrome tracing. To use your own artwork, select Import images and choose one or more PNG, JPEG, or WebP files.")
    m.screenshot("image-list.jpg", "Image library with originals and results. Select a thumbnail to preview it. The screenshot shows the Japanese interface.", limit=160)
    m.section("In this manual", "8 Artwork and pen styles | 9 Replay and palettes | 10 Export | 11 Editing color in a PSD | 12 Projects, API, and MCP | 14 Variable-width SVG | 18 Vector ink PSD | 20 CLIP export | 24 Layers by material or panel")

    m.start("Select and trace your artwork", "ARTWORK AND PEN STYLES")
    m.section("Color and monochrome artwork", "For color artwork, the pen traces the lines first, then the brush fills in colors recovered from the original. Monochrome artwork produces line art. Once tracing finishes, compare the original and the result side by side.")
    m.screenshot("workspace-color.jpg", "Kite maker example. Original on the left, trace with recovered colors on the right. The screenshot shows the Japanese interface.", limit=238)
    m.section("Adjust the ink", "Under Pen style, choose G-pen, Fine pen, Brush pen, or Unstyled outline. Use G-pen strength to change the difference between thin and heavy parts of the stroke. To pick up faint monochrome lines, raise the Darkness threshold under Ink detection and trace again.")

    m.start("Watch the pen and brush", "REPLAY AND PALETTES")
    m.section("Replay the process", "Select Replay process to start from the beginning. Use Pause and the timeline slider to inspect a step. Drawing speed controls initial tracing. Playback speed controls replay. Save video exports a WebM in browsers that support recording it.")
    m.section("Read the replay monitor", "The magnified view follows the tip. During tracing, the monitor displays the current coordinates, contour and point counts, and estimated ink width. During coloring, it shows the current swatch, pixel count, and progress for that color and the whole phase. Select Hide monitor to collapse it.")
    m.screenshot("drawing-replay.jpg", "The center of the zoom view follows the brush tip during coloring. The screenshot shows the Japanese interface.", limit=208)
    m.section("Change a single color", "Open a swatch under Edit color layers, choose a color, and select Apply. All regions on that layer change together. Select Compare palettes A and B to view both versions. Undo and Redo apply to palette edits.")

    m.start("Choose an export format", "EXPORT")
    m.paragraph("Select a thumbnail in the Image library or choose Save… above an image in the workspace. In Image preview, choose the File format and Output size, then select Save.")
    m.section("Original size and preview size", "The workspace and WebM preserve the image's aspect ratio and use a preview with a long edge of at most 1,600 pixels. Original size reprocesses the source pixels using the selected pen and palette. You can also choose Preview size.")
    m.section("Large artwork", "Imports support up to 32 million pixels, 8,192 pixels per edge, and 24 MiB per file. Original-size exports support up to 16 million pixels. If the contours or color layers exceed the processing limits, select Preview size.")
    m.section("PNG and PSD", "Use PNG to display, share, or save the original image. Use PSD to keep ink, editable color layers, and paper on separate layers in Photoshop or another compatible editor. For layered color exports, select the trace result or Palette A or B.")
    m.section("SVG and coordinate JSON", "SVG saves ink outlines and color shapes as vector paths. Coordinate JSON uses the nazori-coordinates/1 format and records contours, replay order, and color assignments for other programs. Coordinates are in pixels with the origin at the top left.")

    m.start("Edit color in a PSD", "RASTER INK")
    m.paragraph("Select Save… on your trace result or line art. In Image preview, choose PSD (raster ink) from the File format menu.")
    m.section("Start from white paper", "Save the line art from Original and line art. The recovered colors of color artwork stay in a hidden Color fills folder. Reveal that folder to refer to the colors while painting. Monochrome artwork uses the same save steps.")
    m.section("Keep the current palette", "Save Palette A or B to keep its colors and layer visibility. To repaint a jacket or add a shadow, create a layer below Ink and above the Color fills folder.")
    m.section("Open in CLIP STUDIO PAINT or Photoshop", "Choose File → Open and select your PSD. Hide or show Color fills as a group, or change the visibility of the fills inside it.")
    m.section("Check the output size", "The save panel shows the dimensions and defaults to Original size when available. If that export fails, select Preview size in the same panel and save again.")

    m.start("Resume work and connect tools", "PROJECTS, API, AND MCP")
    m.section("Save or resume a project", "Save project records artwork, palettes, pen and speed settings, and the selected image as JSON. It retains the compressed source when original-size export is available. The limit is 85 MiB. Select Open project to resume, or Artwork actions → Replace with same settings to reuse the current pen settings.")
    m.section("API keys and external services", "Tracing, color recovery, and image export run inside the browser without an API key or an external AI service. The local build includes the example images and manual.")
    m.section("Use local MCP", "While the Windows launcher is running, connect to http://127.0.0.1:8000/mcp. Set the Authorization: Bearer header using the token from the connection file reported by the launcher. Keep it private and use the designated workspace for input and output.")
    m.paragraph('start_nazori.bat --mcp --workspace "<absolute path>"', size=10, leading=15, bold=True)
    m.paragraph("For stdio on Windows, register the batch command above with your MCP client. To start the server directly on any supported OS, use:")
    m.paragraph('node mcp.cjs --workspace "<absolute path>"', size=10, leading=15, bold=True)
    m.paragraph("Pass a workspace-relative path to an 8-bit non-interlaced PNG as input to nazori_trace_png. It saves PNG, PSD, SVG, and coordinate JSON in a new subfolder. Use the browser for replay and palette editing.")
    m.section("When tracing misses faint lines", "Illustrations with distinct lines and flat colors work best. Faint lines can break and similar colors can merge into one swatch. Try the built-in examples to see the difference.")
    m.section("Nazori-kun agent skill", "Download the optional skill ZIP from the README for guided exports or local PNG processing through MCP.")
    m.link("Open the GitHub README and technical reports", GIT)


if __name__ == "__main__":
    build()
