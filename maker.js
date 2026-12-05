/* Supertape palette maker: the app's palette editor, on the same siren as
   the preset grid above it.

   PaletteMath is a line-for-line port of SpectrogramPalette.swift in the
   app (OKLab, blend, adjusted, random, trueRandom, the shader's ramp), so a
   palette made here looks and behaves as it would in the app. The editor
   below it follows SpectrogramPaletteEditor in SpectrogramColorsView.swift:
   the same buttons, the same spring-back sliders and the same ranges.

   Runs entirely in the page. Nothing is sent anywhere; Download builds the
   file in the browser. */
'use strict';

const PaletteMath = (() => {
  const TAU = 2 * Math.PI;

  /* A stop is [red, green, blue], sRGB, 0…1. */
  function linear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function encoded(c) {
    const v = Math.min(Math.max(c, 0), 1);
    return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  }

  /* Björn Ottosson's OKLab (2020, public domain), from and to sRGB. */
  function toLab([red, green, blue]) {
    const r = linear(red), g = linear(green), b = linear(blue);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return {
      l: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    };
  }
  const chroma = (lab) => Math.hypot(lab.a, lab.b);
  const hue = (lab) => Math.atan2(lab.b, lab.a);

  function linearRGB({ l, a, b }) {
    const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = l - 0.0894841775 * a - 1.2914855480 * b;
    const lc = l_ * l_ * l_, mc = m_ * m_ * m_, sc = s_ * s_ * s_;
    return [
      4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
      -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
      -0.0041960863 * lc - 0.7034186948 * mc + 1.7076147010 * sc,
    ];
  }
  const isInGamut = (lab) => linearRGB(lab).every((v) => v >= -1e-4 && v <= 1 + 1e-4);
  const labToStop = (lab) => linearRGB(lab).map(encoded);

  /* This lightness and hue, with as much of `c` as sRGB can show. */
  function inGamut(lightness, c, h) {
    if (lightness <= 0.001) return { l: 0, a: 0, b: 0 };
    if (lightness >= 0.999) return { l: 1, a: 0, b: 0 };
    const at = (x) => ({ l: lightness, a: x * Math.cos(h), b: x * Math.sin(h) });
    if (isInGamut(at(c))) return at(c);
    let low = 0, high = c;
    for (let i = 0; i < 20; i++) {
      const mid = (low + high) / 2;
      if (isInGamut(at(mid))) low = mid; else high = mid;
    }
    return at(low);
  }

  /* `count` colors from `quietest` to `loudest`, both kept exactly, the rest
     evenly spaced around the color wheel (OKLCh), the hue turning the
     shorter way unless `requestedTurn` says otherwise. */
  function blend(quietest, loudest, count, requestedTurn) {
    if (count <= 2) return [quietest, loudest].slice(0, Math.max(count, 0));
    const start = toLab(quietest), end = toLab(loudest);
    const startChroma = chroma(start), endChroma = chroma(end);
    const grey = 0.02;
    let startHue = hue(start), endHue = hue(end);
    if (startChroma < grey) startHue = endHue;
    if (endChroma < grey) endHue = startHue;
    let turn = endHue - startHue;
    if (turn > Math.PI) turn -= TAU;
    if (turn < -Math.PI) turn += TAU;
    if (requestedTurn !== undefined) turn = requestedTurn;
    return Array.from({ length: count }, (_, index) => {
      if (index === 0) return quietest;
      if (index === count - 1) return loudest;
      const t = index / (count - 1);
      return labToStop(inGamut(start.l + (end.l - start.l) * t,
                               startChroma + (endChroma - startChroma) * t,
                               startHue + turn * t));
    });
  }

  /* Every color moved together, in OKLab: lightness added, hue turned,
     colorfulness scaled. */
  function adjusted(colors, lightness = 0, hueTurn = 0, chromaScale = 1) {
    return colors.map((stop) => {
      if (lightness === 0 && hueTurn === 0 && chromaScale === 1) return stop;
      const lab = toLab(stop);
      return labToStop(inGamut(Math.min(Math.max(lab.l + lightness, 0), 1),
                               Math.max(chroma(lab) * chromaScale, 0),
                               hue(lab) + hueTurn));
    });
  }

  /* One end dark and the other light, either way round, everything else
     left to chance. */
  function random(count = 5, rand = Math.random) {
    const uniform = (lo, hi) => lo + rand() * (hi - lo);
    const startHue = uniform(0, TAU);
    const turn = uniform(TAU / 3, 2 * TAU / 3) * (rand() < 0.5 ? 1 : -1);
    const inverted = rand() < 0.5;
    const dark = { l: uniform(0.04, 0.18), c: uniform(0.04, 0.12) };
    const light = { l: uniform(0.84, 0.97), c: uniform(0.06, 0.18) };
    const [quiet, loud] = inverted ? [light, dark] : [dark, light];
    const quietest = labToStop(inGamut(quiet.l, quiet.c, startHue));
    const loudest = labToStop(inGamut(loud.l, loud.c, startHue + turn));
    return blend(quietest, loudest, count, turn);
  }

  /* Any colors at all. */
  function trueRandom(count = 5, rand = Math.random) {
    return Array.from({ length: count }, () =>
      [0, 1, 2].map(() => Math.floor(rand() * 256) / 255));
  }

  /* The shader's ramp: evenly spaced stops, mixed straight in sRGB. */
  function sample(colors, level) {
    const n = colors.length;
    if (level <= 0) return colors[0];
    if (level >= 1) return colors[n - 1];
    const at = level * (n - 1), i = Math.min(Math.floor(at), n - 2), t = at - i;
    const a = colors[i], b = colors[i + 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  const byte = (v) => Math.round(Math.min(Math.max(v, 0), 1) * 255);
  const hex = (stop) => '#' + stop.map((v) => byte(v).toString(16).padStart(2, '0')).join('').toUpperCase();
  function fromHex(text) {
    const m = /^#?([0-9a-f]{6})$/i.exec(text.trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => c / 255);
  }

  /* The app's own file, laid out as it writes one (pretty, keys sorted). */
  function fileText(name, colors) {
    return '{\n  "colors" : [\n' +
      colors.map((c) => `    "${hex(c)}"`).join(',\n') +
      '\n  ],\n  "format" : "supertape-spectrogram-colors",\n' +
      `  "name" : ${JSON.stringify(name)},\n  "version" : 1\n}\n`;
  }

  /* As the app tidies a shared name: one line, trimmed, at most 40. */
  function cleanName(text) {
    const one = text.replace(/\s+/g, ' ').trim();
    return Array.from(one).slice(0, 40).join('').trim();
  }

  return { blend, adjusted, random, trueRandom, sample, hex, fromHex, fileText, cleanName, byte };
})();

(() => {
  const root = document.getElementById('maker');
  if (!root || !root.querySelector('canvas').getContext) return;

  /* Each preset as the app starts a new palette from it: five colours sampled
     from its ramp (SpectrogramPalette.customColors(from:)), exported from the
     app's own code. */
  const PRESETS = [
    ['Amber', ['#02000C', '#21155C', '#892A5E', '#EB8D23', '#FFFADC']],
    ['Multicolor', ['#000002', '#AE0001', '#00FEBA', '#FFAAFE', '#FFFFFF']],
    ['Viridis', ['#440154', '#3B528A', '#21918C', '#5FC861', '#FDE725']],
    ['Night Vision', ['#000400', '#04280A', '#14781E', '#5ADC50', '#DCFFC8']],
    ['Ice', ['#00020A', '#0A1E50', '#1C5CA8', '#54BAE4', '#ECFAFF']],
    ['Bowser', ['#000000', '#5B0A03', '#B31F07', '#FD441D', '#FD8D83']],
    ['Violet', ['#11053B', '#61187C', '#BE38F3', '#E292FE', '#D9C9FE']],
    ['Blue Crush', ['#01C7FC', '#00A1D8', '#016E8F', '#00374A', '#000000']],
    ['Jungle', ['#010101', '#162E30', '#45694C', '#A99C62', '#B3B3B3']],
    ['Rainbow', ['#000000', '#003CC6', '#00E6C8', '#D2E10D', '#FF2800']],
    ['Bubblegum', ['#00FB78', '#1B65A5', '#BA5292', '#A9A763', '#D0FDA8']],
    ['Peach Fuzz', ['#387DB6', '#F36A76', '#F4B8EF', '#EEFD3A', '#0F70F1']],
    ['Neon Disco', ['#4E7A27', '#D38301', '#B92D5D', '#864FFE', '#93E3FD']],
    ['Jolly Rancher', ['#7ECCE6', '#00647A', '#5E0042', '#E44B2E', '#E32E77']],
    ['Psychedelic', ['#DB0D92', '#534F36', '#FC8D7A', '#728F2A', '#564E78']],
    ['Vibing', ['#000002', '#008CB4', '#F5EC00', '#864FFE', '#FFECD4']],
    ['Grayscale', ['#000000', '#404040', '#808080', '#BFBFBF', '#FFFFFF']],
    ['Paper', ['#FFFFFF', '#EFEFEF', '#B3B3B3', '#626262', '#0A0A0A']],
  ];
  /* Brightness +10 dB over the app's 76 dB level range, as in the grid. */
  const SHIFT = 10 / 76;
  const UNDO_LIMIT = 100;
  const M = PaletteMath;

  const canvas = root.querySelector('.maker-picture');
  const ramp = root.querySelector('.maker-ramp');
  const swatches = [...root.querySelectorAll('.swatches input')];
  const sliders = [...root.querySelectorAll('.jog input')];
  const presetMenu = root.querySelector('.maker-preset');
  const nameField = root.querySelector('.maker-name');
  const button = (act) => root.querySelector(`[data-act="${act}"]`);

  let colors = PRESETS[0][1].map(M.fromHex);
  let shown = colors;              // differs from `colors` while a slider is held
  let beforeEdit = null;           // the colors when a picker drag began
  let undoStack = [], redoStack = [];
  let levels = null;               // the siren, one byte a pixel

  for (const [name] of PRESETS) presetMenu.add(new Option(name, name));

  /* ── Drawing ── */

  const ctx = canvas.getContext('2d');
  const picture = ctx.createImageData(canvas.width, canvas.height);
  const pixels = new Uint32Array(picture.data.buffer);
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const pack = (c) => {
    const [r, g, b] = c.map(M.byte);
    return littleEndian ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
                        : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
  };

  function draw() {
    if (levels) {
      const lut = new Uint32Array(256);
      for (let v = 0; v < 256; v++) lut[v] = pack(M.sample(shown, Math.min(v / 255 + SHIFT, 1)));
      for (let i = 0; i < levels.length; i++) pixels[i] = lut[levels[i]];
      ctx.putImageData(picture, 0, 0);
    }
    const rctx = ramp.getContext('2d');
    const bar = rctx.createImageData(ramp.width, 1);
    const barPixels = new Uint32Array(bar.data.buffer);
    for (let x = 0; x < ramp.width; x++) barPixels[x] = pack(M.sample(shown, x / (ramp.width - 1)));
    rctx.putImageData(bar, 0, 0);
  }

  function sync() {
    shown = colors;
    swatches.forEach((input, i) => { input.value = M.hex(colors[i]).toLowerCase(); });
    button('undo').disabled = undoStack.length === 0;
    button('redo').disabled = redoStack.length === 0;
    draw();
  }

  const same = (a, b) => a.every((c, i) => M.hex(c) === M.hex(b[i]));

  function commit(next, previous = colors) {
    if (same(next, previous)) { colors = next; sync(); return; }
    undoStack.push(previous);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    redoStack = [];
    colors = next;
    sync();
  }

  /* ── Buttons ── */

  root.addEventListener('click', (event) => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    switch (act) {
      case 'randomize': commit(M.random(colors.length)); break;
      case 'true-random': commit(M.trueRandom(colors.length)); break;
      case 'flip': commit([...colors].reverse()); break;
      case 'blend': commit(M.blend(colors[0], colors[colors.length - 1], colors.length)); break;
      case 'undo':
        if (undoStack.length) { redoStack.push(colors); colors = undoStack.pop(); sync(); }
        break;
      case 'redo':
        if (redoStack.length) { undoStack.push(colors); colors = redoStack.pop(); sync(); }
        break;
      case 'download': download(); break;
    }
  });

  presetMenu.addEventListener('change', () => {
    const preset = PRESETS.find(([name]) => name === presetMenu.value);
    if (preset) commit(preset[1].map(M.fromHex));
    presetMenu.value = '';
  });

  /* ── Color pickers: every step of a drag shows; it's one undo step ── */

  swatches.forEach((input, i) => {
    input.addEventListener('input', () => {
      const stop = M.fromHex(input.value);
      if (!stop) return;
      if (!beforeEdit) beforeEdit = colors;
      colors = colors.map((c, j) => (j === i ? stop : c));
      shown = colors;
      draw();
    });
    input.addEventListener('change', () => {
      const previous = beforeEdit || colors;
      beforeEdit = null;
      const stop = M.fromHex(input.value);
      if (stop) commit(colors.map((c, j) => (j === i ? stop : c)), previous);
    });
  });

  /* ── Sliders: drag, let go, the change stays and the slider springs back ── */

  const amounts = {
    lightness: (v) => [v * 0.3, 0, 1],
    hue: (v) => [0, v * Math.PI, 1],
    chroma: (v) => [0, 0, Math.pow(2, v * 1.5)],
  };

  sliders.forEach((input) => {
    const amount = amounts[input.dataset.adjust];
    const label = input.closest('.jog').querySelector('output');
    let spring = 0;
    input.addEventListener('input', () => {
      cancelAnimationFrame(spring);
      const v = Number(input.value);
      shown = M.adjusted(colors, ...amount(v));
      label.textContent = v < 0 ? input.dataset.low : v > 0 ? input.dataset.high : '';
      draw();
    });
    input.addEventListener('change', () => {
      const v = Number(input.value);
      commit(M.adjusted(colors, ...amount(v)));
      label.textContent = '';
      const from = v, start = performance.now();
      const step = (now) => {
        const t = Math.min((now - start) / 220, 1);
        input.value = String(from * Math.pow(1 - t, 3));
        if (t < 1) spring = requestAnimationFrame(step); else input.value = '0';
      };
      spring = requestAnimationFrame(step);
    });
  });

  /* ── Download: the app's own file format, made here ── */

  function download() {
    const name = M.cleanName(nameField.value) || 'My Colors';
    const file = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-') + '.supertapecolors';
    const url = URL.createObjectURL(new Blob([M.fileText(name, colors)],
                                             { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = file;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /* ── The siren, loaded once the maker is close ── */

  function loadLevels() {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      const scratch = document.createElement('canvas');
      scratch.width = canvas.width;
      scratch.height = canvas.height;
      const sctx = scratch.getContext('2d', { willReadFrequently: true });
      sctx.drawImage(image, 0, 0);
      const rgba = sctx.getImageData(0, 0, scratch.width, scratch.height).data;
      levels = new Uint8Array(scratch.width * scratch.height);
      for (let i = 0; i < levels.length; i++) levels[i] = rgba[i * 4];
      root.classList.add('ready');
      draw();
    };
    image.src = root.dataset.levels;
  }

  root.hidden = false;
  sync();
  if ('IntersectionObserver' in window) {
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { watch.disconnect(); loadLevels(); }
    }, { rootMargin: '800px 0px' });
    watch.observe(root);
  } else {
    loadLevels();
  }
})();
