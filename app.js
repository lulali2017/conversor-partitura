import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';

const $ = (selector) => document.querySelector(selector);
const ui = {
  pdfInput: $('#pdf-input'), xmlInput: $('#xml-input'), pdfPages: $('#pdf-pages'),
  convert: $('#convert'), download: $('#download'), status: $('#status'), score: $('#score'),
  play: $('#play'), stop: $('#stop'), speed: $('#speed'), speedValue: $('#speed-value'),
  modelBase: $('#model-base'), segnetName: $('#segnet-name'), encoderName: $('#encoder-name'), decoderName: $('#decoder-name')
};

let pageCanvases = [];
let musicXml = '';
let alphaTabApi = null;

function setStatus(message, error = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle('error', error);
}

function joinUrl(base, file) {
  return `${base.replace(/\/$/, '')}/${file.replace(/^\//, '')}`;
}

async function renderPdf(file) {
  setStatus('Lendo PDF…');
  ui.convert.disabled = true;
  ui.pdfPages.replaceChildren();
  pageCanvases = [];
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    setStatus(`Renderizando página ${pageNumber} de ${pdf.numPages}…`);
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
  setStatus(`${pdf.numPages} página(s) pronta(s)`);
}

function disposeScore() {
  alphaTabApi?.destroy();
  alphaTabApi = null;
  ui.score.replaceChildren();
}

function loadMusicXml(xmlText, filename = 'partitura.musicxml') {
  musicXml = xmlText;
  disposeScore();
  const bytes = new TextEncoder().encode(xmlText);
  alphaTabApi = new alphaTab.AlphaTabApi(ui.score, {
    core: {
      fontDirectory: 'https://cdn.jsdelivr.net/npm/@coderline/alphatab@1.6.3/dist/font/',
      engine: 'svg'
    },
    display: { staveProfile: alphaTab.StaveProfile.ScoreTab, layoutMode: alphaTab.LayoutMode.Page },
    player: {
      enablePlayer: true,
      enableCursor: true,
      enableUserInteraction: true,
      soundFont: 'https://cdn.jsdelivr.net/npm/@coderline/alphatab@1.6.3/dist/soundfont/sonivox.sf2',
      scrollElement: ui.score
    }
  });
  alphaTabApi.error.on((error) => setStatus(`AlphaTab: ${error.message ?? error}`, true));
  alphaTabApi.scoreLoaded.on(() => {
    ui.download.disabled = false;
    ui.play.disabled = false;
    ui.stop.disabled = false;
    ui.speed.disabled = false;
    setStatus(`${filename} carregado`);
  });
  alphaTabApi.playerStateChanged.on((event) => {
    ui.play.textContent = event.state === alphaTab.synth.PlayerState.Playing ? '❚❚ Pausar' : '▶ Tocar';
  });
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
  setStatus(`Carregando modelos (${navigator.gpu ? 'WebGPU/WASM' : 'WASM'})…`);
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

async function convertPdfToMusicXml() {
  if (!pageCanvases.length) return;
  const base = ui.modelBase.value.trim();
  if (!base) {
    setStatus('Informe a URL base dos modelos HOMR.', true);
    return;
  }
  ui.convert.disabled = true;
  try {
    const sessions = await loadHomrSessions();
    // Integração preparada para a próxima etapa do porte:
    // 1) normalizar cada canvas conforme homr/segmentation/inference_segnet.py;
    // 2) executar sessions.segnet e reconstruir pautas/âncoras/barlines;
    // 3) dewarpar/recortar cada pauta e executar sessions.encoder;
    // 4) executar sessions.decoder de modo autoregressivo com KV-cache e vocabulário HOMR;
    // 5) portar homr/music_xml (builder + passes + serializer) para gerar MusicXML completo.
    console.info('Sessões HOMR prontas', sessions);
    throw new Error('Os seis modelos foram carregados. O pré e pós-processamento HOMR ainda precisa ser portado para JavaScript; consulte o README.');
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
    ui.convert.disabled = false;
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

function bindDropZone(zoneSelector, input, handler) {
  const zone = $(zoneSelector);
  ['dragenter', 'dragover'].forEach((name) => zone.addEventListener(name, (event) => { event.preventDefault(); zone.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((name) => zone.addEventListener(name, (event) => { event.preventDefault(); zone.classList.remove('drag'); }));
  zone.addEventListener('drop', (event) => { const file = event.dataTransfer.files[0]; if (file) handler(file); });
  input.addEventListener('change', () => { const file = input.files[0]; if (file) handler(file); });
}

bindDropZone('#pdf-drop', ui.pdfInput, (file) => renderPdf(file).catch((error) => setStatus(error.message, true)));
bindDropZone('#xml-drop', ui.xmlInput, async (file) => loadMusicXml(await file.text(), file.name));
ui.convert.addEventListener('click', convertPdfToMusicXml);
ui.download.addEventListener('click', downloadMusicXml);
ui.play.addEventListener('click', () => alphaTabApi?.playPause());
ui.stop.addEventListener('click', () => alphaTabApi?.stop());
ui.speed.addEventListener('input', () => {
  ui.speedValue.textContent = `${ui.speed.value}%`;
  if (alphaTabApi) alphaTabApi.playbackSpeed = Number(ui.speed.value) / 100;
});
