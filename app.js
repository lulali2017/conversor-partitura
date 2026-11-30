import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // O cache é opcional: a conversão continua funcionando mesmo sem ele.
    });
  });
}

const $ = (selector) => document.querySelector(selector);
const ui = {
  pdfInput: $('#pdf-input'), xmlInput: $('#xml-input'), pdfPages: $('#pdf-pages'),
  convert: $('#convert'), correct: $('#correct'), download: $('#download'), clearAll: $('#clear-all'), status: $('#status'), score: $('#score'),
  batchConvert: $('#batch-convert'), batchInput: $('#batch-input'),
  batchQueue: $('#batch-queue'), batchFiles: $('#batch-files'),
  play: $('#play'), stop: $('#stop'),
  fingeringMode: $('#fingering-mode'), fingeringLabel: $('#fingering-label'),
  showTab: $('#show-tab'), schoolStamp: $('#school-stamp'), bibleMessage: $('#bible-message'), bibleText: $('#bible-text'), bibleReference: $('#bible-reference'),
  metroMode: $('#metro-mode'), metroBpm: $('#metro-bpm'), metroSound: $('#metro-sound'),
  metroPitch: $('#metro-pitch'), metroVolume: $('#metro-volume'), metroLight: $('#metro-light'),
  notesVolume: $('#notes-volume'),
  themeToggle: $('#theme-toggle'), zoomOut: $('#zoom-out'), zoomReset: $('#zoom-reset'), zoomIn: $('#zoom-in'),
  autoScroll: $('#auto-scroll'), scrollSpeed: $('#scroll-speed'), floatCollapse: $('#float-collapse'),
  metroStart: $('#metro-start'),
  metroPanel: $('#metronome-toolbar'), metroDrag: $('#metro-drag'),
  progressFloat: $('#progress-float'), progressMessage: $('#progress-message'),
  progressPercent: $('#progress-percent'), progressEta: $('#progress-eta'), progressBar: $('#progress-bar'),
  progressDrag: $('#progress-drag'),
  batchConfirmActions: $('#batch-confirm-actions'), batchStart: $('#batch-start'), batchCancel: $('#batch-cancel'),
  progressCloseActions: $('#progress-close-actions'), progressClose: $('#progress-close'),
  titleDialog: $('#title-dialog'), musicTitle: $('#music-title'), cancelTitle: $('#cancel-title'), confirmTitle: $('#confirm-title'),
  xmlDialog: $('#xml-dialog'), selectedNote: $('#selected-note'), noteStep: $('#note-step'),
  noteAlter: $('#note-alter'), noteOctave: $('#note-octave'), noteType: $('#note-type'),
  noteDown: $('#note-down'), noteUp: $('#note-up'),
  cancelCorrection: $('#cancel-correction'), applyCorrection: $('#apply-correction'),
  modelBase: $('#model-base'), segnetName: $('#segnet-name'), encoderName: $('#encoder-name'), decoderName: $('#decoder-name')
};

let pageCanvases = [];
let musicXml = '';
let alphaTabApi = null;
let segnetSession = null;
let encoderSession = null;
let staffContexts = [];
let decoderSession = null;
let homrVocabulary = null;
let decodedStaffs = [];
let metronomeTimer = null;
let metronomeBeat = 0;
let audioContext = null;
let isPlayerPlaying = false;
let scoreZoom = 100;
let scrollFrame = null;
let lastScrollTime = 0;
let metronomeManual = false;
let progressStartedAt = 0;
let progressHideTimer = null;
let loadedScore = null;
let scoreBaseTempo = 120;
let currentMusicTitle = 'Música sem título';
let titleDialogResolve = null;

const bibleMessages = [
  ['Confie no Senhor de todo o coração; Ele mostrará o caminho.', 'Provérbios 3:5–6'],
  ['Tudo tem o seu tempo e cada propósito tem a sua hora.', 'Eclesiastes 3:1'],
  ['O Senhor é minha força e meu cântico.', 'Salmos 118:14'],
  ['Que tudo o que respira louve ao Senhor.', 'Salmos 150:6'],
  ['A alegria do Senhor é a nossa força.', 'Neemias 8:10'],
  ['Entregue o seu caminho ao Senhor, confie nele e Ele agirá.', 'Salmos 37:5'],
  ['Façam tudo com amor.', '1 Coríntios 16:14'],
  ['A fé torna possível caminhar mesmo sem enxergar todo o caminho.', 'Hebreus 11:1'],
  ['O amor é paciente, bondoso e perseverante.', '1 Coríntios 13:4–7'],
  ['Deus é nosso refúgio e fortaleza, auxílio sempre presente.', 'Salmos 46:1']
];
let bibleMessageIndex = Math.floor(Math.random() * bibleMessages.length);

function showNextBibleMessage(first = false) {
  if (!first) bibleMessageIndex = (bibleMessageIndex + 1) % bibleMessages.length;
  ui.bibleMessage.classList.add('changing');
  window.setTimeout(() => {
    [ui.bibleText.textContent, ui.bibleReference.textContent] = bibleMessages[bibleMessageIndex];
    ui.bibleMessage.classList.remove('changing');
  }, first ? 0 : 350);
}
let metronomeBeatsPerBar = 4;
let lastScoreBeatKey = '';
let correctionMode = false;
let correctionDocument = null;
let correctionNote = null;
let pendingBatchFiles = [];
let activeBatchFile = null;
let pendingBatchDirectory = null;
let batchRunning = false;
let batchCancellationRequested = false;

function updateBatchQueue() {
  ui.batchQueue.hidden = pendingBatchFiles.length === 0;
  ui.batchFiles.replaceChildren(...pendingBatchFiles.map((file) => {
    const row = document.createElement('div');
    row.className = 'batch-file';
    const name = document.createElement('span');
    name.textContent = file.name;
    const state = document.createElement('em');
    state.textContent = file === activeBatchFile ? 'Convertendo…' : 'Aguardando';
    row.append(name, state);
    return row;
  }));
  const title = ui.batchConvert.querySelector('strong');
  const subtitle = ui.batchConvert.querySelectorAll('span span')[0];
  if (pendingBatchFiles.length) {
    title.textContent = `Escolher pasta (${pendingBatchFiles.length})`;
    subtitle.textContent = 'Arraste mais PDFs ou clique para escolher onde salvar';
  } else {
    title.textContent = 'Converter vários PDFs';
    subtitle.textContent = 'Arraste PDFs aqui para formar a fila';
  }
}

function addBatchFiles(files) {
  const known = new Set(pendingBatchFiles.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
  for (const file of files) {
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if ((file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) && !known.has(key)) {
      pendingBatchFiles.push(file);
      known.add(key);
    }
  }
  updateBatchQueue();
  if (pendingBatchFiles.length) setStatus(`${pendingBatchFiles.length} PDF(s) na fila. Agora clique para escolher onde serão salvos.`);
}

function setStatus(message, error = false, progress = null, complete = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle('error', error);
  if (progress === null && !error && !complete) return;
  window.clearTimeout(progressHideTimer);
  ui.progressFloat.hidden = false;
  ui.progressFloat.classList.toggle('error', error);
  ui.progressMessage.textContent = message;
  if (!progressStartedAt || progress <= 2) progressStartedAt = performance.now();
  const percent = complete ? 100 : Math.min(99, Math.max(0, Number(progress) || 0));
  ui.progressPercent.textContent = `${Math.round(percent)}%`;
  ui.progressBar.style.width = `${percent}%`;
  if (error) {
    ui.progressEta.textContent = 'Verifique a mensagem';
  } else if (complete) {
    ui.progressEta.textContent = 'Concluído';
    progressHideTimer = window.setTimeout(() => { ui.progressFloat.hidden = true; }, 1400);
  } else if (percent >= 3) {
    const elapsed = (performance.now() - progressStartedAt) / 1000;
    const remaining = Math.max(1, Math.round(elapsed * (100 - percent) / percent));
    ui.progressEta.textContent = `Cerca de ${remaining}s restantes`;
  } else {
    ui.progressEta.textContent = 'Calculando tempo…';
  }
}

function joinUrl(base, file) {
  return `${base.replace(/\/$/, '')}/${file.replace(/^\//, '')}`;
}

async function renderPdf(file) {
  if (!batchRunning) batchCancellationRequested = false;
  currentMusicTitle = file.name.replace(/\.pdf$/i, '').trim() || 'Música sem título';
  setStatus('Lendo PDF…', false, 2);
  ui.convert.disabled = true;
  ui.pdfPages.replaceChildren();
  pageCanvases = [];
  staffContexts = [];
  ui.convert.dataset.done = '';
  ui.convert.textContent = 'Conversão';
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    setStatus(`Renderizando página ${pageNumber} de ${pdf.numPages}…`, false, 5 + (pageNumber - 1) / pdf.numPages * 90);
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 2.25 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.setAttribute('aria-label', `Página ${pageNumber} do PDF`);
    await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport }).promise;
    ui.pdfPages.append(canvas);
    pageCanvases.push(canvas);
  }
  ui.convert.disabled = false;
  setStatus(`${pdf.numPages} página(s) pronta(s)`, false, 100, true);
}

function disposeScore() {
  isPlayerPlaying = false;
  stopMetronome();
  stopAutoScroll();
  alphaTabApi?.destroy();
  alphaTabApi = null;
  ui.schoolStamp.hidden = true;
  ui.score.replaceChildren();
}

function loadMusicXml(xmlText, filename = 'partitura.musicxml') {
  const showSchoolBrand = xmlText.includes('ESCOLA DO PROF LUIS') && xmlText.includes('<software>Conversor de Partitura');
  musicXml = xmlText;
  disposeScore();
  const bytes = new TextEncoder().encode(musicXml);
  alphaTabApi = new alphaTab.AlphaTabApi(ui.score, {
    core: {
      fontDirectory: 'https://cdn.jsdelivr.net/npm/@coderline/alphatab@1.6.3/dist/font/',
      engine: 'svg'
    },
    display: { staveProfile: ui.showTab.checked ? alphaTab.StaveProfile.ScoreTab : alphaTab.StaveProfile.Score, layoutMode: alphaTab.LayoutMode.Page },
    player: {
      enablePlayer: true,
      enableCursor: true,
      enableUserInteraction: true,
      soundFont: 'https://cdn.jsdelivr.net/npm/@coderline/alphatab@1.6.3/dist/soundfont/sonivox.sf2',
      scrollElement: ui.score
    }
  });
  alphaTabApi.error.on((error) => setStatus(`AlphaTab: ${error.message ?? error}`, true));
  alphaTabApi.scoreLoaded.on((score) => {
    ui.schoolStamp.hidden = !showSchoolBrand;
    loadedScore = score;
    scoreBaseTempo = Math.round(score.tempo || 120);
    ui.metroBpm.value = scoreBaseTempo;
    updateMetronomeVisual();
    for (const track of score.tracks) {
      for (const staff of track.staves) {
        staff.showStandardNotation = true;
        staff.showTablature = true;
        staff.standardNotationLineCount = 5;
      }
    }
    alphaTabApi.render();
    alphaTabApi.masterVolume = Number(ui.notesVolume.value) / 100;
    alphaTabApi.metronomeVolume = 0;
    alphaTabApi.playbackSpeed = 1;
    ui.download.disabled = false;
    ui.correct.disabled = false;
    ui.play.disabled = false;
    ui.stop.disabled = false;
    setStatus(`${filename} carregado`, false, 100, true);
  });
  alphaTabApi.playerStateChanged.on((event) => {
    isPlayerPlaying = event.state === alphaTab.synth.PlayerState.Playing;
    ui.play.textContent = isPlayerPlaying ? '❚❚ Pausar' : '▶ Tocar';
    if (isPlayerPlaying || metronomeManual) startMetronome();
    else stopMetronome();
    if (isPlayerPlaying) startAutoScroll();
    else stopAutoScroll();
  });
  alphaTabApi.playerPositionChanged.on((event) => syncScoreMetronome(event.currentTick));
  alphaTabApi.beatMouseDown.on((beat) => selectBeatForCorrection(beat));
  alphaTabApi.load(bytes);
}

async function loadHomrSessions() {
  const base = ui.modelBase.value.trim();
  const urls = {
    segnet: joinUrl(base, ui.segnetName.value.trim()),
    encoder: joinUrl(base, ui.encoderName.value.trim()),
    decoder: joinUrl(base, ui.decoderName.value.trim()),
    staffRelations: joinUrl(base, 'staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx'),
    staffPieces: joinUrl(base, 'staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx'),
    numbers: joinUrl(base, 'numbers_v1.onnx')
  };
  const executionProviders = navigator.gpu ? ['webgpu', 'wasm'] : ['wasm'];
  const options = { executionProviders, graphOptimizationLevel: 'all' };
  setStatus(`Carregando modelos (${navigator.gpu ? 'WebGPU/WASM' : 'WASM'})…`, false, 5);
  const [segnet, encoder, decoder, staffRelations, staffPieces, numbers] = await Promise.all([
    ort.InferenceSession.create(urls.segnet, options),
    ort.InferenceSession.create(urls.encoder, options),
    ort.InferenceSession.create(urls.decoder, options),
    ort.InferenceSession.create(urls.staffRelations, options),
    ort.InferenceSession.create(urls.staffPieces, options),
    ort.InferenceSession.create(urls.numbers, options)
  ]);
  return { segnet, encoder, decoder, staffRelations, staffPieces, numbers, urls };
}

async function loadSegnet() {
  if (segnetSession) return segnetSession;
  const url = joinUrl(ui.modelBase.value.trim(), ui.segnetName.value.trim());
  const executionProviders = navigator.gpu ? ['webgpu', 'wasm'] : ['wasm'];
  setStatus(`Carregando segmentação (${navigator.gpu ? 'WebGPU/WASM' : 'WASM'})…`, false, 12);
  segnetSession = await ort.InferenceSession.create(url, {
    executionProviders,
    graphOptimizationLevel: 'all'
  });
  return segnetSession;
}

function patchOrigins(length, size = 320) {
  const origins = [];
  for (let cursor = 0; cursor < Math.max(length, size); cursor += size) {
    origins.push(Math.max(0, Math.min(cursor, length - size)));
  }
  return [...new Set(origins)];
}

function makeSegnetBatch(image, width, height, patches) {
  const size = 320;
  const plane = size * size;
  const data = new Float32Array(patches.length * 3 * plane);
  for (let batch = 0; batch < patches.length; batch += 1) {
    const { x, y } = patches[batch];
    for (let py = 0; py < size; py += 1) {
      for (let px = 0; px < size; px += 1) {
        const sourceX = x + px;
        const sourceY = y + py;
        let gray = 255;
        if (sourceX >= 0 && sourceX < width && sourceY >= 0 && sourceY < height) {
          const source = (sourceY * width + sourceX) * 4;
          gray = image[source] * 0.299 + image[source + 1] * 0.587 + image[source + 2] * 0.114;
        }
        const target = py * size + px;
        data[batch * 3 * plane + target] = gray;
        data[batch * 3 * plane + plane + target] = gray;
        data[batch * 3 * plane + plane * 2 + target] = gray;
      }
    }
  }
  return new ort.Tensor('float32', data, [patches.length, 3, size, size]);
}

async function segmentCanvas(canvas, onProgress = () => {}) {
  const session = await loadSegnet();
  const width = canvas.width;
  const height = canvas.height;
  const source = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height);
  const patches = [];
  for (const y of patchOrigins(height)) for (const x of patchOrigins(width)) patches.push({ x, y });
  const classes = new Uint8Array(width * height);
  const batchSize = navigator.gpu ? 4 : 1;
  const size = 320;
  const plane = size * size;
  for (let start = 0; start < patches.length; start += batchSize) {
    const group = patches.slice(start, start + batchSize);
    const result = await session.run({ input: makeSegnetBatch(source.data, width, height, group) });
    const logits = result.output.data;
    group.forEach(({ x, y }, batch) => {
      for (let py = 0; py < size && y + py < height; py += 1) {
        for (let px = 0; px < size && x + px < width; px += 1) {
          const pixel = py * size + px;
          let bestClass = 0;
          let bestValue = -Infinity;
          for (let classIndex = 0; classIndex < 6; classIndex += 1) {
            const value = logits[(batch * 6 + classIndex) * plane + pixel];
            if (value > bestValue) { bestValue = value; bestClass = classIndex; }
          }
          classes[(y + py) * width + x + px] = bestClass;
        }
      }
    });
    onProgress(Math.min(start + group.length, patches.length), patches.length);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  return { classes, width, height, source };
}

function paintSegmentation(canvas, segmentation) {
  const colors = [null, [255, 80, 80], [255, 205, 65], [165, 90, 255], [55, 210, 255], [80, 235, 140]];
  const overlay = document.createElement('canvas');
  overlay.width = segmentation.width;
  overlay.height = segmentation.height;
  const context = overlay.getContext('2d');
  const image = context.createImageData(segmentation.width, segmentation.height);
  for (let index = 0; index < segmentation.classes.length; index += 1) {
    const color = colors[segmentation.classes[index]];
    if (!color) continue;
    const offset = index * 4;
    image.data[offset] = color[0];
    image.data[offset + 1] = color[1];
    image.data[offset + 2] = color[2];
    image.data[offset + 3] = 105;
  }
  context.putImageData(image, 0, 0);
  canvas.getContext('2d').drawImage(overlay, 0, 0);
}

function detectStaffGroups(segmentation) {
  const { classes, width, height } = segmentation;
  const rowInk = new Float32Array(height);
  let strongest = 0;
  for (let y = 0; y < height; y += 1) {
    let count = 0;
    for (let x = 0; x < width; x += 1) if (classes[y * width + x] === 4) count += 1;
    rowInk[y] = count / width;
    strongest = Math.max(strongest, rowInk[y]);
  }
  const threshold = Math.max(0.012, strongest * 0.24);
  const lineCenters = [];
  let start = -1;
  for (let y = 0; y <= height; y += 1) {
    if (y < height && rowInk[y] >= threshold && start < 0) start = y;
    if ((y === height || rowInk[y] < threshold) && start >= 0) {
      const end = y - 1;
      lineCenters.push((start + end) / 2);
      start = -1;
    }
  }
  const groups = [];
  for (let index = 0; index <= lineCenters.length - 5; index += 1) {
    const lines = lineCenters.slice(index, index + 5);
    const gaps = lines.slice(1).map((value, gapIndex) => value - lines[gapIndex]);
    const average = gaps.reduce((sum, value) => sum + value, 0) / gaps.length;
    if (average < 2) continue;
    const consistent = gaps.every((gap) => Math.abs(gap - average) <= Math.max(2.5, average * 0.38));
    if (!consistent) continue;
    groups.push({ lines, unit: average, top: Math.max(0, lines[0] - average * 4), bottom: Math.min(height, lines[4] + average * 4) });
    index += 4;
  }
  return groups;
}

function paintStaffGroups(canvas, groups) {
  const context = canvas.getContext('2d');
  context.save();
  context.lineWidth = Math.max(3, canvas.width / 550);
  context.font = `${Math.max(18, canvas.width / 55)}px system-ui`;
  groups.forEach((group, index) => {
    context.strokeStyle = '#00dca8';
    context.fillStyle = '#063f35cc';
    context.strokeRect(2, group.top, canvas.width - 4, group.bottom - group.top);
    context.fillRect(4, group.top + 4, Math.max(120, canvas.width / 9), Math.max(28, canvas.width / 45));
    context.fillStyle = '#ffffff';
    context.fillText(`Pauta ${index + 1}`, 12, group.top + Math.max(25, canvas.width / 58));
  });
  context.restore();
}

async function loadEncoder() {
  if (encoderSession) return encoderSession;
  const url = joinUrl(ui.modelBase.value.trim(), ui.encoderName.value.trim());
  const executionProviders = navigator.gpu ? ['webgpu', 'wasm'] : ['wasm'];
  setStatus(`Carregando encoder (${navigator.gpu ? 'WebGPU/WASM' : 'WASM'})…`, false, 25);
  encoderSession = await ort.InferenceSession.create(url, {
    executionProviders,
    graphOptimizationLevel: 'all'
  });
  return encoderSession;
}

function makeEncoderTensor(segmentation, group) {
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = segmentation.width;
  sourceCanvas.height = segmentation.height;
  sourceCanvas.getContext('2d').putImageData(segmentation.source, 0, 0);
  const cropTop = Math.floor(group.top);
  const cropHeight = Math.max(1, Math.ceil(group.bottom - group.top));
  const target = document.createElement('canvas');
  target.width = 1280;
  target.height = 256;
  const context = target.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, target.width, target.height);
  const scaledHeight = Math.min(256, Math.max(1, Math.round(cropHeight / segmentation.width * 1280)));
  const yOffset = Math.floor((256 - scaledHeight) / 2);
  context.drawImage(sourceCanvas, 0, cropTop, segmentation.width, cropHeight, 0, yOffset, 1280, scaledHeight);
  const pixels = context.getImageData(0, 0, 1280, 256).data;
  const normalized = new Float32Array(1280 * 256);
  for (let index = 0; index < normalized.length; index += 1) {
    const offset = index * 4;
    const gray = (pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114) / 255;
    normalized[index] = (gray - 0.7931) / 0.1738;
  }
  return new ort.Tensor('float32', normalized, [1, 1, 256, 1280]);
}

async function encodeStaffGroups(segmentation, groups, onProgress = () => {}) {
  if (!groups.length) return [];
  segnetSession?.release?.();
  segnetSession = null;
  const encoder = await loadEncoder();
  const contexts = [];
  for (let index = 0; index < groups.length; index += 1) {
    const result = await encoder.run({ input: makeEncoderTensor(segmentation, groups[index]) });
    contexts.push(result.output);
    onProgress(index + 1, groups.length);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  return contexts;
}

function argmax(values) {
  let bestIndex = 0;
  let bestValue = -Infinity;
  for (let index = 0; index < values.length; index += 1) {
    if (values[index] > bestValue) { bestValue = values[index]; bestIndex = index; }
  }
  return bestIndex;
}

async function loadDecoderResources() {
  if (!decoderSession) {
    const url = joinUrl(ui.modelBase.value.trim(), ui.decoderName.value.trim());
    // O decoder HOMR usa SkipLayerNormalization com formas dinâmicas. O kernel
    // WebGPU do ORT Web 1.21 falha nessa combinação; WASM é a rota compatível.
    const executionProviders = ['wasm'];
    setStatus('Carregando decoder (WASM compatível)…', false, 35);
    decoderSession = await ort.InferenceSession.create(url, {
      executionProviders,
      graphOptimizationLevel: 'all'
    });
  }
  if (!homrVocabulary) {
    const response = await fetch(joinUrl(ui.modelBase.value.trim(), 'vocabulary.json'));
    if (!response.ok) throw new Error(`Vocabulário HOMR indisponível (${response.status}).`);
    homrVocabulary = await response.json();
  }
  return { decoder: decoderSession, vocabulary: homrVocabulary };
}

function int64Token(value) {
  return new ort.Tensor('int64', BigInt64Array.from([BigInt(value)]), [1, 1]);
}

async function decodeStaff(contextTensor, onProgress = () => {}, maxLength = 608) {
  const { decoder, vocabulary } = await loadDecoderResources();
  let rhythm = 1;
  let pitch = 0;
  let lift = 0;
  let articulation = 0;
  let slur = 0;
  let caches = Array.from({ length: 32 }, () => new ort.Tensor('float32', new Float32Array(0), [1, 8, 0, 64]));
  const reducedContext = new ort.Tensor('float32', contextTensor.data.slice(0, 512), [1, 1, 512]);
  const symbols = [];
  for (let step = 0; step < maxLength; step += 1) {
    const feeds = {
      rhythms: int64Token(rhythm), pitchs: int64Token(pitch), lifts: int64Token(lift),
      articulations: int64Token(articulation), slurs: int64Token(slur),
      context: step === 0 ? contextTensor : reducedContext,
      cache_len: new ort.Tensor('int64', BigInt64Array.from([BigInt(step)]), [1])
    };
    caches.forEach((cache, index) => { feeds[`cache_in${index}`] = cache; });
    const result = await decoder.run(feeds);
    rhythm = argmax(result.out_rhythms.data);
    pitch = argmax(result.out_pitchs.data);
    lift = argmax(result.out_lifts.data);
    articulation = argmax(result.out_articulations.data);
    slur = argmax(result.out_slurs.data);
    const position = argmax(result.out_positions.data);
    caches = Array.from({ length: 32 }, (_, index) => result[`cache_out${index}`]);
    if (rhythm === 2) break;
    symbols.push({
      rhythm: vocabulary.rhythm[rhythm], pitch: vocabulary.pitch[pitch],
      lift: vocabulary.lift[lift], articulation: vocabulary.articulation[articulation],
      slur: vocabulary.slur[slur], position: vocabulary.position[position],
      attention: Array.from(result.attention.data)
    });
    if (step % 4 === 0) {
      onProgress(step + 1, maxLength);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }
  return symbols;
}

function xmlEscape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function tokenDuration(rhythm, divisions = 480) {
  const match = rhythm.match(/^(?:note|rest)_(\d+)(G)?(\.*)$/);
  if (!match) return divisions;
  const denominator = Number(match[1]);
  if (match[2]) return 0;
  let duration = denominator === 0 ? divisions * 4 : divisions * 4 / denominator;
  let addition = duration / 2;
  for (const _dot of match[3]) { duration += addition; addition /= 2; }
  return Math.max(1, Math.round(duration));
}

function pitchXml(symbol) {
  const match = symbol.pitch?.match(/^([A-G])(\d)$/);
  if (!match) return '';
  const alters = { '#': 1, '##': 2, b: -1, bb: -2, N: 0 };
  const alter = Object.hasOwn(alters, symbol.lift) ? `<alter>${alters[symbol.lift]}</alter>` : '';
  return `<pitch><step>${match[1]}</step>${alter}<octave>${match[2]}</octave></pitch>`;
}

function guitarPosition(symbol, previous = null, followHand = true) {
  const match = symbol.pitch?.match(/^([A-G])(\d)$/);
  if (!match) return null;
  const semitones = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const accidental = { '#': 1, '##': 2, b: -1, bb: -2 }[symbol.lift] || 0;
  const midi = (Number(match[2]) + 1) * 12 + semitones[match[1]] + accidental;
  const openStrings = [64, 59, 55, 50, 45, 40];
  const candidates = [];
  openStrings.forEach((openMidi, index) => {
    const fret = midi - openMidi;
    if (fret >= 0 && fret <= 24) candidates.push({ string: index + 1, fret });
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const score = (position) => followHand && previous
      ? Math.abs(position.fret - previous.fret) * 2 + Math.abs(position.string - previous.string) + position.fret * 0.03
      : position.fret;
    return score(a) - score(b);
  });
  return candidates[0];
}

function noteNotationsXml(symbol, position) {
  const items = [];
  if (position) items.push(`<technical><string>${position.string}</string><fret>${position.fret}</fret></technical>`);
  const slur = symbol.slur || '';
  if (slur.includes('slurStop')) items.push('<slur type="stop" number="1"/>');
  if (slur.includes('slurStart')) items.push('<slur type="start" number="1"/>');
  return items.length ? `<notations>${items.join('')}</notations>` : '';
}

function symbolsToMusicXml(staffs) {
  const divisions = 480;
  const measureCapacity = divisions * 4;
  let measureNumber = 1;
  let measure = '';
  let measureDuration = 0;
  const measures = [];
  const followHand = ui.fingeringMode.checked;
  const restXml = (duration, type) => `<note><rest/><duration>${duration}</duration><voice>1</voice><type>${type}</type><staff>1</staff></note>`;
  const padMeasure = (remaining) => {
    const values = [[1920, 'whole'], [960, 'half'], [480, 'quarter'], [240, 'eighth'], [120, '16th'], [60, '32nd'], [30, '64th'], [15, '128th']];
    let xml = '';
    let left = remaining;
    for (const [duration, type] of values) {
      while (left >= duration) { xml += restXml(duration, type); left -= duration; }
    }
    if (left > 0) xml += `<note><rest/><duration>${left}</duration><voice>1</voice><staff>1</staff></note>`;
    return xml;
  };
  const closeMeasure = () => {
    const remaining = Math.max(0, measureCapacity - measureDuration);
    if (remaining > 0) measure += padMeasure(remaining);
    const attributes = measureNumber === 1
      ? `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef><staff-details><staff-lines>6</staff-lines><staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning><staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning><staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning><staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning></staff-details></attributes>`
      : '';
    const tempo = measureNumber === 1 ? '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>65</per-minute></metronome></direction-type><sound tempo="65"/></direction>' : '';
    measures.push(`<measure number="${measureNumber}">${attributes}${tempo}${measure}</measure>`);
    measure = '';
    measureDuration = 0;
    measureNumber += 1;
  };
  for (const staff of staffs) {
    let chord = false;
    let hasChordAnchor = false;
    let previousGuitarPosition = null;
    for (const symbol of staff) {
      const rhythm = symbol.rhythm || '';
      if (rhythm === 'chord') { chord = true; continue; }
      if (/barline|repeatEnd/.test(rhythm)) { closeMeasure(); chord = false; hasChordAnchor = false; continue; }
      if (rhythm.startsWith('timeSignature/')) continue;
      if (rhythm.startsWith('keySignature_')) continue;
      if (rhythm.startsWith('clef_')) continue;
      if (!rhythm.startsWith('note_') && !rhythm.startsWith('rest_')) continue;
      const duration = tokenDuration(rhythm, divisions);
      if (duration === 0) continue;
      const dots = (rhythm.match(/\./g) || []).map(() => '<dot/>').join('');
      const denominator = Number(rhythm.match(/_(\d+)/)?.[1] || 4);
      const types = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd', 64: '64th', 128: '128th' };
      const type = types[denominator] || 'quarter';
      const isRest = rhythm.startsWith('rest_') || !pitchXml(symbol);
      const isChordTone = chord && !isRest && hasChordAnchor && measureDuration > 0;
      if (!isChordTone && measureDuration > 0 && measureDuration + duration > measureCapacity) {
        closeMeasure();
        hasChordAnchor = false;
      }
      const guitarPositionForNote = isRest ? null : guitarPosition(symbol, previousGuitarPosition, followHand);
      const notations = noteNotationsXml(symbol, guitarPositionForNote);
      measure += `<note>${isChordTone ? '<chord/>' : ''}${isRest ? '<rest/>' : pitchXml(symbol)}<duration>${duration}</duration><voice>1</voice><type>${type}</type>${dots}<staff>1</staff>${notations}</note>`;
      if (guitarPositionForNote) previousGuitarPosition = guitarPositionForNote;
      if (!isChordTone) {
        measureDuration += duration;
        hasChordAnchor = !isRest;
      }
      chord = false;
    }
    if (measure || measureDuration) closeMeasure();
  }
  const title = currentMusicTitle.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>${title}</work-title></work><movement-title>${title}</movement-title><identification><creator type="composer">ESCOLA DO PROF LUIS</creator><rights>ESCOLA DO PROF LUIS</rights><encoding><software>Conversor de Partitura — HOMR no navegador</software></encoding></identification><credit page="1"><credit-words justify="right" valign="top">ESCOLA DO PROF LUIS</credit-words></credit><part-list><score-part id="P1"><part-name>Violão</part-name><score-instrument id="P1-I1"><instrument-name>Acoustic Guitar</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>25</midi-program></midi-instrument></score-part></part-list><part id="P1">${measures.join('')}</part></score-partwise>`;
}

async function convertPdfToMusicXml() {
  if (!pageCanvases.length) return;
  if (ui.convert.dataset.done === 'true') return;
  const base = ui.modelBase.value.trim();
  if (!base) {
    setStatus('Informe a URL base dos modelos HOMR.', true);
    return;
  }
  ui.convert.disabled = true;
  try {
    const segmentation = await segmentCanvas(pageCanvases[0], (done, total) => {
      setStatus(`Analisando símbolos e pautas: ${done} de ${total} blocos…`, false, 35 + done / total * 20);
    });
    if (batchCancellationRequested) return;
    paintSegmentation(pageCanvases[0], segmentation);
    const staffGroups = detectStaffGroups(segmentation);
    staffContexts = await encodeStaffGroups(segmentation, staffGroups, (done, total) => {
      setStatus(`Codificando pautas: ${done} de ${total}…`, false, 55 + done / total * 15);
    });
    if (batchCancellationRequested) return;
    decodedStaffs = [];
    for (let staffIndex = 0; staffIndex < staffContexts.length; staffIndex += 1) {
      const decoded = await decodeStaff(staffContexts[staffIndex], (done, total) => {
        const staffProgress = (staffIndex + Math.min(1, done / total)) / staffContexts.length;
        setStatus(`Decodificando pauta ${staffIndex + 1} de ${staffContexts.length}: token ${done} de até ${total}…`, false, 70 + staffProgress * 28);
      });
      if (batchCancellationRequested) return;
      decodedStaffs.push(decoded);
    }
    paintStaffGroups(pageCanvases[0], staffGroups);
    if (decodedStaffs.length) {
      const generatedXml = symbolsToMusicXml(decodedStaffs);
      loadMusicXml(generatedXml, 'conversao.musicxml');
    }
    ui.convert.dataset.done = 'true';
    ui.convert.textContent = 'Conversão';
    const totalSymbols = decodedStaffs.reduce((sum, staff) => sum + staff.length, 0);
    setStatus(`${decodedStaffs.length} pauta(s) decodificada(s), ${totalSymbols} símbolo(s); MusicXML gerado.`, false, 100, true);
  } catch (error) {
    const detail = String(error?.message || error || 'Falha desconhecida');
    const missingModel = /failed to load|external data|404|not found|fetch/i.test(detail);
    setStatus(
      missingModel
        ? 'Não foi possível baixar os modelos HOMR. Confira a URL pública e a permissão CORS.'
        : `Conversão indisponível: ${detail}`,
      true
    );
  } finally {
    ui.convert.disabled = batchCancellationRequested || ui.convert.dataset.done === 'true';
  }
}

function downloadMusicXml() {
  if (!musicXml) return;
  const url = URL.createObjectURL(new Blob([musicXml], { type: 'application/vnd.recordare.musicxml+xml' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'partitura.musicxml';
  link.click();
  URL.revokeObjectURL(url);
}

function askMusicTitle(suggestedTitle) {
  ui.musicTitle.value = suggestedTitle;
  ui.titleDialog.showModal();
  window.setTimeout(() => { ui.musicTitle.focus(); ui.musicTitle.select(); }, 0);
  return new Promise((resolve) => { titleDialogResolve = resolve; });
}

function resolveMusicTitle(title) {
  const resolve = titleDialogResolve;
  titleDialogResolve = null;
  if (ui.titleDialog.open) ui.titleDialog.close();
  resolve?.(title);
}

function openCorrectionEditor() {
  if (!musicXml) return;
  correctionMode = true;
  ui.correct.textContent = 'Clique em uma nota';
  setStatus('Modo de correção: clique na nota que deseja alterar na partitura.');
}

function selectBeatForCorrection(beat) {
  if (!correctionMode || !musicXml) return;
  correctionDocument = new DOMParser().parseFromString(musicXml, 'application/xml');
  const measures = Array.from(correctionDocument.getElementsByTagName('measure'));
  const measureIndex = beat.voice?.bar?.masterBar?.index ?? 0;
  const measure = measures[measureIndex];
  if (!measure) return;
  const groups = [];
  for (const note of Array.from(measure.children).filter((child) => child.localName === 'note')) {
    if (note.getElementsByTagName('chord').length && groups.length) groups.at(-1).push(note);
    else groups.push([note]);
  }
  const group = groups[Math.min(beat.index ?? 0, groups.length - 1)];
  correctionNote = group?.find((note) => note.getElementsByTagName('pitch').length) || group?.[0];
  const pitch = correctionNote?.getElementsByTagName('pitch')[0];
  if (!correctionNote || !pitch) {
    setStatus('Este ponto é uma pausa. Selecione uma nota para corrigir.', true);
    return;
  }
  ui.noteStep.value = pitch.getElementsByTagName('step')[0]?.textContent || 'C';
  ui.noteAlter.value = pitch.getElementsByTagName('alter')[0]?.textContent || '0';
  ui.noteOctave.value = pitch.getElementsByTagName('octave')[0]?.textContent || '4';
  ui.noteType.value = correctionNote.getElementsByTagName('type')[0]?.textContent || 'quarter';
  ui.selectedNote.textContent = `Compasso ${measureIndex + 1}, nota ${(beat.index ?? 0) + 1}`;
  ui.xmlDialog.showModal();
}

function setPitchFromMidi(midi) {
  const names = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
  const safeMidi = Math.min(119, Math.max(12, midi));
  const [step, alter] = names[safeMidi % 12];
  ui.noteStep.value = step;
  ui.noteAlter.value = alter;
  ui.noteOctave.value = Math.floor(safeMidi / 12) - 1;
}

function moveSelectedPitch(offset) {
  const semitones = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const midi = (Number(ui.noteOctave.value) + 1) * 12 + semitones[ui.noteStep.value] + Number(ui.noteAlter.value);
  setPitchFromMidi(midi + offset);
}

function ensureXmlChild(parent, name) {
  let child = Array.from(parent.children).find((item) => item.localName === name);
  if (!child) {
    child = correctionDocument.createElementNS(parent.namespaceURI, name);
    parent.append(child);
  }
  return child;
}

function applyCorrection() {
  if (!correctionDocument || !correctionNote) return;
  const pitch = correctionNote.getElementsByTagName('pitch')[0];
  ensureXmlChild(pitch, 'step').textContent = ui.noteStep.value;
  let alter = pitch.getElementsByTagName('alter')[0];
  if (!alter) {
    alter = correctionDocument.createElementNS(pitch.namespaceURI, 'alter');
    pitch.insertBefore(alter, pitch.getElementsByTagName('octave')[0] || null);
  }
  alter.textContent = ui.noteAlter.value;
  ensureXmlChild(pitch, 'octave').textContent = ui.noteOctave.value;
  ensureXmlChild(correctionNote, 'type').textContent = ui.noteType.value;
  const divisions = Number(correctionDocument.getElementsByTagName('divisions')[0]?.textContent || 480);
  const durationFactor = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125 };
  ensureXmlChild(correctionNote, 'duration').textContent = Math.max(1, Math.round(divisions * durationFactor[ui.noteType.value]));
  const lift = { '-1': 'b', '0': 'N', '1': '#' }[ui.noteAlter.value];
  const position = guitarPosition({ pitch: `${ui.noteStep.value}${ui.noteOctave.value}`, lift });
  const technical = correctionNote.getElementsByTagName('technical')[0];
  if (position && technical) {
    ensureXmlChild(technical, 'string').textContent = position.string;
    ensureXmlChild(technical, 'fret').textContent = position.fret;
  }
  const corrected = new XMLSerializer().serializeToString(correctionDocument);
  ui.xmlDialog.close();
  correctionMode = false;
  ui.correct.textContent = 'Corrigir';
  loadMusicXml(corrected, 'partitura-corrigida.musicxml');
}

async function runSequentialConversion(files, directory) {
  if (!files.length) return;
  batchRunning = true;
  batchCancellationRequested = false;
  ui.progressCloseActions.hidden = true;
  ui.batchConvert.disabled = true;
  ui.batchConfirmActions.hidden = false;
  ui.batchStart.hidden = true;
  ui.batchCancel.textContent = 'Cancelar e limpar';
  let completed = 0;
  const attempt = [...files];
  const failed = [];
  try {
    for (let index = 0; index < attempt.length; index += 1) {
      if (batchCancellationRequested) break;
      const file = attempt[index];
      activeBatchFile = file;
      updateBatchQueue();
      setStatus(`Sequência ${index + 1} de ${files.length}: preparando ${file.name}…`, false, index / files.length * 100);
      try {
        await renderPdf(file);
        const title = await askMusicTitle(currentMusicTitle);
        if (batchCancellationRequested) break;
        if (!title) {
          pendingBatchFiles = pendingBatchFiles.filter((candidate) => candidate !== file);
          pendingBatchFiles.push(file);
          setStatus(`${file.name} ficou no fim da fila: nome não confirmado.`, false);
          activeBatchFile = null;
          updateBatchQueue();
          continue;
        }
        currentMusicTitle = title;
        musicXml = '';
        await convertPdfToMusicXml();
        if (batchCancellationRequested) break;
        if (!musicXml) throw new Error(`A conversão de ${file.name} não gerou MusicXML.`);
        const output = new Blob([musicXml], { type: 'application/vnd.recordare.musicxml+xml' });
        const outputName = `${file.name.replace(/\.pdf$/i, '')}.musicxml`;
        const handle = await directory.getFileHandle(outputName, { create: true });
        const writable = await handle.createWritable();
        await writable.write(output);
        await writable.close();
        completed += 1;
        pendingBatchFiles = pendingBatchFiles.filter((candidate) => candidate !== file);
      } catch (error) {
        failed.push(file);
        pendingBatchFiles = pendingBatchFiles.filter((candidate) => candidate !== file);
        pendingBatchFiles.push(file);
        setStatus(`${file.name} falhou e foi movido para o fim da fila. Continuando…`, true);
      }
      activeBatchFile = null;
      updateBatchQueue();
    }
    if (batchCancellationRequested) {
      setStatus(`Conversão cancelada. ${completed} arquivo(s) já haviam sido salvos; a fila foi limpa.`, false, 0, false);
      ui.progressCloseActions.hidden = false;
      return;
    }
    const ending = failed.length ? ` ${failed.length} falharam e ficaram no fim da fila.` : '';
    window.clearTimeout(progressHideTimer);
    ui.progressFloat.hidden = false;
    ui.progressFloat.classList.remove('error');
    ui.progressMessage.textContent = `Conversão concluída: ${completed} arquivo(s) salvo(s).${ending}`;
    ui.progressPercent.textContent = '100%';
    ui.progressEta.textContent = 'Processamento finalizado';
    ui.progressBar.style.width = '100%';
    ui.progressCloseActions.hidden = false;
  } catch (error) {
    setStatus(`A sequência parou após ${completed} arquivo(s): ${error.message}`, true);
  } finally {
    activeBatchFile = null;
    batchRunning = false;
    ui.batchConvert.disabled = false;
    ui.batchInput.value = '';
    ui.batchConfirmActions.hidden = true;
    ui.batchStart.hidden = false;
    ui.batchCancel.textContent = 'Trocar pasta';
    ui.batchCancel.disabled = false;
    updateBatchQueue();
  }
}

async function chooseBatchDirectoryAndRun() {
  if (!window.showDirectoryPicker) {
    setStatus('A escolha de pasta requer Chrome ou Edge atualizado.', true);
    return;
  }
  try {
    const directory = await window.showDirectoryPicker({ mode: 'readwrite' });
    pendingBatchDirectory = directory;
    ui.progressCloseActions.hidden = true;
    ui.progressFloat.hidden = false;
    ui.progressFloat.classList.remove('error');
    ui.progressMessage.textContent = `Os arquivos serão salvos na pasta “${directory.name}”.`;
    ui.progressPercent.textContent = `${pendingBatchFiles.length} arquivo(s)`;
    ui.progressEta.textContent = 'Pronto para começar';
    ui.progressBar.style.width = '0%';
    ui.batchConfirmActions.hidden = false;
  } catch (error) {
    if (error.name !== 'AbortError') setStatus(`Não foi possível abrir a pasta: ${error.message}`, true);
  }
}

function bindDropZone(zoneSelector, input, handler) {
  const zone = $(zoneSelector);
  ['dragenter', 'dragover'].forEach((name) => zone.addEventListener(name, (event) => { event.preventDefault(); zone.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((name) => zone.addEventListener(name, (event) => { event.preventDefault(); zone.classList.remove('drag'); }));
  zone.addEventListener('drop', (event) => { const file = event.dataTransfer.files[0]; if (file) handler(file); });
  input.addEventListener('change', () => { const file = input.files[0]; if (file) handler(file); });
}

bindDropZone('#pdf-drop', ui.pdfInput, (file) => renderPdf(file).catch((error) => setStatus(error.message, true)));
bindDropZone('#xml-drop', ui.xmlInput, async (file) => loadMusicXml(await file.text(), file.name));
ui.convert.addEventListener('click', async () => {
  const title = await askMusicTitle(currentMusicTitle);
  if (!title) {
    setStatus('Conversão cancelada: nome da música não confirmado.');
    return;
  }
  currentMusicTitle = title;
  convertPdfToMusicXml();
});
ui.confirmTitle.addEventListener('click', () => {
  const title = ui.musicTitle.value.trim();
  if (!title) { ui.musicTitle.focus(); return; }
  resolveMusicTitle(title);
});
ui.cancelTitle.addEventListener('click', () => resolveMusicTitle(null));
ui.titleDialog.addEventListener('cancel', (event) => { event.preventDefault(); resolveMusicTitle(null); });
ui.download.addEventListener('click', downloadMusicXml);
ui.clearAll.addEventListener('click', () => {
  batchCancellationRequested = true;
  resolveMusicTitle(null);
  pendingBatchFiles = [];
  pendingBatchDirectory = null;
  activeBatchFile = null;
  musicXml = '';
  loadedScore = null;
  decodedStaffs = [];
  staffContexts = [];
  pageCanvases = [];
  disposeScore();
  ui.pdfPages.innerHTML = '<div class="empty">A prévia do PDF aparecerá aqui.</div>';
  ui.score.innerHTML = '<div class="empty">A partitura e a tablatura aparecerão aqui.</div>';
  ui.convert.disabled = true;
  ui.convert.dataset.done = '';
  ui.convert.textContent = 'Conversão';
  ui.correct.disabled = true;
  ui.download.disabled = true;
  ui.play.disabled = true;
  ui.stop.disabled = true;
  ui.batchInput.value = '';
  ui.pdfInput.value = '';
  ui.xmlInput.value = '';
  ui.batchConfirmActions.hidden = true;
  ui.progressCloseActions.hidden = true;
  ui.progressFloat.hidden = true;
  updateBatchQueue();
  setStatus('Trabalho cancelado e tela limpa. Escolha novos arquivos para começar.');
});
ui.correct.addEventListener('click', openCorrectionEditor);
ui.cancelCorrection.addEventListener('click', () => {
  ui.xmlDialog.close();
  correctionMode = false;
  ui.correct.textContent = 'Corrigir';
});
ui.applyCorrection.addEventListener('click', applyCorrection);
ui.noteDown.addEventListener('click', () => moveSelectedPitch(-1));
ui.noteUp.addEventListener('click', () => moveSelectedPitch(1));
ui.batchConvert.addEventListener('click', () => {
  if (pendingBatchFiles.length) chooseBatchDirectoryAndRun();
  else ui.batchInput.click();
});
ui.batchInput.addEventListener('change', () => {
  addBatchFiles(Array.from(ui.batchInput.files));
});
ui.batchStart.addEventListener('click', async () => {
  if (!pendingBatchDirectory || !pendingBatchFiles.length) return;
  const directory = pendingBatchDirectory;
  pendingBatchDirectory = null;
  ui.batchConfirmActions.hidden = true;
  await runSequentialConversion([...pendingBatchFiles], directory);
});
ui.batchCancel.addEventListener('click', () => {
  if (batchRunning) {
    batchCancellationRequested = true;
    pendingBatchFiles = [];
    pendingBatchDirectory = null;
    activeBatchFile = null;
    updateBatchQueue();
    ui.batchCancel.disabled = true;
    ui.progressMessage.textContent = 'Cancelando a conversão e limpando a fila…';
    ui.progressEta.textContent = 'Aguarde o processo atual encerrar';
    return;
  }
  pendingBatchDirectory = null;
  pendingBatchFiles = [];
  updateBatchQueue();
  ui.batchConfirmActions.hidden = true;
  ui.progressFloat.hidden = true;
  setStatus('Conversão cancelada. A fila foi limpa e está pronta para novos arquivos.');
});
ui.progressClose.addEventListener('click', () => {
  ui.progressCloseActions.hidden = true;
  ui.progressFloat.hidden = true;
});
['dragenter', 'dragover'].forEach((name) => ui.batchConvert.addEventListener(name, (event) => {
  event.preventDefault();
  ui.batchConvert.classList.add('drag');
}));
['dragleave', 'drop'].forEach((name) => ui.batchConvert.addEventListener(name, (event) => {
  event.preventDefault();
  ui.batchConvert.classList.remove('drag');
}));
ui.batchConvert.addEventListener('drop', (event) => addBatchFiles(Array.from(event.dataTransfer.files)));
function stopMetronome() {
  if (metronomeTimer) window.clearInterval(metronomeTimer);
  metronomeTimer = null;
  lastScoreBeatKey = '';
  ui.metroLight.classList.remove('active');
  ui.metroLight.closest('.metronome-toolbar').classList.remove('running');
}

function updateMetronomeVisual() {
  const bpm = Math.min(240, Math.max(30, Number(ui.metroBpm.value) || 65));
  const normalized = (bpm - 30) / 210;
  const panel = ui.metroLight.closest('.metronome-toolbar');
  panel.style.setProperty('--swing-duration', `${60 / bpm}s`);
  panel.querySelector('.metro-rod').style.setProperty('--weight-top', `${10 + normalized * 55}%`);
}

function metronomeTick() {
  if (ui.metroMode.value === 'off') return;
  ui.metroLight.classList.add('active');
  window.setTimeout(() => ui.metroLight.classList.remove('active'), 90);

  if (ui.metroMode.value === 'sound') {
    audioContext ||= new AudioContext();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const types = { wood: 'square', click: 'sine', bell: 'triangle' };
    oscillator.type = types[ui.metroSound.value] || 'square';
    const accent = metronomeBeat % metronomeBeatsPerBar === 0 ? 1.25 : 1;
    oscillator.frequency.value = Number(ui.metroPitch.value) * accent;
    const now = audioContext.currentTime;
    const volume = Number(ui.metroVolume.value) / 100;
    const duration = ui.metroSound.value === 'bell' ? 0.11 : 0.045;
    gain.gain.setValueAtTime(Math.max(0.0001, volume * 0.22), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.12);
  }
  metronomeBeat += 1;
}

function startMetronome() {
  stopMetronome();
  if ((!isPlayerPlaying && !metronomeManual) || ui.metroMode.value === 'off') return;
  metronomeBeat = 0;
  metronomeTick();
  const bpm = Math.min(240, Math.max(30, Number(ui.metroBpm.value) || 65));
  ui.metroBpm.value = bpm;
  updateMetronomeVisual();
  ui.metroLight.closest('.metronome-toolbar').classList.add('running');
  if (isPlayerPlaying) return;
  metronomeTimer = window.setInterval(metronomeTick, 60000 / bpm);
}

function syncScoreMetronome(currentTick) {
  if (!isPlayerPlaying || ui.metroMode.value === 'off' || !loadedScore?.masterBars?.length) return;
  const masterBar = loadedScore.masterBars.find((bar) => currentTick >= bar.start && currentTick < bar.start + bar.calculateDuration()) || loadedScore.masterBars.at(-1);
  const beats = Math.max(1, masterBar.timeSignatureNumerator || 4);
  const duration = masterBar.calculateDuration();
  const beatIndex = Math.min(beats - 1, Math.floor((currentTick - masterBar.start) / (duration / beats)));
  const key = `${masterBar.index}:${beatIndex}`;
  if (key === lastScoreBeatKey) return;
  lastScoreBeatKey = key;
  metronomeBeatsPerBar = beats;
  metronomeBeat = beatIndex;
  metronomeTick();
}

function stopAutoScroll() {
  if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
  scrollFrame = null;
  lastScrollTime = 0;
}

function autoScrollStep(time) {
  if (!isPlayerPlaying || !ui.autoScroll.checked) {
    stopAutoScroll();
    return;
  }
  if (lastScrollTime) {
    const pixelsPerSecond = Number(ui.scrollSpeed.value);
    window.scrollBy(0, pixelsPerSecond * (time - lastScrollTime) / 1000);
  }
  lastScrollTime = time;
  scrollFrame = window.requestAnimationFrame(autoScrollStep);
}

function startAutoScroll() {
  stopAutoScroll();
  if (isPlayerPlaying && ui.autoScroll.checked) scrollFrame = window.requestAnimationFrame(autoScrollStep);
}

ui.play.addEventListener('click', () => {
  if (ui.metroMode.value === 'sound') {
    audioContext ||= new AudioContext();
    audioContext.resume?.();
  }
  alphaTabApi?.playPause();
});
ui.stop.addEventListener('click', () => alphaTabApi?.stop());
ui.fingeringMode.addEventListener('change', () => {
  ui.fingeringLabel.textContent = ui.fingeringMode.checked ? 'Posição da mão' : 'Menor casa';
  if (decodedStaffs.length) {
    loadMusicXml(symbolsToMusicXml(decodedStaffs), 'conversao.musicxml');
  }
});
ui.showTab.addEventListener('change', () => {
  if (!alphaTabApi) return;
  alphaTabApi.settings.display.staveProfile = ui.showTab.checked ? alphaTab.StaveProfile.ScoreTab : alphaTab.StaveProfile.Score;
  alphaTabApi.updateSettings();
  alphaTabApi.render();
});
ui.metroMode.addEventListener('change', () => {
  if (ui.metroMode.value === 'sound') {
    audioContext ||= new AudioContext();
    audioContext.resume?.();
  }
  startMetronome();
});
ui.metroStart.addEventListener('click', () => {
  metronomeManual = !metronomeManual;
  if (metronomeManual && ui.metroMode.value === 'off') ui.metroMode.value = 'visual';
  ui.metroStart.textContent = metronomeManual ? '■ Só metrônomo' : '▶ Só metrônomo';
  if (metronomeManual) startMetronome();
  else if (isPlayerPlaying) startMetronome();
  else stopMetronome();
});
ui.metroBpm.addEventListener('input', () => {
  updateMetronomeVisual();
  if (alphaTabApi) alphaTabApi.playbackSpeed = Number(ui.metroBpm.value) / scoreBaseTempo;
  startMetronome();
});
ui.notesVolume.addEventListener('input', () => {
  if (alphaTabApi) alphaTabApi.masterVolume = Number(ui.notesVolume.value) / 100;
});
ui.autoScroll.addEventListener('change', startAutoScroll);
ui.floatCollapse.addEventListener('click', () => {
  const panel = ui.floatCollapse.closest('.metronome-toolbar');
  const minimized = panel.classList.toggle('minimized');
  ui.floatCollapse.textContent = minimized ? '＋' : '−';
  ui.floatCollapse.title = minimized ? 'Abrir painel' : 'Recolher painel';
});

function setScoreZoom(value) {
  scoreZoom = Math.min(200, Math.max(50, value));
  ui.score.style.zoom = scoreZoom / 100;
  ui.zoomReset.textContent = `Zoom ${scoreZoom}%`;
}

ui.zoomOut.addEventListener('click', () => setScoreZoom(scoreZoom - 10));
ui.zoomIn.addEventListener('click', () => setScoreZoom(scoreZoom + 10));
ui.zoomReset.addEventListener('click', () => setScoreZoom(100));
ui.themeToggle.addEventListener('click', () => {
  const light = document.body.classList.toggle('light');
  ui.themeToggle.textContent = light ? '☾ Tema escuro' : '☀ Tema claro';
  localStorage.setItem('theme', light ? 'light' : 'dark');
});

if (localStorage.getItem('theme') === 'light') {
  document.body.classList.add('light');
  ui.themeToggle.textContent = '☾ Tema escuro';
}
updateMetronomeVisual();

function centerProgressBox() {
  ui.progressFloat.style.left = '50%';
  ui.progressFloat.style.top = '50%';
  ui.progressFloat.style.transform = 'translate(-50%,-50%)';
  localStorage.removeItem('progressPosition');
}

function restoreProgressPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem('progressPosition'));
    if (!saved) return;
    ui.progressFloat.style.left = `${Math.min(window.innerWidth - 60, Math.max(0, saved.left))}px`;
    ui.progressFloat.style.top = `${Math.min(window.innerHeight - 60, Math.max(0, saved.top))}px`;
    ui.progressFloat.style.transform = 'none';
  } catch { localStorage.removeItem('progressPosition'); }
}

ui.progressDrag.addEventListener('pointerdown', (event) => {
  const rect = ui.progressFloat.getBoundingClientRect();
  const offsetX = event.clientX - rect.left;
  const offsetY = event.clientY - rect.top;
  ui.progressFloat.style.left = `${rect.left}px`;
  ui.progressFloat.style.top = `${rect.top}px`;
  ui.progressFloat.style.transform = 'none';
  ui.progressDrag.setPointerCapture(event.pointerId);
  const move = (moveEvent) => {
    const left = Math.min(window.innerWidth - rect.width, Math.max(0, moveEvent.clientX - offsetX));
    const top = Math.min(window.innerHeight - rect.height, Math.max(0, moveEvent.clientY - offsetY));
    ui.progressFloat.style.left = `${left}px`;
    ui.progressFloat.style.top = `${top}px`;
  };
  const end = () => {
    ui.progressDrag.removeEventListener('pointermove', move);
    const finalRect = ui.progressFloat.getBoundingClientRect();
    localStorage.setItem('progressPosition', JSON.stringify({ left: finalRect.left, top: finalRect.top }));
  };
  ui.progressDrag.addEventListener('pointermove', move);
  ui.progressDrag.addEventListener('pointerup', end, { once: true });
  ui.progressDrag.addEventListener('pointercancel', end, { once: true });
});
ui.progressDrag.addEventListener('dblclick', centerProgressBox);
showNextBibleMessage(true);
window.setInterval(showNextBibleMessage, 12000);
restoreProgressPosition();

function resetMetroPanelPosition() {
  ui.metroPanel.style.left = 'auto';
  ui.metroPanel.style.top = 'auto';
  ui.metroPanel.style.right = window.innerWidth <= 820 ? '10px' : '18px';
  ui.metroPanel.style.bottom = window.innerWidth <= 820 ? '10px' : '18px';
  localStorage.removeItem('metroPanelPosition');
}

function restoreMetroPanelPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem('metroPanelPosition'));
    if (!saved) return;
    const rect = ui.metroPanel.getBoundingClientRect();
    ui.metroPanel.style.right = 'auto';
    ui.metroPanel.style.bottom = 'auto';
    ui.metroPanel.style.left = `${Math.min(window.innerWidth - rect.width, Math.max(0, saved.left))}px`;
    ui.metroPanel.style.top = `${Math.min(window.innerHeight - rect.height, Math.max(0, saved.top))}px`;
  } catch { localStorage.removeItem('metroPanelPosition'); }
}

function restoreMetroPanelSize() {
  try {
    const saved = JSON.parse(localStorage.getItem('metroPanelSize'));
    if (!saved) return;
    ui.metroPanel.style.width = `${Math.min(window.innerWidth - 20, Math.max(360, saved.width))}px`;
    ui.metroPanel.style.height = `${Math.min(window.innerHeight * 0.8, Math.max(112, saved.height))}px`;
  } catch { localStorage.removeItem('metroPanelSize'); }
}

ui.metroDrag.addEventListener('pointerdown', (event) => {
  const rect = ui.metroPanel.getBoundingClientRect();
  const offsetX = event.clientX - rect.left;
  const offsetY = event.clientY - rect.top;
  ui.metroPanel.style.right = 'auto';
  ui.metroPanel.style.bottom = 'auto';
  ui.metroPanel.style.left = `${rect.left}px`;
  ui.metroPanel.style.top = `${rect.top}px`;
  ui.metroDrag.setPointerCapture(event.pointerId);
  const move = (moveEvent) => {
    const current = ui.metroPanel.getBoundingClientRect();
    const left = Math.min(window.innerWidth - current.width, Math.max(0, moveEvent.clientX - offsetX));
    const top = Math.min(window.innerHeight - current.height, Math.max(0, moveEvent.clientY - offsetY));
    ui.metroPanel.style.left = `${left}px`;
    ui.metroPanel.style.top = `${top}px`;
  };
  const end = () => {
    ui.metroDrag.removeEventListener('pointermove', move);
    const finalRect = ui.metroPanel.getBoundingClientRect();
    localStorage.setItem('metroPanelPosition', JSON.stringify({ left: finalRect.left, top: finalRect.top }));
  };
  ui.metroDrag.addEventListener('pointermove', move);
  ui.metroDrag.addEventListener('pointerup', end, { once: true });
  ui.metroDrag.addEventListener('pointercancel', end, { once: true });
});
ui.metroDrag.addEventListener('dblclick', resetMetroPanelPosition);
const metroSizeObserver = new ResizeObserver((entries) => {
  if (ui.metroPanel.classList.contains('minimized')) return;
  const rect = entries[0].contentRect;
  if (rect.width > 0 && rect.height > 0) localStorage.setItem('metroPanelSize', JSON.stringify({ width: ui.metroPanel.offsetWidth, height: ui.metroPanel.offsetHeight }));
});
metroSizeObserver.observe(ui.metroPanel);
restoreMetroPanelSize();
restoreMetroPanelPosition();
