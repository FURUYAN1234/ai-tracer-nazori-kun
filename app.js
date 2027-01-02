(() => {
  'use strict';
  const E = window.KomaEngine;
  const O = window.NazoriOrganize;
  const workerUrl = new URL('export-worker.js', document.baseURI);
  if (document.currentScript?.src) workerUrl.search = new URL(document.currentScript.src).search;
  const raster = window.NazoriRaster;
  const { translate: t, onChange: onLanguageChange } = window.NazoriLocale;
  const $ = id => document.getElementById(id);
  const clipEnabled = document.documentElement.hasAttribute('data-clip-export');
  if (clipEnabled) $('export-type').add(new Option('CLIP STUDIO PAINT (.clip)', 'clip'));
  const organizeStorageKey = 'nazori-layer-organize';
  try {
    const savedOrganize = localStorage.getItem(organizeStorageKey);
    if (['materials', 'panels', 'legacy'].includes(savedOrganize)) $('export-organize').value = savedOrganize;
  } catch { /* private browsing */ }
  const limit = 8;
  const roleLimit = 300;
  const duration = 16700;
  const styles = ['g', 'fine', 'brush', 'original'];
  const quick = ['#f6bfad', '#f8ce78', '#a4ba86', '#528d98', '#797aba', '#ad6798', '#423752', '#fffafa'];
  const exportLabels = { source: '元絵', ink: '線画', a: '配色 A', b: '配色 B' };
  const labelFor = mode => t(exportLabels[mode]);
  const panelLabel = panel => state.demo ? t(panel.name) : panel.name;
  const roleLabel = role => /^原稿色 #[0-9a-f]{6}$/i.test(role.name)
    ? t('原稿色', 'Source color') + ' ' + role.name.slice(-7) : role.name;
  const messages = new Map();
  let state;
  let history = [];
  let future = [];
  let selection = { index: 0, role: null, variant: 'a', view: 'ink' };
  let replay = null;
  let busy = false;
  let recording = false;
  let exportSelection;
  let savingExport = false;
  let savingProject = false;
  let colorEdit;
  let palettePanel;
  const colorChannels = [...document.querySelectorAll('[data-color-channel]')];
  const cache = new WeakMap();
  const traceMonitor = $('trace-monitor');
  const traceZoom = $('trace-zoom').getContext('2d');
  const traceValues = Object.fromEntries([...traceMonitor.querySelectorAll('[data-trace-value]')]
    .map(element => [element.dataset.traceValue, element]));
  const traceCount = new Intl.NumberFormat('ja-JP');

  function writeMessage(id, japanese, english) {
    messages.set(id, [japanese, english]);
    $(id).textContent = t(japanese, english);
  }

  function downloadMessage(id, name) {
    writeMessage(id, name + ' のダウンロードを開始しました。', 'Download started: ' + name);
  }

  function canvas(width, height) {
    const result = document.createElement('canvas');
    result.width = width;
    result.height = height;
    return result;
  }

  function readInk(source) {
    const { width, height } = source;
    const rgba = source.getContext('2d').getImageData(0, 0, width, height).data;
    return E.inspectRaster(rgba, width, height);
  }

  async function startDemo() {
    const sourceList = [['詳細カラー · 凧職人', 'examples/detailed-color.png'],
      ['詳細モノクロ · 時計職人', 'examples/detailed-mono.png'],
      ['モノクロ · 海風の配達員', 'examples/mono.png'],
      ['カラー · 港町の配達員', 'examples/color.png']];
    const panels = await Promise.all(sourceList.map(async ([name, src]) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const sample = canvas(image.naturalWidth, image.naturalHeight);
      sample.getContext('2d').drawImage(image, 0, 0);
      return { ...readInk(sample), name, markers: [], barriers: [], traced: false };
    }));
    state = { name: '付属作例', threshold: 180, pen: 'g', strength: 100, demo: true,
      roles: [], panels };
    selection = { index: 0, role: null, variant: 'a', view: 'ink' };
    history = [];
    future = [];
    restoreSpeeds();
    render();
  }

  function demoFailed() {
    if (state) return report('作例を読み取れませんでした。');
    const blank = canvas(360, 410);
    blank.getContext('2d').fillStyle = '#fff';
    blank.getContext('2d').fillRect(0, 0, 360, 410);
    state = { name: '読み込む原稿を選んでください', threshold: 180, pen: 'g', strength: 100, demo: true,
      roles: [], panels: [{ ...readInk(blank), name: '原稿', markers: [], barriers: [], traced: false }] };
    render();
    report('作例はローカルサーバーで開くと利用できます。「画像を取り込む」から画像を開けます。');
  }

  function remember() {
    history.push({ state, selection: { ...selection } });
    if (history.length > 35) history.shift();
    future = [];
  }

  function geometry(panel) {
    let result = cache.get(panel.ink);
    if (!result || result.threshold !== state.threshold) {
      const { contours, rebuilt } = E.rebuildInk(panel, state.threshold);
      result = { threshold: state.threshold, contours, rebuilt, styles: new Map() };
      cache.set(panel.ink, result);
    }
    if (result.barriers !== panel.barriers) {
      result.barriers = panel.barriers;
      result.layout = E.segment(panel, state.threshold, panel.barriers);
    }
    return result;
  }

  function styled(model) {
    const key = state.pen === 'g' ? 'g-' + state.strength : state.pen;
    if (!model.styles.has(key)) {
      if (model.styles.size >= 4) model.styles.delete(model.styles.keys().next().value);
      model.styles.set(key, E.stylizeInk(model.rebuilt, state.pen, state.strength / 100));
    }
    return model.styles.get(key);
  }

  function roleIds(panel) {
    return new Set([...(panel.sourceRoles ?? []), ...panel.markers.map(mark => mark.role)]);
  }

  function panelRoles(panel) {
    const ids = roleIds(panel);
    return state.roles.filter(role => ids.has(role.id));
  }

  function referencedRoles(panels) {
    const ids = new Set(panels.flatMap(panel => [...roleIds(panel)]));
    return state.roles.filter(role => ids.has(role.id));
  }

  function palette(panel, variant) {
    return Object.fromEntries(panelRoles(panel).filter(role => !role.hidden).map(role => [role.id, role[variant]]));
  }

  function assignedColors(panel, layout) {
    return E.resolveColors(layout, panel.markers, panel.sourceRoles);
  }

  function pixels(ctx, panel, data) {
    ctx.putImageData(new ImageData(data, panel.width, panel.height), 0, 0);
  }

  function output(panel, mode, showHighlight = false) {
    const result = canvas(panel.width, panel.height);
    const ctx = result.getContext('2d');
    if (mode === 'source' || !panel.traced) {
      pixels(ctx, panel, panel.rgba);
      return result;
    }
    const model = geometry(panel);
    const assignments = assignedColors(panel, model.layout);
    const colors = mode === 'ink' ? {} : palette(panel, mode);
    const highlight = showHighlight && $('palette-settings').open && $('highlight').checked ? selection.role : undefined;
    pixels(ctx, panel, E.paint(styled(model), model.layout, assignments, colors, { highlight }));
    return result;
  }

  function figure(index, mode, title, caption) {
    const panel = state.panels[index];
    const coloredView = panel.traced && (mode === 'a' || mode === 'b');
    const image = output(panel, mode, coloredView);
    image.setAttribute('aria-label', panelLabel(panel) + ' ' + t(title));
    const fig = document.createElement('figure');
    fig.className = 'art';
    fig.dataset.variant = mode;
    const text = document.createElement('figcaption');
    const name = document.createElement('span');
    const extra = document.createElement('small');
    name.textContent = t(title);
    extra.textContent = t(caption);
    if (!panel.traced) extra.className = 'pending-trace';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'art-save';
    save.dataset.exportKey = index + ':' + mode;
    save.textContent = t('保存…');
    save.setAttribute('aria-label', t(exportLabels[mode] + 'を保存', 'Save ' + labelFor(mode)));
    save.onclick = () => openExport(panel, mode, save);
    text.append(name, extra, save);
    fig.append(text, image);
    return fig;
  }

  function drawViews() {
    const { index, variant, view } = selection;
    $('view').classList.toggle('work-grid', view === 'works');
    if (view === 'works') {
      $('view').replaceChildren(...state.panels.map((panel, i) => workCard(panel, i, variant)));
    } else if (!state.panels[index].traced) {
      $('view').replaceChildren(figure(index, 'source', state.demo ? '元絵' : '取り込んだ原稿', 'トレス前'));
    } else if (view === 'ink') {
      const model = geometry(state.panels[index]);
      $('view').replaceChildren(figure(index, 'source', '元絵', state.panels[index].isColor ? 'カラー' : 'モノクロ'),
        figure(index, 'ink', '線画', t(model.contours.length + ' 個の閉境界', model.contours.length + ' closed contours')));
    } else if (view === 'result') {
      $('view').replaceChildren(figure(index, 'source', '元絵', state.panels[index].isColor ? 'カラー' : 'モノクロ'),
        figure(index, variant, 'トレス結果', exportLabels[variant]));
    } else {
      $('view').replaceChildren(figure(index, 'a', '配色 A', ''),
        figure(index, 'b', '配色 B', ''));
    }
  }

  function workCard(panel, index, variant) {
    const card = document.createElement('article');
    card.className = 'work-card';
    const name = document.createElement('h2');
    name.textContent = panelLabel(panel);
    const previews = document.createElement('div');
    previews.className = 'work-previews';
    const resultMode = panel.traced ? (panelHasColor(panel) ? variant : 'ink') : null;
    for (const [title, mode] of [['元絵', 'source'], ['作業後', resultMode]]) {
      const preview = document.createElement(mode ? 'button' : 'div');
      preview.className = 'work-preview';
      const label = document.createElement('span');
      label.textContent = t(title);
      preview.append(label);
      if (mode) {
        preview.type = 'button';
        preview.dataset.exportKey = index + ':' + mode;
        preview.setAttribute('aria-label', t(panel.name + 'の' + title + 'を表示', 'Preview ' + t(title) + ' for ' + panelLabel(panel)));
        preview.onclick = () => openExport(panel, mode, preview);
        const image = document.createElement('img');
        image.alt = '';
        image.src = thumbnail(panel, mode, 280, 300);
        preview.append(image);
        if (title === '作業後') {
          const caption = document.createElement('small');
          caption.textContent = labelFor(mode);
          preview.append(caption);
        }
      } else {
        const placeholder = document.createElement('span');
        placeholder.className = 'work-preview-empty';
        placeholder.textContent = t('トレス前');
        preview.append(placeholder);
      }
      previews.append(preview);
    }
    const edit = document.createElement('button');
    edit.className = 'work-edit';
    edit.type = 'button';
    edit.textContent = t('作業画面で開く');
    edit.setAttribute('aria-label', t(panel.name + 'を作業画面で開く', 'Open ' + panelLabel(panel) + ' in workspace'));
    edit.onclick = () => {
      if (selection.index !== index) selection.variant = 'a';
      selection.index = index;
      selection.view = defaultWorkView(panel);
      render();
      $('work-screen').focus();
    };
    card.append(name, previews, edit);
    return card;
  }

  function defaultWorkView(panel) {
    return panel.traced && panel.isColor ? 'result' : 'ink';
  }

  function thumbnail(panel, variant, width, height) {
    const thumb = canvas(width, height);
    const ctx = thumb.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const fit = Math.min(width / panel.width, height / panel.height);
    const w = panel.width * fit, h = panel.height * fit;
    ctx.drawImage(output(panel, variant), (width - w) / 2, (height - h) / 2, w, h);
    return thumb.toDataURL();
  }

  function panelHasColor(panel) {
    return panel.sourceRoles?.some(Boolean) || panel.markers.some(marker => marker.role);
  }

  function renderRoles() {
    const panel = state.panels[selection.index];
    const usage = panel.traced ? assignedColors(panel, geometry(panel).layout) : new Map();
    const used = new Set(usage.values());
    const roles = panelRoles(panel).sort((a, b) => Number(used.has(b.id)) - Number(used.has(a.id)));
    const list = $('roles');
    const scroll = list.scrollTop;
    list.replaceChildren(...roles.map(role => {
      const row = document.createElement('div');
      row.className = 'role-row';
      row.dataset.role = role.id;
      if (used.has(role.id)) row.dataset.used = 'true';
      const name = document.createElement('button');
      name.type = 'button';
      name.textContent = roleLabel(role);
      name.setAttribute('aria-pressed', String(role.id === selection.role));
      name.addEventListener('click', () => {
        selection.role = role.id;
        render();
        [...list.children].find(child => child.dataset.role === role.id)?.firstElementChild.focus({ preventScroll: true });
      });
      row.append(name);
      for (const variant of ['a', 'b']) {
        const picker = document.createElement('button');
        picker.type = 'button';
        picker.className = 'layer-color';
        picker.dataset.colorVariant = variant;
        picker.setAttribute('aria-label', roleLabel(role) + ' · ' + labelFor(variant));
        const chip = document.createElement('span');
        chip.style.backgroundColor = role[variant];
        picker.append(chip);
        picker.onclick = () => openColorEditor(role, variant);
        row.append(picker);
      }
      const visible = document.createElement('input');
      visible.type = 'checkbox';
      visible.checked = !role.hidden;
      visible.setAttribute('aria-label', t(role.name + 'レイヤーを表示', 'Show ' + roleLabel(role) + ' layer'));
      visible.addEventListener('change', () => {
        remember();
        closeReplay();
        state = { ...state, roles: state.roles.map(item => item.id === role.id ? { ...item, hidden: !visible.checked } : item) };
        render(false);
        report(visible.checked ? '色レイヤーを表示しました。' : '色レイヤーを非表示にしました。');
      });
      row.append(visible);
      return row;
    }));
    list.scrollTop = scroll;
  }

  function recolor(id, variant, hex, refresh) {
    const role = state.roles.find(item => item.id === id);
    if (role[variant] === hex) return;
    remember();
    closeReplay();
    selection.role = id;
    selection.variant = variant;
    state = { ...state, roles: state.roles.map(item => item.id === id ? { ...item, [variant]: hex } : item) };
    render(refresh);
    report('配色 ' + variant.toUpperCase() + ' の色を更新しました。', 'Palette ' + variant.toUpperCase() + ' color updated.');
  }

  function setColorPreview(hex) {
    $('color-preview').style.backgroundColor = hex;
    colorChannels.forEach((control, index) => { control.value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16); });
  }

  function openColorEditor(role, variant) {
    colorEdit = { id: role.id, variant };
    const hex = role[variant];
    $('color-target').textContent = roleLabel(role) + ' · ' + labelFor(variant);
    $('color-original').style.backgroundColor = hex;
    $('color-hex').value = hex;
    setColorPreview(hex);
    $('color-dialog').showModal();
  }

  $('color-hex').oninput = event => {
    const hex = '#' + event.target.value.replace(/^#/, '');
    if (colorPattern.test(hex)) setColorPreview(hex);
  };
  for (const channel of colorChannels) channel.oninput = () => {
    const hex = '#' + colorChannels.map(control => Number(control.value).toString(16).padStart(2, '0')).join('');
    $('color-hex').value = hex;
    $('color-preview').style.backgroundColor = hex;
  };
  $('color-cancel').onclick = () => $('color-dialog').close();
  $('color-form').onsubmit = event => {
    event.preventDefault();
    const { id, variant } = colorEdit;
    const hex = '#' + $('color-hex').value.replace(/^#/, '').toLowerCase();
    $('color-dialog').close();
    recolor(id, variant, hex, true);
    const row = [...$('roles').children].find(element => element.dataset.role === id);
    row?.querySelector('[data-color-variant="' + variant + '"]')?.focus({ preventScroll: true });
  };

  function renderQuick() {
    for (const variant of ['a', 'b']) $('quick-' + variant).setAttribute('aria-pressed', String(selection.variant === variant));
    const role = state.roles.find(item => item.id === selection.role);
    $('quick-colors').previousElementSibling.hidden = !role;
    $('quick-colors').hidden = !role;
    if (!role) return;
    $('quick-colors').replaceChildren(...quick.map((hex, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      const color = ['桜', '山吹', '若葉', '浅葱', '藤', '紅紫', '墨紫', '白'][i];
      button.setAttribute('aria-label', t(color + 'に変更', 'Change to ' + t(color)));
      button.setAttribute('aria-pressed', String(role[selection.variant] === hex));
      const swatch = document.createElement('span');
      swatch.style.backgroundColor = hex;
      button.append(swatch);
      button.onclick = () => recolor(role.id, selection.variant, hex, true);
      return button;
    }));
  }

  function showsPalette() {
    const panel = state.panels[selection.index];
    return panel.traced && (panel.isColor || panelHasColor(panel)) && ['compare', 'result'].includes(selection.view);
  }

  function renderScreen() {
    const gallery = selection.view === 'works';
    const preview = Boolean(exportSelection);
    $('screen-heading').textContent = t(preview ? '画像プレビュー' : gallery ? '画像一覧' : '作業画面');
    $('work-screen').setAttribute('aria-pressed', String(!gallery));
    $('image-screen').setAttribute('aria-pressed', String(gallery));
    document.querySelector('main').classList.toggle('single-screen', gallery || preview);
    document.querySelector('.inspector').hidden = gallery || preview;
    $('gallery-hint').hidden = !gallery || preview;
    $('work-controls').hidden = gallery || preview;
    $('view').hidden = preview || Boolean(replay);
    $('export-page').hidden = !preview;
    $('palette-settings').hidden = !showsPalette() || Boolean(replay);
  }

  function render(refreshRoles = true) {
    $('project-name').textContent = state.demo || state.name === '新しい原稿' ? t(state.name) : state.name;
    $('threshold').value = state.threshold;
    $('threshold-value').textContent = state.threshold;
    $('undo').disabled = history.length === 0;
    $('redo').disabled = future.length === 0;
    $('pen').value = state.pen;
    $('strength').value = state.strength;
    $('strength-value').textContent = state.strength + '%';
    $('strength').disabled = state.pen !== 'g';
    const panel = state.panels[selection.index];
    if (palettePanel !== panel) {
      $('palette-settings').open = false;
      $('highlight').checked = false;
      palettePanel = panel;
    }
    const roles = panelRoles(panel);
    if (!roles.some(role => role.id === selection.role)) selection.role = roles[0]?.id ?? null;
    if (exportSelection && !state.panels.includes(exportSelection.panel)) clearExport();
    renderScreen();
    $('active-panel-name').textContent = panelLabel(panel);
    $('work-views').hidden = !panel.traced;
    $('result-view').hidden = !panel.isColor && !panelHasColor(panel);
    $('play').hidden = !panel.traced;
    updateSourceKind();
    for (const el of document.querySelectorAll('[data-view]')) el.setAttribute('aria-pressed', String(el.dataset.view === selection.view));
    if (showsPalette()) {
      if (refreshRoles) renderRoles();
      renderQuick();
    }
    if (!exportSelection) drawViews();
  }

  function report(message, english) {
    writeMessage('status', message, english);
  }

  function setImportFeedback(kind = '', message = '') {
    const feedback = $('import-feedback');
    feedback.dataset.state = kind;
    $('import-progress').hidden = kind !== 'busy';
    writeMessage('import-message', message);
    feedback.hidden = !message;
  }

  function updateSourceKind() {
    const panel = state.panels[selection.index];
    $('source-kind').textContent = t(panel.isColor ? 'カラー原稿' : 'モノクロ原稿')
      + ' · ' + t(replay && replay.position < 1 ? '工程の再生中' : panel.traced ? 'トレス済み' : 'トレス前');
  }

  function download(blob, name) {
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
  }

  function blobDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function base64Image(encoded, type) {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type });
  }

  async function saveProject() {
    if (savingProject || savingExport) return;
    savingProject = true;
    $('save-project').disabled = true;
    const data = {
      format: 'koma-iro/1', name: state.name, threshold: state.threshold, pen: state.pen, strength: state.strength, roles: state.roles,
      preferences: { index: selection.index, variant: selection.variant, role: selection.role,
        drawSpeed: Number($('draw-speed').value), playbackSpeed: Number($('speed').value) },
    };
    const panels = state.panels;
    try {
      data.panels = [];
      let sourceBytes = 0;
      for (const panel of panels) {
        const { name, markers, sourceRoles, barriers, traced, originalFile, originalWidth, originalHeight, sourcePng, panelRegions } = panel;
        const source = sourcePng ? await blobDataUrl(sourcePng) : output(panel, 'source').toDataURL('image/png');
        const record = { name, markers, sourceRoles, barriers, traced, source };
        if (panelRegions?.length) record.panelRegions = panelRegions;
        if (originalWidth) {
          record.originalWidth = originalWidth;
          record.originalHeight = originalHeight;
        }
        sourceBytes += record.source.length + (originalFile ? Math.ceil(originalFile.size / 3) * 4 : 0);
        if (sourceBytes > projectLimit) throw new Error('プロジェクトが85 MBを超えています。原稿を分けて保存してください。');
        if (originalFile) record.original = await blobDataUrl(originalFile);
        data.panels.push(record);
      }
      const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
      if (file.size > projectLimit) throw new Error('プロジェクトが85 MBを超えています。原稿を分けて保存してください。');
      download(file, 'koma-iro-project.json');
      report('プロジェクトのダウンロードを開始しました。');
    } catch (error) {
      report(error.message || 'プロジェクトを保存できませんでした。');
    } finally {
      savingProject = false;
      $('save-project').disabled = false;
    }
  }

  const projectLimit = 85 * 1024 * 1024;
  const colorPattern = /^#[0-9a-f]{6}$/i;
  const rolePattern = /^(?!constructor$|prototype$|__proto__$)[a-z][a-z0-9-]{0,45}$/;
  const title = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max;
  const coordinate = (n, size) => Number.isInteger(n) && n >= 0 && n < size;

  async function bitmapToInk(file) {
    await raster.inspectFile(file);
    const bitmap = await createImageBitmap(file);
    try {
      const { width: originalWidth, height: originalHeight } = bitmap;
      raster.checkInputSize(originalWidth, originalHeight);
      const { width, height } = raster.previewSize(originalWidth, originalHeight);
      const image = canvas(width, height);
      image.getContext('2d').drawImage(bitmap, 0, 0, image.width, image.height);
      const drawing = readInk(image);
      if (width === originalWidth && height === originalHeight) {
        const source = await raster.readPngSource(file, width, height, true);
        return source ? { ...drawing, ...source } : drawing;
      }
      return { ...drawing, originalWidth, originalHeight,
        originalFile: raster.canExportOriginal(originalWidth, originalHeight) ? file : null };
    } finally {
      bitmap.close();
    }
  }

  async function readProject(file) {
    if (file.size > projectLimit) throw new Error('プロジェクトは85 MBまでです。');
    const data = JSON.parse(await file.text());
    if (!data || data.format !== 'koma-iro/1' || !title(data.name, 120)
        || !Number.isInteger(data.threshold) || data.threshold < 32 || data.threshold > 248
        || !Array.isArray(data.roles) || data.roles.length > roleLimit
        || !data.roles.every(role => role && typeof role.id === 'string' && rolePattern.test(role.id) && title(role.name, 24)
          && typeof role.a === 'string' && colorPattern.test(role.a) && typeof role.b === 'string' && colorPattern.test(role.b))
        || !Array.isArray(data.panels) || !data.panels.length || data.panels.length > limit) throw new Error('このアプリで保存したプロジェクトを選んでください。');
    const roles = new Set(data.roles.map(role => role.id));
    if (roles.size !== data.roles.length) throw new Error('色グループのIDが重複しています。');
    const panels = [];
    for (const panel of data.panels) {
      if (!panel || !title(panel.name, 120) || !Array.isArray(panel.markers) || panel.markers.length > 250000
          || !Array.isArray(panel.barriers) || panel.barriers.length > 3000 || typeof panel.source !== 'string'
          || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(panel.source))
        throw new Error('プロジェクトの原稿データが壊れています。');
      const drawing = await bitmapToInk(base64Image(panel.source.split(',')[1], 'image/png'));
      const { width, height } = drawing;
      if (panel.original !== undefined || panel.originalWidth !== undefined || panel.originalHeight !== undefined) {
        const { original, originalWidth, originalHeight } = panel;
        raster.checkInputSize(originalWidth, originalHeight);
        const preview = raster.previewSize(originalWidth, originalHeight);
        if (preview.width !== width || preview.height !== height)
          throw new Error('プロジェクトの原本とプレビューの寸法が一致しません。');
        drawing.originalWidth = originalWidth;
        drawing.originalHeight = originalHeight;
        if (original !== undefined) {
          const match = typeof original === 'string' && original.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
          if (!match || match[2].length > Math.ceil(raster.fileLimit / 3) * 4
              || !raster.canExportOriginal(originalWidth, originalHeight))
            throw new Error('プロジェクトの原本データが壊れています。');
          const blob = base64Image(match[2], match[1]);
          const size = await raster.inspectFile(blob);
          const same = size.width === originalWidth && size.height === originalHeight;
          const rotated = size.width === originalHeight && size.height === originalWidth;
          if (!same && !rotated) throw new Error('プロジェクトの原本の寸法が一致しません。');
          drawing.originalFile = blob;
        }
      }
      const sourceRoles = panel.sourceRoles ?? [];
      const validRole = role => role === null || roles.has(role);
      if (!Array.isArray(sourceRoles) || sourceRoles.length > 34 || !sourceRoles.every(validRole)
          || !panel.markers.every(marker => marker && coordinate(marker.x, width) && coordinate(marker.y, height) && validRole(marker.role))
          || !panel.barriers.every(line => Array.isArray(line) && line.length === 4 && line.every((value, i) => coordinate(value, i % 2 ? height : width))))
        throw new Error('塗り分けの位置データが壊れています。');
      let panelRegions = [];
      if (panel.panelRegions !== undefined) {
        if (!Array.isArray(panel.panelRegions) || panel.panelRegions.length > O.MAX_PANELS
            || !panel.panelRegions.every(rect => rect && typeof rect === 'object'
              && [rect.x, rect.y, rect.width, rect.height].every(Number.isSafeInteger)
              && rect.x >= 0 && rect.y >= 0 && rect.width >= 1 && rect.height >= 1
              && rect.x + rect.width <= width && rect.y + rect.height <= height)) {
          throw new Error('コマ範囲のデータが壊れています。');
        }
        panelRegions = panel.panelRegions.map(({ x, y, width: w, height: h }) => ({ x, y, width: w, height: h }));
      }
      panels.push({ name: panel.name, markers: panel.markers, sourceRoles, barriers: panel.barriers, panelRegions, panelHistory: [], traced: panel.traced !== false, ...drawing });
    }
    const strength = Number.isInteger(data.strength) && data.strength >= 0 && data.strength <= 100 ? data.strength : 100;
    return { name: data.name, threshold: data.threshold, pen: styles.includes(data.pen) ? data.pen : 'g', strength,
      roles: data.roles, panels, preferences: data.preferences };
  }

  async function readFiles(input, action) {
    const files = [...input.files];
    input.value = '';
    if (!files.length || busy || savingExport || savingProject) return;
    const importing = input === $('images');
    busy = true;
    $('import').disabled = $('open-project').disabled = true;
    if (importing) setImportFeedback('busy', '画像を読み込み中…');
    try {
      await action(files);
    } catch (error) {
      const message = error instanceof SyntaxError ? 'JSONを読み取れませんでした。'
        : importing && error instanceof DOMException ? '画像を開けませんでした。'
          : error.message || 'ファイルを読み取れませんでした。';
      if (importing) setImportFeedback('error', message);
      report(message);
    } finally {
      busy = false;
      $('import').disabled = $('open-project').disabled = false;
    }
  }

  function tracePanels() {
    if (busy) return;
    closeReplay();
    const index = selection.index;
    const active = state.panels[index];
    if (active.traced && panelHasColor(active)
      && !window.confirm(t('この原稿の色を元絵から取り直しますか？'))) return;
    setImportFeedback();
    const panel = { ...active, markers: [], sourceRoles: [], traced: true };
    const panels = state.panels.map((item, i) => i === index ? panel : item);
    const roles = referencedRoles(panels);
    if (panel.isColor) {
      const colors = panel.palette.map(E.swatchHex);
      if (roles.length + colors.filter(hex => hex !== '#ffffff').length > roleLimit) {
        return report('このプロジェクトで扱える色レイヤー数を超えました。');
      }
      const prefix = 'c-' + crypto.randomUUID().replaceAll('-', '') + '-';
      panel.sourceRoles = colors.map((hex, i) => {
        if (hex === '#ffffff') return null;
        const id = prefix + i;
        roles.push({ id, name: '原稿色 ' + hex, a: hex, b: hex });
        return id;
      });
    }
    remember();
    state = { ...state, roles, panels };
    selection.view = defaultWorkView(panel);
    selection.variant = 'a';
    selection.role = panel.sourceRoles.find(Boolean) ?? null;
    render();
    report('下絵から描き始めます。');
    openReplay({ returnToComparison: true });
  }

  const svgNs = 'http://www.w3.org/2000/svg';
  let panelDrag = null;

  function supportsOrganize(format, separate) {
    return ['clip', 'psd', 'vector-psd', 'layered-svg'].includes(format) || (separate && format === 'svg');
  }

  function currentOrganization(panel, targetWidth = panel.width, targetHeight = panel.height) {
    const format = $('export-type').value;
    const separate = $('separate').checked;
    if (!supportsOrganize(format, separate)) return null;
    const mode = $('export-organize').value;
    if (mode === 'legacy') return null;
    if (mode === 'materials') return { mode: 'materials' };
    const scaled = O.scalePanels(panel.panelRegions || [], panel.width, panel.height, targetWidth, targetHeight);
    return { mode: 'panels', panels: scaled };
  }

  function setExportPreview(canvasElement) {
    panelDrag = null;
    const wrap = document.createElement('div');
    wrap.className = 'export-canvas-wrap';
    const overlay = document.createElementNS(svgNs, 'svg');
    overlay.classList.add('panel-overlay');
    overlay.setAttribute('viewBox', '0 0 ' + canvasElement.width + ' ' + canvasElement.height);
    overlay.setAttribute('aria-label', t('画像上をドラッグしてコマの矩形を指定', 'Drag on the image to draw panel rectangles'));
    overlay.hidden = true;
    attachPanelOverlay(overlay);
    wrap.append(canvasElement, overlay);
    $('export-image').replaceChildren(wrap);
    renderPanelOverlay();
  }

  function pushPanelHistory(panel) {
    if (!panel) return;
    panel.panelHistory ??= [];
    panel.panelHistory.push((panel.panelRegions || []).map(rect => ({ ...rect })));
    if (panel.panelHistory.length > 50) panel.panelHistory.shift();
  }

  function isAnalyzingSplit() {
    return Boolean($('separate').checked && exportSelection?.splitPromise && !exportSelection?.split);
  }

  function attachPanelOverlay(overlay) {
    function pointerPoint(event) {
      const box = overlay.getBoundingClientRect();
      const { width, height } = exportSelection.panel;
      const x = Math.max(0, Math.min(width, Math.round((event.clientX - box.left) * width / Math.max(1, box.width))));
      const y = Math.max(0, Math.min(height, Math.round((event.clientY - box.top) * height / Math.max(1, box.height))));
      return [x, y];
    }
    overlay.addEventListener('pointerdown', event => {
      if (!exportSelection || savingExport || !event.isPrimary || event.button !== 0) return;
      if ($('export-organize').value !== 'panels') return;
      overlay.setPointerCapture(event.pointerId);
      const start = pointerPoint(event);
      panelDrag = { id: event.pointerId, start, end: start };
      renderPanelOverlay();
    });
    overlay.addEventListener('pointermove', event => {
      if (!panelDrag || panelDrag.id !== event.pointerId) return;
      if (event.pointerType === 'mouse' && !(event.buttons & 1)) {
        panelDrag = null;
        syncOrganizeControls();
        return;
      }
      panelDrag.end = pointerPoint(event);
      renderPanelOverlay();
    });
    const finishDrag = event => {
      if (!panelDrag || panelDrag.id !== event.pointerId) return;
      const { start, end } = panelDrag;
      panelDrag = null;
      const panel = exportSelection?.panel;
      if (panel && event.type === 'pointerup') {
        const x = Math.min(start[0], end[0]), y = Math.min(start[1], end[1]);
        const w = Math.abs(end[0] - start[0]), h = Math.abs(end[1] - start[1]);
        if (w >= 4 && h >= 4) {
          panel.panelRegions ??= [];
          if (panel.panelRegions.length >= O.MAX_PANELS) {
            writeMessage('export-status', 'コマは最大' + O.MAX_PANELS + '個まで指定できます。',
              'Up to ' + O.MAX_PANELS + ' panels can be specified.');
          } else {
            pushPanelHistory(panel);
            panel.panelRegions.push({ x, y, width: w, height: h });
            writeMessage('export-status', '');
          }
        }
      }
      syncOrganizeControls();
    };
    overlay.addEventListener('pointerup', finishDrag);
    overlay.addEventListener('pointercancel', finishDrag);
  }

  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !panelDrag) return;
    panelDrag = null;
    syncOrganizeControls();
  });

  function renderPanelOverlay() {
    const overlay = $('export-image').querySelector('.panel-overlay');
    if (!overlay || !exportSelection) return;
    const { panel } = exportSelection;
    const active = supportsOrganize($('export-type').value, $('separate').checked)
      && $('export-organize').value === 'panels';
    overlay.hidden = !active;
    if (!active) return;
    const regions = panel.panelRegions || [];
    const stroke = Math.max(1.5, panel.width / 220);
    const fontSize = Math.max(14, Math.round(Math.min(panel.width, panel.height) * 0.048));
    const nodes = [];
    regions.forEach((rect, index) => {
      const group = document.createElementNS(svgNs, 'g');
      const box = document.createElementNS(svgNs, 'rect');
      box.setAttribute('x', String(rect.x));
      box.setAttribute('y', String(rect.y));
      box.setAttribute('width', String(rect.width));
      box.setAttribute('height', String(rect.height));
      box.setAttribute('fill', 'rgba(2, 132, 199, 0.16)');
      box.setAttribute('stroke', '#0284c7');
      box.setAttribute('stroke-width', String(stroke));
      const label = document.createElementNS(svgNs, 'text');
      label.setAttribute('x', String(rect.x + Math.max(4, fontSize * 0.25)));
      label.setAttribute('y', String(rect.y + fontSize * 1.05));
      label.setAttribute('font-size', String(fontSize));
      label.setAttribute('font-weight', '700');
      label.setAttribute('fill', '#075985');
      label.setAttribute('stroke', '#ffffff');
      label.setAttribute('stroke-width', String(Math.max(2, fontSize * 0.18)));
      label.setAttribute('paint-order', 'stroke');
      label.textContent = String(index + 1).padStart(2, '0');
      group.append(box, label);
      nodes.push(group);
    });
    if (panelDrag) {
      const x = Math.min(panelDrag.start[0], panelDrag.end[0]);
      const y = Math.min(panelDrag.start[1], panelDrag.end[1]);
      const w = Math.abs(panelDrag.end[0] - panelDrag.start[0]);
      const h = Math.abs(panelDrag.end[1] - panelDrag.start[1]);
      if (w >= 1 && h >= 1) {
        const preview = document.createElementNS(svgNs, 'rect');
        preview.setAttribute('x', String(x));
        preview.setAttribute('y', String(y));
        preview.setAttribute('width', String(w));
        preview.setAttribute('height', String(h));
        preview.setAttribute('fill', 'rgba(128, 67, 118, 0.16)');
        preview.setAttribute('stroke', '#804376');
        preview.setAttribute('stroke-width', String(stroke));
        preview.setAttribute('stroke-dasharray', String(stroke * 3) + ' ' + String(stroke * 2));
        nodes.push(preview);
      }
    }
    overlay.replaceChildren(...nodes);
  }

  function renderOrganizePreview(mode, format, separate) {
    const { panel, mode: exportMode, split } = exportSelection;
    const title = $('organize-preview-title');
    const list = $('organize-preview-list');
    const hasPaper = format === 'psd' || format === 'vector-psd' || format === 'clip';
    const hasOriginal = separate || format !== 'psd';
    const bottomText = hasOriginal && hasPaper
      ? t('元絵（非表示）・用紙（分割せず1枚のまま）', 'Original (hidden) and Paper (kept whole)')
      : hasPaper
        ? t('用紙（分割せず1枚のまま・通常トレスのラスターPSDに元絵は含みません）', 'Paper (kept whole; normal-trace raster PSD does not embed the original)')
        : t('元絵（非表示・分割せず1枚のまま）', 'Original (hidden, kept whole)');
    const items = [];
    const pushItem = (text, muted = false) => {
      const li = document.createElement('li');
      if (muted) li.dataset.muted = 'true';
      li.textContent = text;
      items.push(li);
    };

    const materialLines = () => {
      if (separate) {
        if (split?.layers?.length) {
          const buckets = { lines: [], tones: [], fills: [], guides: [] };
          for (const layer of split.layers) {
            if (!layer.id) continue;
            const key = O.materialKey(layer, true);
            buckets[key].push(layer);
          }
          const lines = [];
          for (const key of O.MATERIAL_ORDER) {
            if (!buckets[key].length) continue;
            const sorted = O.sortSeparationTopToBottom(buckets[key]);
            const meta = O.materialMeta(key, true);
            const suffix = key === 'guides' ? t('（非表示）', ' (hidden)') : '';
            lines.push(t(meta.label, meta.name) + suffix + t('：', ': ') + sorted.map(layer => t(layer.label, layer.name)).join(t('・', ', ')));
          }
          return lines;
        }
        return [
          t('線画・ベタ・トーン・塗り・影・ガイド（検出した層のみ作成）',
            'Line art, Tones, Fills and shadows, Guides (created only when detected)'),
        ];
      }
      const hasColor = panelHasColor(panel) && (exportMode !== 'ink' || format === 'psd' || format === 'clip');
      const lines = [t('線画：ペン線', 'Line art: pen ink')];
      if (hasColor) {
        const hiddenNote = exportMode === 'ink' ? t('（非表示）', ' (hidden)') : '';
        lines.push(t('塗り（色別）', 'Color fills') + hiddenNote + t('：色ごとのレイヤー', ': separate color layers'));
      }
      return lines;
    };

    if (mode === 'materials') {
      title.textContent = t('保存時のフォルダー構成（素材別）', 'Saved folder structure (by material)');
      for (const line of materialLines()) pushItem('📁 ' + line);
      pushItem(bottomText, true);
    } else if (mode === 'panels') {
      title.textContent = t('保存時のフォルダー構成（コマ別＋素材別）', 'Saved folder structure (by panel + material)');
      const count = (panel.panelRegions || []).length;
      pushItem('📁 ' + t('ページ共通：枠外の余白・コマをまたぐペン線', 'Shared page: margins and cross-panel pen strokes'));
      const panelRange = count > 1
        ? t('01コマ目〜' + O.panelName(count) + '（各コマ内を素材別に整理）',
          'Panel 01–' + O.panelAsciiName(count) + ' (material folders inside each)')
        : count === 1
          ? t('01コマ目（コマ内を素材別に整理）', 'Panel 01 (material folders inside)')
          : t('01コマ目〜（画像上をドラッグして追加）', 'Panel 01… (drag on the image to add)');
      pushItem('📁 ' + panelRange);
      const summaryNames = separate
        ? t('各コマ内：線画 / ベタ・トーン / 塗り・影 / ガイド（該当分のみ）',
          'Inside each panel: Line art / Tones / Fills & shadows / Guides (non-empty only)')
        : t('各コマ内：線画 / 塗り（色別）（該当分のみ）',
          'Inside each panel: Line art / Color fills (non-empty only)');
      pushItem('└ ' + summaryNames, true);
      pushItem(bottomText, true);
    } else {
      title.textContent = t('保存時のレイヤー構成（フォルダー分けなし）', 'Saved layer structure (no folders)');
      const keepsPsdColorFolder = !separate && (format === 'psd' || format === 'vector-psd')
        && panelHasColor(panel) && (exportMode !== 'ink' || format === 'psd');
      pushItem(separate
        ? t('素材別・コマ別フォルダーを作らず、分解した各レイヤーをそのまま縦に並べます。',
          'Saves all separated layers in a flat stack without material or panel folders.')
        : keepsPsdColorFolder
          ? t('素材別・コマ別フォルダーは作らず、ペン線と「塗り（色別）」フォルダーをそのまま保存します。',
            'Saves without material or panel folders; color layers remain inside the Color fills folder for PSD compatibility.')
          : t('素材別・コマ別フォルダーを作らず、ペン線と色レイヤーをそのまま並べて保存します。',
            'Saves pen ink and color layers directly without material or panel folders.'));
      pushItem(bottomText, true);
    }
    list.replaceChildren(...items);
  }

  function syncOrganizeControls() {
    if (!exportSelection) return;
    const { panel, mode: exportMode } = exportSelection;
    const format = $('export-type').value;
    const separate = $('separate').checked;
    const supported = supportsOrganize(format, separate);
    const entryHint = $('organize-entry-hint');
    $('organize-controls').hidden = !supported;
    entryHint.hidden = supported;
    if (!supported) {
      entryHint.textContent = exportMode === 'source' && !separate
        ? t('素材別・コマ別にレイヤー整理して保存するには、上の「元絵をレイヤー分解」をオンにして PSD・可変幅SVG・輪郭SVG' + (clipEnabled ? '・CLIP' : '') + ' を選びます。',
          'To save organized material or panel layers from the original, enable Separate source layers above and choose PSD, variable-width SVG, outline SVG' + (clipEnabled ? ', or CLIP' : '') + '.')
        : t('素材別・コマ別にレイヤー整理して保存するには、下の「保存形式」で PSD・SVG（可変幅・筆圧風）' + (clipEnabled ? '・CLIP' : '') + ' を選びます（初期設定の素材別フォルダーのまま保存できます）。',
          'To organize layers by material or panel, choose PSD, SVG (variable width)' + (clipEnabled ? ', or CLIP' : '') + ' under File format below (Material folders is selected by default).');
      $('panel-controls').hidden = true;
      renderPanelOverlay();
      if (!savingExport && !isAnalyzingSplit()) $('export').disabled = false;
      return;
    }
    const mode = $('export-organize').value;
    const note = mode === 'materials'
      ? t('1枚絵やイラストはこの初期設定のままで「保存」できます。漫画をコマ別に分けたいときだけ「コマ別＋素材別フォルダー（漫画）」へ切り替えます。',
        'Keep this default for illustrations or single images, then select Save. Switch to Panels + material folders only when splitting a manga page by panel.')
      : mode === 'panels'
        ? t('漫画ページをコマごとに直したいときに選びます。枠外やコマをまたぐペン線は「ページ共通」にまとまります。',
          'Use this for manga pages you want to edit per panel. Margins and cross-panel pen strokes go into Shared page.')
        : t('素材別・コマ別の整理フォルダーを作らずに保存します（通常トレスのカラーPSDでは「塗り（色別）」フォルダーが残ります）。レイヤー数や容量の上限に近いときにも選べます。',
          'Saves without material or panel folders (normal-trace color PSDs keep the Color fills folder). Also useful when approaching layer-count or size limits.');
    $('organize-note').textContent = note;
    renderOrganizePreview(mode, format, separate);
    $('panel-controls').hidden = mode !== 'panels';
    renderPanelOverlay();
    const list = $('panel-list');
    const status = $('panel-status');
    let panelValid = true;
    if (mode === 'panels') {
      const regions = panel.panelRegions || [];
      $('panel-undo').disabled = savingExport || !(panel.panelHistory?.length);
      $('panel-clear').disabled = savingExport || !regions.length;
      list.replaceChildren(...regions.map((rect, index) => {
        const item = document.createElement('li');
        item.className = 'panel-row';
        const info = document.createElement('span');
        const heading = document.createElement('strong');
        heading.textContent = t(O.panelName(index + 1), 'Panel ' + String(index + 1).padStart(2, '0'));
        const coords = document.createElement('small');
        coords.textContent = rect.x + ',' + rect.y + ' · ' + rect.width + '×' + rect.height;
        info.append(heading, coords);
        const actions = document.createElement('div');
        actions.className = 'panel-row-actions';
        const moveUp = document.createElement('button');
        moveUp.type = 'button';
        moveUp.textContent = '↑';
        moveUp.disabled = savingExport || index === 0;
        moveUp.setAttribute('aria-label', t((index + 1) + 'コマ目を前へ移動', 'Move panel ' + (index + 1) + ' up'));
        moveUp.onclick = () => {
          pushPanelHistory(panel);
          [regions[index - 1], regions[index]] = [regions[index], regions[index - 1]];
          syncOrganizeControls();
        };
        const moveDown = document.createElement('button');
        moveDown.type = 'button';
        moveDown.textContent = '↓';
        moveDown.disabled = savingExport || index === regions.length - 1;
        moveDown.setAttribute('aria-label', t((index + 1) + 'コマ目を後ろへ移動', 'Move panel ' + (index + 1) + ' down'));
        moveDown.onclick = () => {
          pushPanelHistory(panel);
          [regions[index + 1], regions[index]] = [regions[index], regions[index + 1]];
          syncOrganizeControls();
        };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = '×';
        remove.disabled = savingExport;
        remove.setAttribute('aria-label', t((index + 1) + 'コマ目を削除', 'Delete panel ' + (index + 1)));
        remove.onclick = () => {
          pushPanelHistory(panel);
          regions.splice(index, 1);
          syncOrganizeControls();
        };
        actions.append(moveUp, moveDown, remove);
        item.append(info, actions);
        return item;
      }));
      if (!regions.length) {
        panelValid = false;
        status.dataset.error = 'false';
        status.textContent = t('画像上をドラッグしてコマを1つ以上囲むと「保存」を押せます。',
          'Drag on the image to draw at least one panel box to enable Save.');
      } else {
        try {
          O.buildPanelMap(regions, panel.width, panel.height);
          status.dataset.error = 'false';
          status.textContent = t(regions.length + 'コマ指定済み（余白は「ページ共通」）。下の「保存」でCLIP・PSD・SVGに反映します。',
            regions.length + ' panel(s) set (margins go to Shared page). Select Save below to export.');
        } catch (error) {
          panelValid = false;
          status.dataset.error = 'true';
          status.textContent = t(error.message, 'A panel is completely covered by another. Adjust the rectangles.');
        }
      }
    } else {
      status.dataset.error = 'false';
      status.textContent = '';
    }
    if (!savingExport) {
      $('export').disabled = isAnalyzingSplit() || (mode === 'panels' && !panelValid);
    }
  }

  function openExport(panel, mode, opener) {
    if (exportSelection?.splitAbort) exportSelection.splitAbort.abort();
    const variant = !panelHasColor(panel) ? 'ink' : state.panels[selection.index] === panel ? selection.variant : 'a';
    exportSelection = { panel, mode, opener, variant };
    panelDrag = null;
    $('separate').checked=false;
    $('export').disabled=$('split-plane').disabled=false;
    $('split-detail').hidden=true;
    $('split-stats').textContent='';
    $('split-plane').replaceChildren();
    const image = output(panel, mode);
    setExportPreview(image);
    const formats = mode === 'source' ? ['png']
      : mode === 'ink' && panelHasColor(panel) ? ['png', 'psd', 'svg', 'layered-svg', 'vector-psd']
        : ['png', 'psd', 'svg', 'layered-svg', 'vector-psd', 'json'];
    if (clipEnabled && mode !== 'source') formats.push('clip');
    exportSelection.formats=formats;
    const field = $('export-type');
    for (const option of field.options) {
      option.hidden = option.disabled = !formats.includes(option.value);
    }
    field.value = 'png';
    const sizeField = $('export-size');
    sizeField.replaceChildren();
    $('export-size-control').hidden = !panel.originalFile;
    if (panel.originalFile) {
      sizeField.add(new Option('', 'original'));
      sizeField.add(new Option('', 'preview'));
    }
    renderExportLabels();
    writeMessage('export-status', '');
    renderScreen();
    $('export-heading').focus();
  }

  function renderExportLabels() {
    const { panel, mode } = exportSelection;
    $('export-image').querySelector('canvas')?.setAttribute('aria-label', panelLabel(panel) + ' ' + labelFor(mode));
    $('export-image').querySelector('.panel-overlay')?.setAttribute('aria-label', t('画像上をドラッグしてコマの矩形を指定', 'Drag on the image to draw panel rectangles'));
    $('export-target').textContent = panelLabel(panel);
    $('export-heading').textContent = labelFor(mode);
    $('close-export').textContent = t(selection.view === 'works' ? '← 画像一覧に戻る' : '← 作業画面に戻る');
    const size = dimensions(panel.width, panel.height);
    if (panel.originalFile) {
      const [original, preview] = $('export-size').options;
      original.textContent = t('元寸') + ' ' + dimensions(panel.originalWidth, panel.originalHeight);
      preview.textContent = t('プレビュー寸法') + ' ' + size;
    }
    $('export-size-note').textContent = panel.originalFile
      ? t('画面は ' + size + ' のプレビューです。元寸を選ぶと保存時に原本から処理します。',
        'This preview is ' + size + '. Select Original size to process the source file again.')
      : panel.originalWidth ? t('原稿は元寸保存の上限（1,600万画素）を超えています。保存寸法は ' + size + ' です。',
        'The original exceeds the 16-million-pixel export limit. The output size is ' + size + '.')
        : t('保存寸法は ' + size + ' です。', 'The output size is ' + size + '.');
    const format = $('export-type').value;
    $('split-title').textContent=t('元絵をレイヤー分解','Separate source layers');
    $('split-label').textContent=t('表示する層','Preview layer');
    $('split-note').textContent=t('元絵から線・ベタ・トーン・影を推定します。ペン変更や配色は使いません。','Estimates lines, fills, tones and shadows from the source. Pen and palette edits are ignored.');
    syncOrganizeControls();
    if ($('separate').checked) {
      $('export-heading').textContent=t('原稿の分解','Source layers');
      $('export-help').textContent=t('表示中の層にかかわらず全層を保存します。影の境界線と元絵は非表示です。主線の編集方式は保存形式によって変わります。','Saves all layers, including hidden shadow guides and source. Ink editing varies by format.');
      if(exportSelection.split) showSplit();
      else if(exportSelection.splitPromise) $('split-stats').textContent=t('原稿を解析中…','Analyzing the source…');
      return;
    }
    if (format === 'clip') {
      $('export-help').textContent = t('クリスタで修正できる線と色別の塗りを保存します。ベタや分けにくい線は画像レイヤーに残し、元絵は非表示で収めます。',
        'Saves editable strokes and separate color layers. Fills and ambiguous lines stay on a raster layer. The original is hidden.');
      return;
    }
    if (format === 'psd') {
      $('export-help').textContent = mode === 'ink' && panelHasColor(panel)
        ? t('白地に線を表示して開きます。「塗り（色別）」を表示すると' + exportLabels[exportSelection.variant] + 'の色を戻せます。',
          'Opens with ink on white paper. Show the Color fills folder to reveal ' + labelFor(exportSelection.variant) + '.')
        : t('ペン線と用紙を別々のレイヤーに保存します。色がある場合は色別の塗りと現在の表示設定も保存します。',
          'Ink and paper are saved on separate layers. For color artwork, each fill and its visibility are also saved.');
      return;
    }
    if (format === 'vector-psd') {
      $('export-help').textContent = mode === 'ink'
        ? t('Photoshopで線の輪郭点を動かせます。線画では線、非表示の元絵、用紙を保存します。',
          'Move the ink outline points in Photoshop. The line-art export contains the ink, the hidden original and the paper.')
        : t('Photoshopで線の輪郭点を動かせます。線の下の「塗り（色別）」フォルダーに色ごとのラスターをまとめます。元絵は初期状態では非表示です。',
          'Move the ink outline points in Photoshop. The folder beneath the ink contains separate raster fills for each color. The original is hidden initially.');
      return;
    }
    if (format === 'layered-svg') {
      const layers = mode === 'ink'
        ? t('上から、線（ベクター）・元絵（ラスター、初期は非表示）の2レイヤーです。', 'Two layers, top to bottom: vector lines, then the original raster (initially hidden).')
        : t('上から、線（ベクター）・塗り（ベクター）・元絵（ラスター、初期は非表示）の3レイヤーです。', 'Three layers, top to bottom: vector lines, vector fills, then the original raster (initially hidden).');
      $('export-help').textContent = t('Inkscapeで、中心線を取れた線を曲げたり、途中の太さを変えたりできます。', 'In Inkscape, bend a fitted stroke or change its width at one point. ') + layers;
      return;
    }
    if (format === 'svg') {
      $('export-help').textContent = mode === 'ink'
        ? t('線の太細を輪郭として保存します。形を直すときは輪郭の点を動かします。', 'Preserves thick and thin lines as outlines. Move outline nodes to edit their shape.')
        : t('選んだ配色と線の太細を、塗りと輪郭のパスで保存します。', 'Saves the selected colors and the thick and thin parts of each line as filled paths.');
      return;
    }
    $('export-help').textContent = mode === 'source'
      ? t('元絵は PNG で保存できます。')
      : format === 'png'
        ? t('完成画像を1枚のPNGとして保存します。', 'Saves the finished image as a single PNG.')
        : mode === 'ink' && panelHasColor(panel)
          ? t('座標JSONは配色 A または B の画像から保存できます。')
          : '';
  }

  function dimensions(width, height) {
    return width + ' × ' + height + ' px';
  }

  function showSplit() {
    const {panel,split}=exportSelection;
    const {width,height}=panel;
    const field=$('split-plane'), solo=Number(field.value||-1);
    field.replaceChildren(new Option(t('合成結果','Composite'),'-1'));
    for(const layer of split.layers) if(layer.id) {
      field.add(new Option(t(layer.label,layer.name)+' · '+traceCount.format(split.stats.counts[layer.id])+' px',String(layer.id)));
    }
    field.value=String(solo);
    const data=solo===-1?split.flat:window.NazoriSeparation.render(width,height,split.layers,solo);
    const view=canvas(width,height);
    pixels(view.getContext('2d'),view,data);
    view.setAttribute('aria-label',field.selectedOptions[0].text);
    setExportPreview(view);
    const {width:penWidth,corrections,repaired,changed}=split.stats;
    $('split-stats').textContent=t('プレビューの推定線幅 '+penWidth+' px。切れ目補正 '+corrections+' px、色の復元 '+repaired+' px、再合成後の差（8階調超） '+changed+' px。',
      'Preview width '+penWidth+' px · gaps '+corrections+' px · color restored '+repaired+' px · composite difference over 8 levels '+changed+' px.');
    syncOrganizeControls();
  }

  $('split-plane').onchange=showSplit;
  $('export-organize').onchange = () => {
    try { localStorage.setItem(organizeStorageKey, $('export-organize').value); } catch { /* private browsing */ }
    writeMessage('export-status', '');
    syncOrganizeControls();
  };
  $('panel-undo').onclick = () => {
    if (!exportSelection || savingExport || !exportSelection.panel.panelHistory?.length) return;
    exportSelection.panel.panelRegions = exportSelection.panel.panelHistory.pop();
    writeMessage('export-status', '');
    syncOrganizeControls();
  };
  $('panel-clear').onclick = () => {
    if (!exportSelection || savingExport || !(exportSelection.panel.panelRegions?.length)) return;
    pushPanelHistory(exportSelection.panel);
    exportSelection.panel.panelRegions = [];
    writeMessage('export-status', '');
    syncOrganizeControls();
  };
  $('separate').onchange=async ()=>{
    const target=exportSelection, {panel,mode,variant}=target;
    const field=$('export-type'), active=$('separate').checked;
    const formats=active?['svg','layered-svg','psd','vector-psd',...(clipEnabled?['clip']:[])]:target.formats;
    const previous=field.value;
    for(const option of field.options) option.hidden=option.disabled=!formats.includes(option.value);
    field.value=formats.includes(previous)?previous:active?'layered-svg':'png';
    $('split-detail').hidden=!active;
    writeMessage('export-status','');
    if(!active) {
      $('split-plane').disabled=false;
      setExportPreview(output(panel,mode));
      renderExportLabels();
      return;
    }
    if(target.split) {
      $('split-plane').disabled=false;
      renderExportLabels();
      return;
    }
    if(target.splitPromise) {
      $('export').disabled=$('split-plane').disabled=true;
      renderExportLabels();
      return;
    }
    const abortController=new AbortController();
    target.splitAbort=abortController;
    const job=originalExport(panel,mode,'preview',variant,true,true,null,abortController.signal);
    target.splitPromise=job;
    $('split-stats').textContent=t('原稿を解析中…','Analyzing the source…');
    $('export').disabled=$('split-plane').disabled=true;
    renderExportLabels();
    try {
      const split=await job;
      if(exportSelection===target && target.splitPromise===job) {
        target.split=split;
        target.splitPromise=null;
        target.splitAbort=null;
        $('split-plane').disabled=false;
        if($('separate').checked) showSplit();
        else syncOrganizeControls();
      }
    } catch(error) {
      if(exportSelection===target && target.splitPromise===job) {
        target.splitPromise=null;
        target.splitAbort=null;
        $('split-plane').disabled=false;
        if(error?.name!=='AbortError' && $('separate').checked) {
          $('separate').checked=false;
          $('separate').onchange();
          const [ja, en] = formatExportError(error?.message, exportErrorContext(panel, field.value, true, false));
          writeMessage('export-status', ja, en);
        } else {
          syncOrganizeControls();
        }
      }
    }
  };

  function originalExport(panel, mode, type, variant, separate=false, preview=false, organization=null, signal=null) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
      const worker = new Worker(workerUrl);
      let settled = false;
      const onAbort = () => finish(reject, new DOMException('Aborted', 'AbortError'));
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onAbort);
        worker.terminate();
        callback(value);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const timeout = setTimeout(() => finish(reject, new Error('保存が時間内に終わりませんでした。プレビュー寸法でお試しください。')), clipEnabled ? 180000 : 120000);
      worker.onmessage = ({ data }) => data.result ? finish(resolve, data.result) : data.blob
        ? finish(resolve, data.blob)
        : finish(reject, new Error(data.error || '元寸で保存できませんでした。'));
      worker.onerror = () => finish(reject, new Error('元寸で保存できませんでした。プレビュー寸法で保存できます。'));
      worker.onmessageerror = worker.onerror;
      try {
        const { width, height, markers, barriers, sourceRoles, palette: sourcePalette,
          originalFile, originalWidth, originalHeight } = panel;
        worker.postMessage({ precision: clipEnabled, separate, preview:preview?{width,height,rgba:panel.rgba,sourceRgba:panel.sourceRgba,sourcePng:panel.sourcePng}:null,
          file: preview?null:originalFile, originalWidth:preview?width:originalWidth,originalHeight:preview?height:originalHeight,
          panel: { width, height, markers, barriers, sourceRoles, palette: sourcePalette },
          roles: panelRoles(panel), threshold: state.threshold, pen: state.pen, strength: state.strength,
          mode, type, variant, organization });
      } catch (error) {
        finish(reject, error);
      }
    });
  }

  function clearExport() {
    if (exportSelection?.splitAbort) exportSelection.splitAbort.abort();
    exportSelection = null;
    panelDrag = null;
    $('export-image').replaceChildren();
  }

  function closeExport() {
    const opener = exportSelection?.opener;
    clearExport();
    render();
    if (!opener) return;
    // Re-rendered canvases and thumbnails replace the old controls.
    $('view').querySelector('[data-export-key="' + opener.dataset.exportKey + '"]')?.focus();
  }

  function clipPreviewPayload({ panel, mode, variant }, organization) {
    const model = geometry(panel);
    const colorMode = mode === 'ink' ? variant : mode;
    const roles = colorMode === 'ink' ? [] : panelRoles(panel).map(role => ({ ...role, hex: role[colorMode] }));
    const layers = E.makeLayers(styled(model), model.layout, assignedColors(panel, model.layout), roles, 240 * 1024 * 1024 - panel.rgba.byteLength);
    return E.clipPayload(panel, layers, mode === 'ink', organization);
  }

  function exportErrorContext(panel, type, separate, original) {
    const canSwitchToPreview = Boolean(original && panel?.originalFile);
    const organizeMode = supportsOrganize(type, separate) ? $('export-organize').value : null;
    return { canSwitchToPreview, organizeMode, type, separate };
  }

  function joinChoices(items, ja) {
    if (!items.length) return '';
    if (ja) return items.length === 1 ? items[0] : items.slice(0, -1).join('・') + 'または' + items.at(-1);
    if (items.length === 1) return items[0];
    if (items.length === 2) return items[0] + ' or ' + items[1];
    return items.slice(0, -1).join(', ') + ', or ' + items.at(-1);
  }

  function formatExportError(rawMessage, ctx = {}) {
    const message = String(rawMessage || '');
    const { canSwitchToPreview = false, organizeMode = null, type = '', separate = false } = ctx;
    const altJa = [];
    const altEn = [];
    if (canSwitchToPreview) {
      altJa.push('「プレビュー寸法」');
      altEn.push('Preview size');
    }
    if (organizeMode === 'panels') {
      altJa.push('「素材別フォルダー」');
      altEn.push('Material folders');
    }
    if (organizeMode && organizeMode !== 'legacy') {
      altJa.push('「フォルダー分けなし」');
      altEn.push('No folders');
    }
    if (type === 'vector-psd') {
      altJa.push('「PSD（ラスターのペン線）」');
      altEn.push('PSD (raster ink)');
    }

    const panelTrimJa = organizeMode === 'panels' ? 'コマ別のまま保存するには、コマ数を減らすか、コマ枠を広げて余白を減らしてください。' : '';
    const panelTrimEn = organizeMode === 'panels' ? ', or reduce panels / widen panel boxes to reduce margins.' : '.';
    const pickText = (jaHead, enHead, { includePanels = true, fallbackSmall = false } = {}) => {
      const jaList = [...altJa];
      const enList = [...altEn];
      if (!jaList.length || (fallbackSmall && !canSwitchToPreview && organizeMode !== 'panels')) {
        jaList.push('小さい画像');
        enList.push('a smaller image');
      }

      const tailEn = includePanels ? panelTrimEn : '.';
      return [
        jaHead + joinChoices(jaList, true) + 'を選んでください。' + (includePanels ? panelTrimJa : ''),
        enHead + 'Choose ' + joinChoices(enList, false) + tailEn,
      ];
    };

    if (message.includes('保存レイヤーの容量上限')) {
      return pickText('保存レイヤーの容量上限（240 MiB）を超えました。', 'Saved layer data exceeds the 240 MiB limit. ', { fallbackSmall: true });
    }
    if (message.includes('レイヤー数が上限')) {
      const countMatch = message.match(/（(\d+)）/);
      const suffixJa = countMatch ? '（' + countMatch[1] + '）' : '';
      const suffixEn = countMatch ? ' (' + countMatch[1] + ')' : '';
      return pickText('レイヤー数が上限' + suffixJa + 'を超えました。', 'Layer count exceeds the limit' + suffixEn + '. ', { fallbackSmall: true });
    }
    if (message.includes('CLIP保存のレイヤー容量上限')) {
      return pickText('CLIP保存のレイヤー容量上限を超えています。', 'CLIP layer capacity exceeds the limit. ', { fallbackSmall: true });
    }
    if (message.includes('CLIP保存が時間内') || message.includes('CLIP export timed out')) {
      return pickText('CLIP保存が時間内（120秒）に終わりませんでした。', 'CLIP export timed out (120s). ', { fallbackSmall: true });
    }
    if (message.includes('CLIP保存の容量上限') || message.includes('Use Preview size for CLIP export')) {
      return canSwitchToPreview
        ? ['CLIP保存の容量上限を超えました。「プレビュー寸法」か小さい画像を選んでください。', 'This CLIP exceeds the size limit. Choose Preview size or use a smaller image.']
        : ['CLIP保存の容量上限を超えました。小さい画像を選ぶか、PSDなど別の保存形式でお試しください。', 'This CLIP exceeds the size limit. Use a smaller image or try another format such as PSD.'];
    }
    if (message.includes('線が複雑すぎ') || message.includes('Ink too complex') || message.includes('線が複雑なため')) {
      return canSwitchToPreview
        ? ['線が複雑なため、「プレビュー寸法」でお試しください。', 'The ink is too complex. Try Preview size.']
        : type === 'vector-psd' || type === 'layered-svg'
          ? ['線が複雑なため処理上限を超えました。「PSD（ラスターのペン線）」や「PNG」、または小さい画像でお試しください。', 'The ink exceeds the complexity limit. Try PSD (raster ink), PNG, or a smaller image.']
          : ['線が複雑なため処理上限を超えました。小さい画像や「PNG」でお試しください。', 'The ink exceeds the complexity limit. Try a smaller image or PNG.'];
    }
    if (message.includes('塗り分けが複雑なため')) {
      return canSwitchToPreview
        ? ['塗り分けが複雑なため、「プレビュー寸法」で保存してください。', 'The color regions are too complex. Save at preview size.']
        : ['塗り分けが複雑で上限を超えました。「PSD（ラスターのペン線）」や「PNG」、または「元絵をレイヤー分解」でお試しください。', 'The color regions exceed the processing limit. Try PSD (raster ink), PNG, or Separate source layers.'];
    }
    if (message.includes('輪郭が複雑なため')) {
      return canSwitchToPreview
        ? ['輪郭が複雑なため、「プレビュー寸法」で保存してください。', 'The contours are too complex. Save at preview size.']
        : ['輪郭が複雑で上限を超えました。「PSD（ラスターのペン線）」や「PNG」、または小さい画像でお試しください。', 'The contours exceed the processing limit. Try PSD (raster ink), PNG, or a smaller image.'];
    }
    if (message.includes('別の線を解析中です。')) {
      return ['別の線を解析中です。終了後にもう一度保存してください。', 'Another export is in progress. Wait for it to finish and save again.'];
    }
    if (message.includes('起動バッチから再起動してください。')) {
      return ['start_nazori.bat から起動し直してください。', 'Restart the app with start_nazori.bat.'];
    }
    if (message.includes('線の解析に失敗しました。')) {
      return ['線の解析に失敗しました。', 'Stroke fitting failed.'];
    }
    if (message.includes('色レイヤーが大きいため')) {
      if (!canSwitchToPreview && (type === 'clip' || type === 'vector-psd')) {
        return ['色レイヤーが容量上限を超えました。「PSD（ラスターのペン線）」か、より小さい画像でお試しください。',
          'The color layers exceed the size limit. Try PSD (raster ink) or a smaller image.'];
      }
      return canSwitchToPreview
        ? ['色レイヤーが大きいため、「プレビュー寸法」で保存してください。', 'The color layers are too large. Save at preview size.']
        : ['色レイヤーが容量上限を超えました。「PNG」または小さい画像でお試しください。', 'The color layers exceed the size limit. Try PNG or a smaller image.'];
    }
    if (message.includes('分解レイヤーの容量上限')) {
      return canSwitchToPreview
        ? ['分解レイヤーの容量上限を超えました。「プレビュー寸法」を選んでください。', 'Separated layers exceed the size limit. Choose Preview size.']
        : ['分解レイヤーの容量上限を超えました。小さい画像でお試しください。', 'Separated layers exceed the size limit. Try a smaller image.'];
    }
    if (message.includes('線の解析が時間内') || message.includes('Stroke fitting timed out')) {
      return canSwitchToPreview
        ? ['線の解析が時間内に終わりませんでした。「プレビュー寸法」でお試しください。', 'Stroke fitting timed out. Try Preview size.']
        : ['線の解析が時間内に終わりませんでした。「PSD（ラスターのペン線）」や「PNG」、または小さい画像でお試しください。', 'Stroke fitting timed out. Try PSD (raster ink), PNG, or a smaller image.'];
    }
    if (message.includes('保存が時間内に終わりませんでした')) {
      return canSwitchToPreview
        ? ['保存が時間内に終わりませんでした。「プレビュー寸法」でお試しください。', 'Export timed out. Try Preview size.']
        : pickText('保存が時間内に終わりませんでした。', 'Export timed out. ', { fallbackSmall: true });
    }
    if (message.includes('容量上限です。プレビュー寸法')) {
      return canSwitchToPreview
        ? ['容量上限です。「プレビュー寸法」を選んでください。', 'Size limit exceeded. Choose Preview size.']
        : ['容量上限です。「PSD（ラスターのペン線）」や「PNG」、または小さい画像でお試しください。', 'Size limit exceeded. Try PSD (raster ink), PNG, or a smaller image.'];
    }
    if (message.includes('元寸で保存できませんでした')) {
      return canSwitchToPreview
        ? ['元寸で保存できませんでした。「プレビュー寸法」で保存できます。', 'Could not save at original size. You can save at preview size.']
        : ['保存できませんでした。別の保存形式や小さい画像でお試しください。', 'Could not save the file. Try another format or a smaller image.'];
    }
    if (message) return [message, undefined];
    return canSwitchToPreview
      ? ['元寸で保存できませんでした。「プレビュー寸法」で保存できます。', 'Could not save at original size. You can save at preview size.']
      : ['ファイルを作成できませんでした。もう一度お試しください。', 'Could not create the file. Try again.'];
  }

  async function saveClip(payload, filename) {
    if (payload.size > 128 * 1024 * 1024) throw new Error('CLIP保存の容量上限を超えました。プレビュー寸法か小さい画像を選んでください。');
    let response;
    try {
      response = await fetch('/clip-export', { method: 'POST', body: payload, signal: AbortSignal.timeout(135000) });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new Error('CLIP保存が時間内（120秒）に終わりませんでした。プレビュー寸法を選ぶか、コマ数を減らす、または「素材別フォルダー」「フォルダー分けなし」でお試しください。');
      }
      throw error;
    }
    if (!response.ok) {
      const code = await response.text();
      const errors = {
        'clip-setup': 'CLIP保存の準備が必要です。起動ウィンドウを閉じ、インターネットに接続した状態で start_nazori.bat をダブルクリックしてください。',
        'clip-size': 'CLIP保存の容量上限を超えました。プレビュー寸法か小さい画像を選んでください。',
        'clip-capacity': 'CLIP保存のレイヤー容量上限を超えています。プレビュー寸法を選ぶか、コマ数や色数を減らす、または「素材別フォルダー」「フォルダー分けなし」を選んでください。',
        'clip-timeout': 'CLIP保存が時間内（120秒）に終わりませんでした。プレビュー寸法を選ぶか、コマ数を減らす、または「素材別フォルダー」「フォルダー分けなし」でお試しください。',
        'clip-complex': '線が複雑すぎるため、プレビュー寸法でお試しください。',
        'clip-layers': 'レイヤー数が上限を超えています。コマ数や色数を減らすか、「素材別フォルダー」「フォルダー分けなし」を選んでください。',
        'clip-panels': 'コマ範囲の設定を確認してください。',
        'clip-busy': '別のCLIPを保存中です。終了後にもう一度お試しください。',
      };
      throw new Error(errors[code] ?? 'CLIPを作成できませんでした。');
    }
    downloadExport(await response.blob(), filename);
  }

  function vectorPsdSuffix(panel, mode) {
    return rasterPsdSuffix(panel, mode) + '-vector-pen';
  }

  function rasterPsdSuffix(panel, mode) {
    return mode === 'b' ? '-b' : mode === 'ink' && panelHasColor(panel) ? '-ink' : '';
  }

  function savePsd({ panel, mode, variant }, vector, organization) {
    const model = geometry(panel);
    const pen = styled(model);
    const assignments = assignedColors(panel, model.layout);
    const colors = mode === 'ink' ? {} : palette(panel, mode);
    const colorMode = mode === 'ink' && !vector ? variant : mode;
    const roles = colorMode === 'ink' ? [] : panelRoles(panel).map(role => ({ ...role, hex: role[colorMode] }));
    const base = E.makeLayers(pen, model.layout, assignments, roles);
    const rendered = E.paint(pen, model.layout, assignments, colors);
    const { stack, flat, activeLayer } = vector
      ? E.makeVectorPsd(panel, base, rendered,
        E.vectorContours(pen, 192), organization, pen, 192)
      : { stack: E.rasterPsdLayers(base, mode === 'ink', organization), flat: rendered };
    const layers = window.KomaPSD(panel, stack, flat, activeLayer);
    const suffix = vector ? vectorPsdSuffix(panel, mode) : rasterPsdSuffix(panel, mode);
    downloadExport(new Blob(layers, { type: 'image/vnd.adobe.photoshop' }), panel.name + suffix + '.psd');
  }

  function saveVector(format, panel, mode, organization) {
    const model = geometry(panel);
    const { width, height } = panel;
    const pen = styled(model);
    // The interchange path uses the visible pen silhouette at half opacity.
    const layered = format === 'layered-svg';
    const contours = format !== 'json' ? [] : state.pen === 'original' ? model.contours : E.traceInk(pen, 192);
    if (format === 'svg' || layered) {
      const assignments = assignedColors(panel, model.layout);
      const roles = mode === 'ink' ? [] : panelRoles(panel).map(role => ({ ...role, hex: role[mode] }));
      const layers = E.makeLayers(pen, model.layout, assignments, roles);
      const xml = layered
        ? window.NazoriSvg.makeLayeredSvg(E, state.pen === 'original' ? panel : pen,
          state.pen === 'original' ? state.threshold : 192, layers, output(panel, 'source').toDataURL('image/png'), mode !== 'ink', Infinity, null, organization)
        : E.makeSvg(panel, E.vectorContours(pen, 192), layers);
      const suffix = mode === 'b' ? '-b' : mode === 'ink' && panelHasColor(panel) ? '-ink' : '';
      downloadExport(new Blob([xml], { type: 'image/svg+xml' }), panel.name + suffix + (layered ? '-layers' : '') + '.svg');
    } else {
      const data = { format: 'nazori-coordinates/1', units: 'px', origin: 'top-left', width, height, pen: state.pen,
        strength: state.strength,
        inkContours: contours.map(({ points }) => ({ closed: true, points })),
        replayContours: [...model.contours].sort((a, b) => b.length - a.length)
          .map(({ points, length }) => ({ closed: true, length, points })),
        marks: panel.markers, sourceRoles: panel.sourceRoles, colorGroups: panelRoles(panel), separators: panel.barriers };
      downloadExport(new Blob([JSON.stringify(data)], { type: 'application/json' }), panel.name + '-coordinates.json');
    }
  }

  function downloadExport(blob, name) {
    download(blob, name);
    downloadMessage('export-status', name);
  }

  function openReplay({ returnToComparison = false } = {}) {
    if (replay) closeReplay();
    const panel = state.panels[selection.index];
    const model = geometry(panel);
    const { contours, layout } = model;
    const rebuilt = styled(model);
    const assignments = assignedColors(panel, layout);
    const swatches = palette(panel, selection.variant);
    const colors = E.paint(rebuilt, layout, assignments, swatches);
    const raw = panel.rgba;
    const inkPixels = rebuilt.ink;
    const { timing, jobs } = paintPlan(layout, assignments, swatches);
    const paths = [...contours].sort((a, b) => b.length - a.length);
    const total = paths.reduce((sum, shape) => sum + E.traceWeight(shape.length), 0);
    const distance = paths.reduce((sum, shape) => sum + shape.length, 0);
    const pointCount = paths.reduce((sum, shape) => sum + shape.points.length, 0);
    const extraTime = Math.min(9000, Math.max(0, (distance - 85000) / 27));
    const inkTimeline = E.inkTimeline(rebuilt, paths, total);
    const image = $('movie');
    image.width = panel.width;
    image.height = panel.height;
    replay = { panel, paths, total, colors, raw, inkPixels, inkTimeline, timing, jobs, returnToComparison, distance, pointCount,
      colorStart: jobs.length ? .67 : 1, duration: (jobs.length ? duration : 11100) + extraTime,
      ctx: image.getContext('2d'), frame: new ImageData(panel.width, panel.height), position: 0, running: false };
    $('replay').hidden = false;
    renderScreen();
    updateSourceKind();
    drawReplay(0);
    resumeReplay();
  }

  function paintPlan(layout, assignments, colors) {
    const { width, height, labels, regions } = layout;
    const timing = new Float32Array(labels.length).fill(Infinity);
    const jobs = [];
    const byRole = new Map();
    const byRegion = new Int16Array(regions.length + 1).fill(-1);
    for (const region of regions) {
      const role = assignments.get(region.id);
      if (!Object.hasOwn(colors, role)) continue;
      let i = byRole.get(role);
      if (i === undefined) {
        i = jobs.length;
        byRole.set(role, i);
        jobs.push({ ...region, size: 0, samples: [], color: colors[role] });
      }
      const job = jobs[i];
      job.size += region.size;
      job.xMin = Math.min(job.xMin, region.xMin);
      job.yMin = Math.min(job.yMin, region.yMin);
      job.xMax = Math.max(job.xMax, region.xMax);
      job.yMax = Math.max(job.yMax, region.yMax);
      byRegion[region.id] = i;
    }
    const total = jobs.reduce((sum, job) => sum + Math.sqrt(job.size), 0);
    let start = 0;
    for (const job of jobs) {
      job.start = start;
      job.length = Math.sqrt(job.size) / total;
      start += job.length;
    }
    for (let i = 0; i < labels.length; i++) {
      const job = jobs[byRegion[labels[i]]];
      if (!job) continue;
      const x = i % width, y = Math.floor(i / width);
      const xPortion = (x - job.xMin) / Math.max(1, job.xMax - job.xMin);
      const band = Math.min(4, Math.floor((y - job.yMin) * 5 / (job.yMax - job.yMin + 1)));
      const scan = (band + (band % 2 === 0 ? xPortion : 1 - xPortion)) / 5;
      timing[i] = job.start + job.length * scan;
      const step = Math.min(24, Math.floor(25 * scan));
      const targetY = job.yMin + (band + .5) * (job.yMax - job.yMin + 1) / 5;
      if (!job.samples[step] || Math.abs(y - targetY) < Math.abs(job.samples[step][1] - targetY)) {
        job.samples[step] = [x, y, band % 2 ? -1 : 1];
      }
    }
    return { timing, jobs };
  }

  function drawPerimeters(model, progress, monitor) {
    const { ctx, paths, panel, total } = model;
    let remaining = progress * total;
    let pointer;
    let passedPoints = 0, passedDistance = 0, active;
    ctx.beginPath();
    for (let index = 0; index < paths.length; index++) {
      const { points, length } = paths[index];
      const [x, y] = points[0];
      const weight = E.traceWeight(length);
      const covered = length * Math.min(1, remaining / weight);
      let distance = covered;
      let segmentIndex = 0, segmentPortion = 0;
      ctx.moveTo(x, y);
      pointer = [x, y, 0];
      for (let j = 0; j < points.length && distance > 0; j++) {
        const [x1, y1] = points[j];
        const [x2, y2] = points[(j + 1) % points.length];
        const segment = Math.abs(x2 - x1) + Math.abs(y2 - y1);
        const part = Math.min(1, distance / segment);
        segmentIndex = j;
        segmentPortion = part;
        pointer = [x1 + (x2 - x1) * part, y1 + (y2 - y1) * part, Math.atan2(y2 - y1, x2 - x1)];
        ctx.lineTo(pointer[0], pointer[1]);
        distance -= segment;
      }
      remaining -= weight;
      if (remaining <= 0 || index === paths.length - 1) {
        if (monitor) {
          const [x1, y1] = points[segmentIndex];
          const [x2, y2] = points[(segmentIndex + 1) % points.length];
          const dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1);
          const span = Math.abs(x2 - x1) + Math.abs(y2 - y1);
          const offset = Math.min(span - 1, Math.floor(span * segmentPortion)) + .5;
          const reached = Math.min(points.length, segmentIndex + (segmentPortion === 1 ? 2 : 1));
          active = { pointer, points, reached, stroke: index + 1, pointCount: passedPoints + reached,
            distance: passedDistance + covered, angle: Math.atan2(dy, dx),
            width: E.inkCrossSection({ width: panel.width, height: panel.height, ink: model.inkPixels },
              x1 + dx * offset, y1 + dy * offset, dx, dy) };
        }
        break;
      }
      if (monitor) {
        passedPoints += points.length;
        passedDistance += length;
      }
    }
    ctx.strokeStyle = '#8e4777';
    ctx.lineWidth = Math.max(1, panel.width / 430);
    ctx.stroke();
    return { pointer, active };
  }

  function updateTraceState(model) {
    if (traceMonitor.hidden) return;
    const painting = model.jobs.length > 0 && model.position >= model.colorStart;
    const tracing = model.position < model.colorStart * .95 && model.paths.length > 0;
    const active = tracing || (painting && model.position < 1);
    const live = active && model.running;
    traceMonitor.toggleAttribute('data-painting', painting);
    traceMonitor.toggleAttribute('data-live', live);
    const text = t(live ? (painting ? '彩色中' : 'トレス中') : active ? '一時停止'
      : painting || model.paths.length ? (painting ? '彩色完了' : 'トレス完了') : '輪郭なし');
    const title = t(painting ? '彩色モニター' : 'トレスモニター');
    if ($('trace-monitor-title').textContent !== title) {
      $('trace-monitor-title').textContent = title;
      traceZoom.canvas.setAttribute('aria-label', t(painting ? '現在の彩色位置の拡大' : '現在のトレス位置の拡大'));
    }
    if ($('trace-monitor-state').textContent !== text) $('trace-monitor-state').textContent = text;
  }

  function updateTraceMonitor(model, progress, active) {
    updateTraceState(model);
    const finished = progress >= 1;
    const percent = model.paths.length ? Math.min(100, progress * 100) : 0;
    const format = value => traceCount.format(value);
    const values = {
      stroke: format(active?.stroke ?? (finished ? model.paths.length : 0)),
      strokeTotal: t('全 ' + format(model.paths.length) + ' 筆', 'of ' + format(model.paths.length)),
      points: format(active?.pointCount ?? (finished ? model.pointCount : 0)),
      pointTotal: t('全 ' + format(model.pointCount) + ' 点', 'of ' + format(model.pointCount)),
      width: active?.width ? format(active.width) + ' px' : '—',
      strokePoints: active ? format(active.reached) + ' / ' + format(active.points.length) : '—',
      x: active ? active.pointer[0].toFixed(1) : '—',
      y: active ? active.pointer[1].toFixed(1) : '—',
      distance: format(Math.round(active?.distance ?? (finished ? model.distance : 0))) + ' px',
      angle: active ? Math.round(active.angle * 180 / Math.PI) + '°' : '—',
    };
    updateMonitorValues(percent, values);
    drawMonitorZoom(model, active?.pointer, active);
  }

  function updatePaintMonitor(model, progress, jobIndex, pointer) {
    updateTraceState(model);
    const job = model.jobs[jobIndex];
    const percent = Math.min(100, progress * 100);
    const color = job?.color;
    const chip = $('trace-color-chip');
    if (color) chip.style.backgroundColor = color;
    chip.hidden = !color;
    updateMonitorValues(percent, {
      paintStep: traceCount.format(job ? jobIndex + 1 : model.jobs.length),
      paintTotal: t('全 ' + traceCount.format(model.jobs.length) + ' 工程', 'of ' + traceCount.format(model.jobs.length)),
      paintColor: color?.toUpperCase() ?? '—',
      paintPixels: job ? traceCount.format(job.size) + ' px' : '—',
      paintStepProgress: job ? (100 * (progress - job.start) / job.length).toFixed(1) + '%' : '—',
      x: pointer ? pointer[0].toFixed(1) : '—',
      y: pointer ? pointer[1].toFixed(1) : '—',
    });
    drawMonitorZoom(model, pointer);
  }

  function updateMonitorValues(percent, values) {
    values.progress = percent.toFixed(1) + '%';
    for (const [name, value] of Object.entries(values)) {
      const element = traceValues[name];
      if (element.textContent !== value) element.textContent = value;
    }
    $('trace-progress').value = percent;
  }

  function drawMonitorZoom(model, pointer, trace) {
    const hint = $('trace-zoom-hint');
    const { width, height } = traceZoom.canvas;
    if (!pointer) {
      if (hint.hidden) traceZoom.clearRect(0, 0, width, height);
      hint.hidden = false;
      return;
    }
    hint.hidden = true;
    const [x, y] = pointer;
    const scale = 4;
    const centerX = width / 2, centerY = height / 2;
    traceZoom.clearRect(0, 0, width, height);
    traceZoom.imageSmoothingEnabled = false;
    traceZoom.drawImage(model.ctx.canvas, x - centerX / scale, y - centerY / scale,
      width / scale, height / scale, 0, 0, width, height);
    traceZoom.fillStyle = '#39839c';
    if (trace) {
      const start = Math.max(0, trace.reached - 6);
      for (let index = start; index < trace.reached; index++) {
        const [px, py] = trace.points[index];
        traceZoom.beginPath();
        traceZoom.arc(centerX + (px - x) * scale, centerY + (py - y) * scale, 2.3, 0, Math.PI * 2);
        traceZoom.fill();
      }
    }
    traceZoom.fillStyle = '#c75633';
    traceZoom.beginPath();
    traceZoom.arc(centerX, centerY, 3.8, 0, Math.PI * 2);
    traceZoom.fill();
  }

  function drawPointer(ctx, panel, [x, y, heading], color, brush) {
    const unit = Math.max(.85, Math.min(panel.width, panel.height) / 450);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(x > panel.width - 56 * unit ? -1 : 1, y < 50 * unit ? -1 : 1);
    ctx.rotate(-.69 + Math.sin(heading) * .28);
    ctx.scale(unit, unit);
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    if (brush) {
      ctx.rotate(heading < 0 ? .4 : 0);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#352137';
      const tuft = new Path2D('M0 0 Q5 -8 12 -7 L17 -4 L12 0 Q7 5 0 0 Z');
      ctx.fill(tuft);
      ctx.stroke(tuft);
      ctx.fillStyle = '#f0b275';
      ctx.strokeStyle = '#5f375b';
      const handle = new Path2D('M14 -7 L45 -6 Q51 -4 45 0 L14 1 Z');
      ctx.fill(handle);
      ctx.stroke(handle);
    } else {
      const head = new Path2D('M0 0 L9 -11 L18 -9 L18 1 L9 4 Z');
      const body = new Path2D('M17 -9 L48 -10 Q54 -8 54 -4 Q54 1 48 2 L17 1 Z');
      ctx.fillStyle = '#fff5d6';
      ctx.strokeStyle = '#4f2a4b';
      ctx.fill(head);
      ctx.stroke(head);
      ctx.fillStyle = '#5e3364';
      ctx.fill(body);
      ctx.stroke(body);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(12, -4);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawReplay(position, model = replay) {
    const { ctx, panel, frame, raw, inkPixels, inkTimeline, colors, timing, jobs, colorStart } = model;
    const visible = model === replay;
    const monitor = visible && !traceMonitor.hidden;
    model.position = position;
    if (visible) $('scrub').value = Math.round(position * 1000);
    if (position === 1) {
      if (visible) $('phase').textContent = t('仕上がり');
      if (monitor) {
        if (jobs.length) updatePaintMonitor(model, 1);
        else updateTraceMonitor(model, 1);
      }
      frame.data.set(colors);
      ctx.putImageData(frame, 0, 0);
      return;
    }
    const contourEnd = colorStart * .95;
    if (position < colorStart) {
      const progress = position / contourEnd;
      const guide = Math.max(0, (.19 * (1 - progress)) * 1.1);
      if (visible) $('phase').textContent = t('ペンでトレス');
      const d = frame.data;
      for (let i = 0; i < d.length; i += 4) {
        const k = i / 4;
        const opacity = Math.min(1, Math.max(0, (progress - inkTimeline[k]) / .019));
        const inkFactor = 1 - (1 - inkPixels[k] / 255) * opacity;
        for (let channel = 0; channel < 3; channel++) {
          d[i + channel] = (255 - (255 - raw[i + channel]) * guide * raw[i + 3] / 255) * inkFactor;
        }
        d[i + 3] = 255;
      }
      ctx.putImageData(frame, 0, 0);
      if (progress < 1) {
        ctx.globalAlpha = .56;
        const { pointer, active } = drawPerimeters(model, progress, monitor);
        ctx.globalAlpha = 1;
        if (monitor) updateTraceMonitor(model, progress, active);
        if (pointer) drawPointer(ctx, panel, pointer, '#2e2338', false);
      } else if (monitor) {
        updateTraceMonitor(model, 1);
      }
      return;
    }
    if (visible) $('phase').textContent = t('彩色');
    const colorTime = (position - colorStart) / (1 - colorStart);
    const d = frame.data;
    for (let i = 0; i < timing.length; i++) {
      const k = i * 4;
      const alpha = Math.min(1, Math.max(0, (colorTime - timing[i]) / .018));
      const base = inkPixels[i];
      d[k] = base + (colors[k] - base) * alpha;
      d[k + 1] = base + (colors[k + 1] - base) * alpha;
      d[k + 2] = base + (colors[k + 2] - base) * alpha;
      d[k + 3] = 255;
    }
    ctx.putImageData(frame, 0, 0);
    const jobIndex = jobs.findIndex(job => colorTime >= job.start && colorTime < job.start + job.length);
    const active = jobs[jobIndex];
    let sample;
    if (active) {
      let index = Math.min(24, Math.floor(25 * (colorTime - active.start) / active.length));
      while (index >= 0 && !active.samples[index]) index--;
      sample = index >= 0 ? active.samples[index] : active.samples.find(Boolean);
    }
    if (monitor) updatePaintMonitor(model, colorTime, jobIndex, sample);
    if (sample) drawPointer(ctx, panel, sample, active.color, true);
  }

  function resumeReplay() {
    if (replay.position === 1) drawReplay(0);
    const model = replay;
    model.running = true;
    updateTraceState(model);
    const cycle = model.duration / (multiplier('draw-speed') * multiplier('speed'));
    const start = performance.now() - model.position * cycle;
    renderReplayControls();
    function tick(now) {
      if (replay !== model || !model.running) return;
      const t = Math.min(1, (now - start) / cycle);
      drawReplay(t);
      if (t === 1) {
        if (model.returnToComparison) {
          closeReplay();
          report('トレスが完了しました。');
        } else {
          pauseReplay();
          report('工程の再生が終わりました。');
        }
      }
      else model.raf = requestAnimationFrame(tick);
    }
    model.raf = requestAnimationFrame(tick);
  }

  function pauseReplay() {
    if (!replay) return;
    cancelAnimationFrame(replay.raf);
    replay.running = false;
    updateTraceState(replay);
    renderReplayControls();
    updateSourceKind();
  }

  function closeReplay() {
    pauseReplay();
    replay = null;
    $('replay').hidden = true;
    renderReplayControls();
    if (state) {
      renderScreen();
      updateSourceKind();
    }
  }

  function renderReplayControls() {
    $('play').textContent = t(!replay ? '▶ 工程を再生' : replay.position === 1 ? '↶ 巻き戻す' : '▶ はじめから再生');
    if (!replay) return;
    $('replay-toggle').textContent = t(replay.running ? '一時停止'
      : replay.position === 1 ? '↶ 巻き戻す' : replay.position === 0 ? '再生' : '再開');
    $('trace-monitor-toggle').textContent = t(traceMonitor.hidden ? '計器を表示' : '計器を隠す');
  }

  function saveVideo() {
    if (!replay || recording) return;
    const format = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
      .find(type => window.MediaRecorder?.isTypeSupported(type));
    if (!format || !$('movie').captureStream) return report('このブラウザーはWebMの保存に対応していません。');
    pauseReplay();
    const { panel } = replay;
    const movie = canvas(panel.width, panel.height);
    const model = { ...replay, ctx: movie.getContext('2d'), frame: new ImageData(panel.width, panel.height) };
    const videoDuration = model.duration / multiplier('draw-speed');
    const stream = movie.captureStream(30);
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: format, videoBitsPerSecond: 3500000 });
    } catch {
      stream.getTracks().forEach(track => track.stop());
      return report('この画像サイズでは動画を保存できません。');
    }
    recording = true;
    $('save-video').disabled = true;
    $('save-video').textContent = t('動画を作成中');
    const chunks = [];
    let failed = false;
    let frameId;
    function finish() {
      if (!recording) return;
      recording = false;
      cancelAnimationFrame(frameId);
      stream.getTracks().forEach(track => track.stop());
      $('save-video').disabled = false;
      $('save-video').textContent = t('動画を保存');
      if (failed || !chunks.length) return report('動画を作成できませんでした。');
      download(new Blob(chunks, { type: 'video/webm' }), panel.name + '-工程.webm');
      report('工程動画のダウンロードを開始しました。');
    }
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => { failed = true; finish(); };
    recorder.onstop = finish;
    try {
      recorder.start();
    } catch {
      failed = true;
      finish();
      return;
    }
    const start = performance.now();
    function tick(now) {
      if (!recording) return;
      drawReplay(Math.min(1, (now - start) / videoDuration), model);
      if (now - start > videoDuration + 320) recorder.stop();
      else frameId = requestAnimationFrame(tick);
    }
    frameId = requestAnimationFrame(tick);
  }

  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    closeReplay();
    selection.view = button.dataset.view;
    render();
  }));
  $('work-screen').onclick = () => {
    if (replay) {
      closeReplay();
      return;
    }
    if (!exportSelection && selection.view !== 'works') return;
    if (selection.view === 'works') selection.view = defaultWorkView(state.panels[selection.index]);
    clearExport();
    render();
  };
  $('image-screen').onclick = () => {
    if (!exportSelection && selection.view === 'works') return;
    closeReplay();
    selection.view = 'works';
    clearExport();
    render();
  };
  function rewind() {
    pauseReplay();
    drawReplay(0);
    pauseReplay();
  }
  $('play').onclick = () => {
    if (!state.panels[selection.index].traced) return tracePanels();
    if (replay?.position === 1) rewind(); else openReplay();
  };
  $('replay-close').onclick = closeReplay;
  $('trace-monitor-toggle').onclick = event => {
    const open = traceMonitor.hidden;
    traceMonitor.hidden = !open;
    event.currentTarget.setAttribute('aria-expanded', String(open));
    renderReplayControls();
    if (open && !replay.running) drawReplay(replay.position);
  };
  function multiplier(id) { return Number($(id).value) / 100; }
  function updateSpeedLabel(id) {
    const rate = multiplier(id);
    $(id + '-value').textContent = t(rate + '倍', rate + '×');
  }
  function restoreSpeeds(preferences = {}) {
    for (const [id, name] of [['draw-speed', 'drawSpeed'], ['speed', 'playbackSpeed']]) {
      const value = preferences?.[name];
      $(id).value = Number.isInteger(value) && value >= 25 && value <= 250 ? value : 100;
      updateSpeedLabel(id);
    }
  }
  for (const id of ['draw-speed', 'speed']) $(id).oninput = () => {
    updateSpeedLabel(id);
    if (replay?.running) {
      pauseReplay();
      resumeReplay();
    }
  };
  $('save-video').onclick = saveVideo;
  $('replay-toggle').onclick = () => replay.running ? pauseReplay() : replay.position === 1 ? rewind() : resumeReplay();
  $('scrub').oninput = event => {
    pauseReplay();
    drawReplay(Number(event.target.value) / 1000);
    pauseReplay();
  };
  $('undo').onclick = () => {
    const prior = history.pop();
    if (!prior) return;
    future.push({ state, selection: { ...selection } });
    closeReplay();
    ({ state, selection } = prior);
    render();
    report('前の編集に戻しました。');
  };
  $('redo').onclick = () => {
    const next = future.pop();
    if (!next) return;
    history.push({ state, selection: { ...selection } });
    closeReplay();
    ({ state, selection } = next);
    render();
    report('取り消した編集をやり直しました。');
  };
  $('reset-demo').onclick = async () => {
    if (history.length && !window.confirm(t('今の編集を閉じて、作例に戻りますか？'))) return;
    closeReplay();
    try {
      await startDemo();
      setImportFeedback();
      report('トレス前の作例を開きました。');
    } catch { demoFailed(); }
  };
  $('highlight').onchange = () => render(false);
  $('palette-settings').ontoggle = () => {
    if (state && !replay && showsPalette() && $('highlight').checked) drawViews();
  };
  $('pen').onchange = event => {
    remember();
    closeReplay();
    state = { ...state, pen: event.target.value };
    selection.view = 'ink';
    render(false);
    report('ペンタッチを変更しました。');
  };
  $('strength').oninput = event => { $('strength-value').textContent = event.target.value + '%'; };
  $('strength').onchange = event => {
    remember();
    closeReplay();
    state = { ...state, strength: Number(event.target.value) };
    selection.view = 'ink';
    render(false);
  };
  for (const variant of ['a', 'b']) $('quick-' + variant).onclick = () => {
    closeReplay();
    selection.variant = variant;
    render(false);
  };
  $('trace').onclick = tracePanels;
  $('threshold').oninput = event => { $('threshold-value').textContent = event.target.value; };
  $('threshold').onchange = event => {
    remember();
    closeReplay();
    state = { ...state, threshold: Number(event.target.value) };
    render(false);
  };
  $('save-project').onclick = saveProject;
  $('open-project').onclick = () => $('project').click();
  $('project').onchange = () => readFiles($('project'), async ([file]) => {
    const project = await readProject(file);
    remember();
    closeReplay();
    clearExport();
    setImportFeedback();
    state = project;
    const preferences = state.preferences;
    const index = coordinate(preferences?.index, state.panels.length) ? preferences.index : 0;
    const role = preferences?.role ?? null;
    selection = { index, role, variant: preferences?.variant === 'b' ? 'b' : 'a',
      view: defaultWorkView(project.panels[index]) };
    restoreSpeeds(preferences);
    render();
    report(project.panels.length + '枚のプロジェクトを開きました。', 'Opened a project with ' + project.panels.length + ' image(s).');
  });
  $('import').onclick = () => $('images').click();
  $('replace').onclick = () => $('replacement').click();
  $('replacement').onchange = () => {
    const index = selection.index;
    const original = state.panels[index];
    return readFiles($('replacement'), async ([file]) => {
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, 120) || '原稿';
      const image = await bitmapToInk(file);
      if (state.panels[index] !== original) return report('原稿が切り替わりました。差し替える画像をもう一度選んでください。');
      closeReplay();
      remember();
      selection.view = 'ink';
      selection.index = index;
      const panels = state.panels.map((panel, i) => i === index ? { name, ...image, markers: [], barriers: [], traced: false } : panel);
      state = { ...state, panels, roles: referencedRoles(panels), demo: false };
      render();
      report('原稿を差し替えました。ペンと描画設定を引き継いでいます。');
    });
  };
  $('images').onchange = () => readFiles($('images'), async files => {
    const isDemo = state.demo;
    const current = isDemo ? [] : state.panels;
    if (current.length + files.length > limit) throw new Error('1プロジェクトに読み込める線画は8枚までです。');
    const panels = [];
    for (const file of files) {
      panels.push({ name: file.name.replace(/\.[^.]+$/, '').slice(0, 120) || '原稿',
        ...await bitmapToInk(file), markers: [], barriers: [], traced: false });
    }
    remember();
    closeReplay();
    clearExport();
    state = { ...state, name: isDemo ? '新しい原稿' : state.name, demo: false,
      roles: isDemo ? [] : state.roles, panels: [...current, ...panels] };
    selection.index = current.length;
    selection.view = 'ink';
    render();
    setImportFeedback();
    report(panels.length + '枚を読み込みました。「トレスする」で処理を開始します。',
      'Imported ' + panels.length + ' image(s). Select Trace to start.');
  });
  $('export').onclick = async () => {
    const target = exportSelection;
    if (!target || savingExport || savingProject || busy) return;
    const { panel, mode, variant } = target;
    const type = $('export-type').value;
    if ($('export-type').selectedOptions[0]?.disabled) return;
    const original = panel.originalFile && $('export-size').value === 'original';
    const separate=$('separate').checked;
    const targetWidth = original ? panel.originalWidth : panel.width;
    const targetHeight = original ? panel.originalHeight : panel.height;
    let organization;
    try {
      organization = currentOrganization(panel, targetWidth, targetHeight);
      if (organization?.mode === 'panels') O.buildPanelMap(organization.panels, targetWidth, targetHeight);
    } catch (error) {
      writeMessage('export-status', error.message || 'コマ範囲を確認してください。');
      return;
    }
    const precision = clipEnabled && ['svg', 'layered-svg', 'vector-psd'].includes(type);
    if (original || type === 'clip' || separate || precision) {
      savingExport = true;
      const locked = ['export','separate','split-plane', 'export-organize', 'panel-undo', 'panel-clear', 'export-type', 'export-size', 'close-export', 'import', 'open-project', 'save-project',
        'work-screen', 'image-screen'].map($);
      const previous = locked.map(input => input.disabled);
      locked.forEach(input => { input.disabled = true; });
      const [progressJa, progressEn] = precision
        ? ['中心線と線幅を解析中…', 'Fitting strokes and widths…']
        : type === 'clip'
          ? ['CLIPを書き出し中…', 'Writing CLIP…']
          : separate
            ? ['分解レイヤーを保存中…', 'Saving layers…']
            : ['元寸で処理中…', 'Processing at original size…'];
      writeMessage('export-status', progressJa, progressEn);
      try {
        if(separate) {
          const blob=await originalExport(panel,mode,type,variant,true,!original,organization);
          const extension=type==='layered-svg'?'svg':type==='vector-psd'?'psd':type;
          const name=panel.name+'-layers-'+type+(original?'-original':'')+'.'+extension;
          if(type==='clip') await saveClip(blob,name);
          else downloadExport(blob,name);
          return;
        }
        if (type === 'clip') {
          const payload = original ? await originalExport(panel, mode, type, variant, false, false, organization) : await clipPreviewPayload(target, organization);
          await saveClip(payload, panel.name + rasterPsdSuffix(panel, mode) + (original ? '-original' : '') + '.clip');
          return;
        }
        const blob = await originalExport(panel, mode, type, variant, false, !original, organization);
        const suffix = type === 'vector-psd' ? vectorPsdSuffix(panel, mode) : type === 'psd' ? rasterPsdSuffix(panel, mode)
          : type === 'png' ? '-' + mode : type === 'json' ? '-coordinates'
          : mode === 'b' ? '-b' : (type === 'svg' || type === 'layered-svg') && mode === 'ink' && panelHasColor(panel) ? '-ink' : '';
        const extension = type === 'layered-svg' ? 'svg' : type === 'vector-psd' ? 'psd' : type;
        downloadExport(blob, panel.name + suffix + (type === 'layered-svg' ? '-layers' : '') + (original ? '-original.' : '.') + extension);
      } catch (error) {
        const [ja, en] = formatExportError(error?.message, exportErrorContext(panel, type, separate, original));
        writeMessage('export-status', ja, en);
      } finally {
        savingExport = false;
        locked.forEach((input, i) => { input.disabled = previous[i]; });
        syncOrganizeControls();
      }
      return;
    }
    try {
      if (type === 'psd' || type === 'vector-psd') return savePsd(target, type === 'vector-psd', organization);
      if (type === 'svg' || type === 'layered-svg' || type === 'json') return saveVector(type, panel, mode, organization);
      output(panel, mode).toBlob(blob => {
        if (blob) {
          if (exportSelection === target) downloadExport(blob, panel.name + '-' + mode + '.png');
          else download(blob, panel.name + '-' + mode + '.png');
        } else if (exportSelection === target) {
          writeMessage('export-status', 'PNGを作成できませんでした。');
        }
      }, 'image/png');
    } catch (error) {
      const [ja, en] = formatExportError(error?.message, exportErrorContext(panel, type, separate, original));
      writeMessage('export-status', ja, en);
      console.error(error);
    }
  };
  $('export-type').onchange = () => {
    renderExportLabels();
    writeMessage('export-status', '');
  };
  $('close-export').onclick = closeExport;
  onLanguageChange(() => {
    if (state) render();
    if (exportSelection) renderExportLabels();
    renderReplayControls();
    if (replay) drawReplay(replay.position);
    $('save-video').textContent = t(recording ? '動画を作成中' : '動画を保存');
    for (const id of ['draw-speed', 'speed']) updateSpeedLabel(id);
    for (const [id, [japanese, english]] of messages) $(id).textContent = t(japanese, english);
  });
  const surfaces = [...document.querySelectorAll('header, main')];
  surfaces.forEach(element => { element.inert = true; });
  startDemo().catch(demoFailed).finally(() => surfaces.forEach(element => { element.inert = false; }));
})();
