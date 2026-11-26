// Genera index.html y compositions/*.html del video 01 a partir de la voz.
// node build.mjs            (usa audio_meta.json si existe; si no, tiempos estimados)
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const W = 1080, H = 1920, FPS = 30;
const INK = "#2a1a12", YEL = "#ffd23f", RED = "#e63b2e";
const GAP = 0.28, TAIL = 2.2;

const LINES = [
  { id: "l1", text: "¡Mae, la cebolla lo hace llorar a propósito, para defenderse!" },
  { id: "l2", text: "Diay, soy el Chef Chino Artavia, y hoy le cuento el secreto." },
  { id: "l3", text: "Cuando usted corta la cebolla, rompe sus celditas, y sueltan un gas que vuela hasta sus ojos." },
  { id: "l4", text: "Los ojos se irritan, y para lavarse, ¡sueltan lágrimas!" },
  { id: "l5", text: "El truco de los chefs: un cuchillo bien afilado. Corta limpio, rompe menos celditas, y suelta menos gas." },
  { id: "l6", text: "Cortarla con un cuchillo sin filo es como aplastar un limón: ¡le salpica todo!" },
  { id: "l7", text: "¿Y el bonus? Métala al refri un rato antes: fría, suelta menos gas." },
  { id: "l8", text: "Sígame pa' más secretos de cocina. ¡Pura vida!" },
];
// Palabras resaltadas en amarillo en los subtítulos
const HOT = new Set(["cebolla", "llorar", "proposito", "defenderse", "chino", "artavia", "secreto", "celditas", "gas", "ojos", "irritan", "lagrimas", "afilado", "limpio", "menos", "filo", "limon", "salpica", "bonus", "refri", "fria", "secretos", "vida"]);

// ---------- tiempos ----------
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ']/g, "");
let meta = null;
if (fs.existsSync("audio_meta.json")) meta = JSON.parse(fs.readFileSync("audio_meta.json", "utf8"));

// Alineación sin modelo: pausas del audio = límites de frase; dentro, reparto por sílabas
function align(wav, tokens) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", wav, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
  const smp = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
  const HOP = 160; // 10 ms
  const rms = [];
  for (let i = 0; i * HOP < smp.length; i++) {
    let a = 0; const e = Math.min(smp.length, (i + 1) * HOP);
    for (let j = i * HOP; j < e; j++) a += smp[j] * smp[j];
    rms.push(Math.sqrt(a / HOP) / 32768);
  }
  const p95 = rms.slice().sort((a, b) => a - b)[Math.floor(rms.length * 0.95)];
  const sp = rms.map((x) => x > p95 * 0.08);
  const first = sp.indexOf(true), last = sp.lastIndexOf(true);
  const gaps = [];
  for (let i = first; i <= last; i++) {
    if (!sp[i]) { let j = i; while (j <= last && !sp[j]) j++; if (j - i >= 6) gaps.push([i, j]); i = j; }
  }
  // frases según la puntuación
  const phrases = []; let cur = [];
  tokens.forEach((tk, i) => { cur.push(tk); if (/[.,:!?]$/.test(tk) || i === tokens.length - 1) { phrases.push(cur); cur = []; } });
  const jf = wav.replace(/\.wav$/, ".json");
  if (fs.existsSync(jf)) {
    const sp2 = JSON.parse(fs.readFileSync(jf, "utf8"));
    if (sp2.length === phrases.length) {
      const syl2 = (w) => Math.max(1, (norm(w).replace(/200/, "doscientos").match(/[aeiouáéíóúü]+/g) || []).length) + 0.6;
      const words = [];
      phrases.forEach((ph, k) => {
        const a = sp2[k].start, b = sp2[k].end, tot = ph.reduce((s, w) => s + syl2(w), 0); let x = a;
        ph.forEach((w) => { const d = ((b - a) * syl2(w)) / tot; words.push({ text: w, start: +x.toFixed(3), end: +(x + d).toFixed(3) }); x += d; });
      });
      return { dur: +(smp.length / 16000).toFixed(3), words };
    }
  }
  const nb = Math.min(phrases.length - 1, gaps.length);
  const cuts = gaps.slice().sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, nb).sort((a, b) => a[0] - b[0]);
  // si hay menos pausas que frases, se unen las últimas frases
  while (phrases.length - 1 > cuts.length) { const x = phrases.pop(); phrases[phrases.length - 1].push(...x); }
  const spans = []; let st = first;
  cuts.forEach(([a, b]) => { spans.push([st, a]); st = b; });
  spans.push([st, last + 1]);
  const syl = (w) => Math.max(1, (norm(w).match(/[aeiouáéíóúü]+/g) || []).length) + 0.6;
  const words = [];
  phrases.forEach((ph, k) => {
    const [a, b] = spans[k]; const tot = ph.reduce((s, w) => s + syl(w), 0); let x = a;
    ph.forEach((w) => { const d = ((b - a) * syl(w)) / tot; words.push({ text: w, start: +(x / 100).toFixed(3), end: +((x + d) / 100).toFixed(3) }); x += d; });
  });
  return { dur: +(smp.length / 16000).toFixed(3), words };
}

let t = 0;
for (const L of LINES) {
  const tokens = L.text.split(/\s+/);
  const v = meta && (meta.voices || []).find((x) => x.id === L.id);
  const wav = `assets/voice/${L.id}.wav`;
  if ((!v || !v.words) && fs.existsSync(wav)) {
    L.src = wav;
    const al = align(wav, tokens);
    L.dur = al.dur;
    L.words = al.words;
  } else if (v && v.words && v.words.length) {
    L.dur = v.duration_s;
    L.src = v.path.replace(/^\.?\/?/, "");
    // emparejar por posición con nuestro texto (para conservar la ortografía)
    L.words = tokens.map((tk, i) => {
      const w = v.words[Math.min(i, v.words.length - 1)];
      return { text: tk, start: w.start, end: w.end };
    });
  } else {
    let x = 0.05;
    L.words = tokens.map((tk) => {
      const d = 0.09 + norm(tk).length * 0.062;
      const w = { text: tk, start: x, end: x + d };
      x += d + (/[.,:!?]$/.test(tk) ? 0.2 : 0.03);
      return w;
    });
    L.dur = x + 0.1;
  }
  L.start = +t.toFixed(3);
  L.end = +(t + L.dur).toFixed(3);
  t = L.end + GAP;
}
const TOTAL = +(LINES.at(-1).end + TAIL).toFixed(2);
const Lb = Object.fromEntries(LINES.map((l) => [l.id, l]));
// tiempo absoluto de la palabra n-ésima que coincide con txt en la línea
function at(id, txt, n = 0, edge = "start") {
  const L = Lb[id];
  const hits = L.words.filter((w) => norm(w.text) === norm(txt));
  if (!hits.length) throw new Error(`no word ${txt} in ${id}`);
  return +(L.start + hits[Math.min(n, hits.length - 1)][edge]).toFixed(3);
}
const r3 = (x) => +x.toFixed(3);

// ---------- planificación de planos ----------
const cutHookChef = r3(at("l1", "para") - 0.1);
const carIn = r3(at("l6", "es") - 0.05);
const carOut = r3(Lb.l6.end + GAP * 0.6);
const boardIn = r3(at("l7", "Métala") - 0.1);
const boardOut = r3(Lb.l7.end + GAP * 0.6);
const SHOTS = [
  { id: "onion", start: 0, end: cutHookChef },
  { id: "cells", start: r3(Lb.l3.start - 0.14), end: r3(Lb.l4.start - 0.08) },
  { id: "eye", start: r3(Lb.l4.start - 0.08), end: r3(Lb.l5.start - 0.08) },
  { id: "knives", start: r3(Lb.l5.start - 0.08), end: r3(Lb.l6.start - 0.05) },
  { id: "lemon", start: carIn, end: carOut },
  { id: "fridge", start: boardIn, end: boardOut },
];

// ---------- envolvente de la voz para la boca ----------
function envelope() {
  const n = Math.ceil(TOTAL * FPS) + 2;
  const v = new Array(n).fill(0);
  for (const L of LINES) {
    if (L.src && fs.existsSync(L.src)) {
      const raw = execFileSync("ffmpeg", ["-v", "error", "-i", L.src, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
      const s = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
      const hop = 16000 / FPS;
      const frames = [];
      for (let i = 0; i * hop < s.length; i++) {
        let acc = 0, c = 0;
        for (let j = Math.floor(i * hop); j < Math.min(s.length, (i + 1) * hop); j++) { acc += s[j] * s[j]; c++; }
        frames.push(Math.sqrt(acc / Math.max(1, c)) / 32768);
      }
      const peak = frames.slice().sort((a, b) => a - b)[Math.floor(frames.length * 0.95)] || 1;
      frames.forEach((f, i) => {
        const k = Math.round(L.start * FPS) + i;
        if (k < n) v[k] = Math.min(1, Math.max(0, (f / peak - 0.08) * 1.1));
      });
    } else {
      // sin audio: sílabas aproximadas
      for (const w of L.words) {
        const syl = Math.max(1, (norm(w.text).match(/[aeiouáéíóú]+/g) || []).length);
        const a = (L.start + w.start) * FPS, b = (L.start + w.end) * FPS;
        for (let k = Math.floor(a); k < b && k < n; k++) v[k] = Math.abs(Math.sin(((k - a) / (b - a)) * Math.PI * syl)) * 0.85;
      }
    }
  }
  return v.map((x) => +x.toFixed(2));
}
fs.mkdirSync("assets", { recursive: true });
fs.writeFileSync("assets/env.js", `window.VOICE_ENV={fps:${FPS},v:${JSON.stringify(envelope())}};\n`);

// ---------- utilidades HTML ----------
const scene = (id, css, body, js) => `<template>
  <style>
    #root { position: absolute; inset: 0; overflow: hidden; font-family: "Montserrat", sans-serif; }
${css}
  </style>
  <div id="root" data-composition-id="${id}" data-width="${W}" data-height="${H}">
${body}
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true });
${js}
      window.__timelines["${id}"] = tl;
    })();
  </script>
</template>
`;
fs.mkdirSync("compositions", { recursive: true });
const write = (f, s) => fs.writeFileSync(f, s);
const rel = (abs, s) => r3(abs - s); // tiempo local a una escena

const TITLE_CSS = `
    .t { position: absolute; left: 0; right: 0; text-align: center; font-family: "Archivo Black", "Montserrat", sans-serif;
         color: #fff; -webkit-text-stroke: 10px ${INK}; paint-order: stroke fill; letter-spacing: -0.01em; line-height: 0.98;
         text-shadow: 0 10px 0 rgba(42,26,18,0.35); }
    .t span { display: inline-block; }
    .y { color: ${YEL}; } .r { color: ${RED}; }`;

// ========== CHEF + COCINA (toda la película) ==========
{
  // tramos en que se ve al chef y su cámara (escala, x, y)
  const chefBeats = [
    { t: cutHookChef, cam: [1.16, 0, -30] }, // primer plano en el gancho
    { t: Lb.l2.start, cam: [1.0, 0, 0] },
    { t: Lb.l6.start - 0.05, cam: [1.1, -30, 70] },
    { t: Lb.l7.start - 0.05, cam: [1.04, 30, 30] },
    { t: Lb.l8.start - 0.05, cam: [1.0, 0, 0] },
  ];
  const pose = [
    [0, "rest"], [cutHookChef, "fingerUp"], [at("l2", "Diay"), "hat"], [at("l2", "hoy"), "explain"],
    [Lb.l3.start, "rest"], [Lb.l6.start, "explain"], [at("l6", "cuchillo"), "door"],
    [Lb.l7.start, "present"], [Lb.l8.start, "point"], [at("l8", "Pura"), "thumbs"],
  ].map(([a, b]) => [r3(a), b]);
  const face = [
    [0, "serious"], [cutHookChef, "serious"], [at("l2", "Diay"), "happy"], [at("l2", "secreto."), "sly"],
    [Lb.l6.start, "sly"], [at("l6", "sin"), "nope"], [Lb.l7.start, "wow"], [at("l7", "Métala") - 0.3, "happy"],
    [Lb.l8.start, "happy"],
  ].map(([a, b]) => [r3(a), b]);
  const talk = LINES.map((l) => [r3(l.start), r3(l.end)]);

  const camJs = chefBeats.map((b, i) => {
    const [s, x, y] = b.cam;
    // cada tramo entra con un pequeño empuje que se asienta en 0.5 s
    return `      tl.fromTo("#chef-cam", { scale: ${(s * 1.06).toFixed(3)}, x: ${x}, y: ${y} }, { scale: ${s}, x: ${x}, y: ${y}, duration: 0.55, ease: "expo.out" }, ${r3(b.t)});`;
  }).join("\n");
  const camBase = `      tl.set("#chef-cam", { scale: 1, x: 0, y: 0 }, 0);`;
  const pushEnd = `      tl.fromTo("#chef-cam", { scale: 1.0 }, { scale: 1.13, y: 120, duration: 1.4, ease: "power2.inOut" }, ${r3(at("l8", "Pura") - 0.6)});`;

  write("compositions/chef.html", scene("chef", `
    #chef-cam { position: absolute; inset: 0; transform-origin: 540px 820px; }
    #chef-kitchen { position: absolute; inset: 0; }
    #chef-fig { position: absolute; left: 40px; top: 300px; width: 1000px; height: 1500px; }
    #chef-fig svg { overflow: visible; }`,
`    <div id="chef-cam">
      <svg id="chef-kitchen" viewBox="0 0 1080 1920" width="1080" height="1920">
        <defs>
          <pattern id="tile" width="120" height="60" patternUnits="userSpaceOnUse">
            <rect width="120" height="60" fill="#f3eee5"/>
            <rect x="2" y="2" width="116" height="56" rx="6" fill="#faf7f1"/>
            <path d="M0 59 H120 M119 0 V60" stroke="#ddd3c3" stroke-width="3"/>
          </pattern>
          <pattern id="tile2" width="120" height="60" patternUnits="userSpaceOnUse" patternTransform="translate(60 0)">
            <rect width="120" height="60" fill="url(#tile)"/>
          </pattern>
          <linearGradient id="warm" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#ffd9a0" stop-opacity="0.35"/>
            <stop offset="1" stop-color="#ffd9a0" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <rect width="1080" height="1920" fill="url(#tile)"/>
        <rect width="1080" height="1920" fill="url(#warm)"/>
        <!-- repisa con frascos -->
        <rect x="-10" y="560" width="1100" height="26" rx="6" fill="#8a5a33" stroke="${INK}" stroke-width="7"/>
        <g stroke="${INK}" stroke-width="7" stroke-linejoin="round">
          <rect x="40" y="440" width="80" height="120" rx="14" fill="#e8b04a"/><rect x="48" y="420" width="64" height="26" rx="6" fill="#c0392b"/>
          <rect x="140" y="470" width="70" height="90" rx="12" fill="#7fae5a"/><rect x="146" y="452" width="58" height="22" rx="6" fill="#3d3d40"/>
          <rect x="880" y="450" width="74" height="110" rx="12" fill="#d96b3a"/><rect x="886" y="430" width="62" height="24" rx="6" fill="#3d3d40"/>
          <rect x="970" y="480" width="70" height="80" rx="12" fill="#f0e6cf"/><rect x="976" y="462" width="58" height="22" rx="6" fill="#c0392b"/>
        </g>
        <!-- barra con ollas de cobre colgando -->
        <rect x="-10" y="180" width="1100" height="16" rx="8" fill="#6b6f74" stroke="${INK}" stroke-width="6"/>
        <g stroke="${INK}" stroke-width="7" stroke-linejoin="round" fill="#c8733f">
          <path d="M70 196 V230"/><circle cx="70" cy="310" r="80"/><circle cx="70" cy="310" r="56" fill="#d98a52"/>
          <path d="M1010 196 V226"/><circle cx="1010" cy="300" r="72"/><circle cx="1010" cy="300" r="50" fill="#d98a52"/>
          <path d="M175 196 V240" /><rect x="152" y="240" width="46" height="150" rx="20" fill="#9aa2a8"/>
          <path d="M900 196 V236" /><path d="M870 236 h60 l-10 120 h-40 z" fill="#9aa2a8"/>
        </g>
        <!-- mesón de acero detrás del chef -->
        <rect x="-10" y="1440" width="1100" height="500" fill="#b9c0c6" stroke="${INK}" stroke-width="8"/>
        <rect x="-10" y="1440" width="1100" height="40" fill="#d5dade" stroke="${INK}" stroke-width="8"/>
        <g stroke="${INK}" stroke-width="7" stroke-linejoin="round">
          <ellipse cx="120" cy="1430" rx="70" ry="34" fill="#e2412f"/><ellipse cx="200" cy="1440" rx="56" ry="30" fill="#e85a3c"/>
          <path d="M930 1460 q40 -120 90 -110 q-10 70 -60 110 z" fill="#6aa84f"/><path d="M890 1460 q10 -100 70 -120 q10 60 -40 120 z" fill="#5d9443"/>
        </g>
      </svg>
      <div id="chef-fig"></div>
    </div>`,
`      const rig = window.ChefRig.mount(document.getElementById("chef-fig"));
      const keys = { pose: ${JSON.stringify(pose)}, face: ${JSON.stringify(face)}, talk: ${JSON.stringify(talk)} };
      const P = { t: 0 };
      rig.render(0, keys, window.VOICE_ENV, 0);
      tl.to(P, { t: ${TOTAL}, duration: ${TOTAL}, ease: "none", onUpdate: () => rig.render(P.t, keys, window.VOICE_ENV, P.t) }, 0);
${camBase}
${camJs}
${pushEnd}`));
}

// ========== PANELES (B-roll) ==========
function rng(seed) { let a = seed; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ONI = "#f6e7c8", ONI_S = "#d9a35a", ONI_L = "#c78a3e", GAS = "#9ad46b", GAS_D = "#6fb446", GRN = "#2fa36b", LEM = "#ffe14d";
// cebolla entera con cara opcional (envuelta para poder animar x/y)
const ONION = (id, cx, cy, s = 1, face = "") => `<g id="${id}"><g transform="translate(${cx} ${cy}) scale(${s})" stroke="${INK}" stroke-width="${(9 / s).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round">
  <path d="M0 -200 Q-30 -150 -60 -130 Q-200 -80 -200 40 Q-200 190 0 200 Q200 190 200 40 Q200 -80 60 -130 Q30 -150 0 -200 Z" fill="${ONI_S}"/>
  <path d="M0 -190 Q-120 -60 -100 180 M0 -190 Q120 -60 100 180 M0 -190 L0 200" fill="none" stroke="${ONI_L}" stroke-width="${(7 / s).toFixed(1)}"/>
  <path d="M-10 -200 Q-20 -250 -40 -270 M10 -200 Q20 -250 30 -280" fill="none" stroke="#7a5a2a" stroke-width="${(10 / s).toFixed(1)}"/>
  <path d="M-30 196 L-40 230 M0 200 L0 240 M30 196 L42 228" fill="none" stroke="#7a5a2a" stroke-width="${(7 / s).toFixed(1)}"/>
  ${face}
</g></g>`;
const ANGRY = `<g stroke="${INK}"><ellipse cx="-62" cy="10" rx="26" ry="32" fill="#fff" stroke-width="7"/><ellipse cx="62" cy="10" rx="26" ry="32" fill="#fff" stroke-width="7"/>
  <circle cx="-56" cy="18" r="13" fill="${INK}" stroke="none"/><circle cx="56" cy="18" r="13" fill="${INK}" stroke="none"/>
  <path d="M-100 -40 L-30 -14 M100 -40 L30 -14" stroke-width="14"/><path d="M-40 90 Q0 60 40 90" fill="none" stroke-width="10"/></g>`;
// nube de gas
const CLOUD = (id, x, y, s = 1, op = 0) => `<g id="${id}" opacity="${op}"><g transform="translate(${x} ${y}) scale(${s})"><path d="M-80 30 Q-110 -10 -70 -30 Q-60 -80 -10 -70 Q20 -110 60 -70 Q110 -70 100 -20 Q130 20 80 40 Z" fill="${GAS}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/><path d="M-40 -20 q10 -12 22 0" stroke="${GAS_D}" stroke-width="7" fill="none" stroke-linecap="round"/></g></g>`;
const CHECK = (id, x, y, ok) => `<g id="${id}"><g transform="translate(${x} ${y})"><circle r="62" fill="${ok ? GRN : RED}" stroke="${INK}" stroke-width="9"/>${ok ? `<path d="M-28 2 L-6 24 L30 -22" stroke="#fff" stroke-width="16" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : `<path d="M-24 -24 L24 24 M24 -24 L-24 24" stroke="#fff" stroke-width="16" stroke-linecap="round"/>`}</g></g>`;
const KNIFE = (id, x, y, rot, sharp) => `<g id="${id}"><g transform="translate(${x} ${y}) rotate(${rot})" stroke="${INK}" stroke-width="9" stroke-linejoin="round">
  <path d="M0 0 L420 0 Q460 0 470 40 L0 60 Z" fill="${sharp ? "#e8eef2" : "#a3a7aa"}"/>
  ${sharp ? `<path d="M40 14 L400 14" stroke="#fff" stroke-width="8" fill="none"/>` : `<path d="M60 58 l20 -8 l20 8 l20 -8 l20 8 l20 -8 l20 8 l20 -8 l20 8 l20 -8 l20 8" fill="none" stroke-width="6"/>`}
  <rect x="-210" y="0" width="210" height="64" rx="24" fill="#2e2e33"/><circle cx="-150" cy="32" r="8" fill="#b9c0c6"/><circle cx="-70" cy="32" r="8" fill="#b9c0c6"/>
</g></g>`;

// ----- onion: el gancho (cebolla enojada soltando gas) -----
{
  const S = SHOTS.find((s) => s.id === "onion");
  const D = r3(S.end - S.start);
  write("compositions/onion.html", scene("onion", `
    #on-cam { position: absolute; inset: 0; transform-origin: 540px 1000px; }`,
`    <div id="on-cam">
      <svg viewBox="0 0 1080 1920" width="1080" height="1920" style="position:absolute;inset:0;overflow:visible">
        <rect width="1080" height="1920" fill="#e7f3d9"/>
        <rect x="60" y="1180" width="960" height="120" rx="40" fill="#c08a55" stroke="${INK}" stroke-width="10"/>
        <path d="M120 1220 q300 -20 840 10" stroke="#a8743f" stroke-width="6" fill="none"/>
        ${ONION("on-oni", 540, 960, 1.05, ANGRY)}
        ${CLOUD("on-g1", 300, 720, 1.1)}${CLOUD("on-g2", 790, 650, 1.3)}${CLOUD("on-g3", 520, 560, 0.9)}${CLOUD("on-g4", 220, 520, 0.8)}${CLOUD("on-g5", 860, 460, 0.8)}
      </svg>
    </div>`,
`      tl.fromTo("#on-oni", { scaleY: 0.92, scaleX: 1.06, svgOrigin: "540 1170" }, { scaleY: 1, scaleX: 1, duration: 0.25, ease: "back.out(3)", repeat: ${Math.max(0, Math.floor(D / 0.5) - 1)}, yoyo: true, repeatDelay: 0.25 }, 0);
      [0.0, 0.2, 0.45, 0.7, 0.95].forEach((t, i) => {
        tl.fromTo("#on-g" + (i + 1), { opacity: i < 2 ? 1 : 0, y: 0, scale: 0.6, svgOrigin: "540 900" }, { opacity: 1, y: -160, scale: 1, duration: 1.2, ease: "power1.out" }, t);
      });
      tl.fromTo("#on-cam", { scale: 1 }, { scale: 1.08, duration: ${D}, ease: "power2.out" }, 0);`));
}

// ----- cells: al cortar se rompen las celditas -----
{
  const S = SHOTS.find((s) => s.id === "cells");
  const D = r3(S.end - S.start);
  const tCel = rel(at("l3", "celditas,"), S.start), tGas = rel(at("l3", "gas"), S.start), tOjo = rel(at("l3", "ojos."), S.start);
  const R = rng(51);
  let cells = "";
  const pops = [];
  for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
    const x = 150 + c * 150 + (r % 2) * 40, y = 820 + r * 90;
    const cut = c === 2 || c === 3;
    cells += `<rect id="ce-c${r}${c}" x="${x - 66}" y="${y - 38}" width="132" height="76" rx="30" fill="#fbf1d8" stroke="${INK}" stroke-width="6"/>`;
    if (cut) pops.push({ id: `ce-c${r}${c}`, x, y, t: tCel - 0.6 + r * 0.08 + (c - 2) * 0.05 });
  }
  const gas = Array.from({ length: 18 }, (_, i) => ({ x: 450 + R() * 180, y: 900 + R() * 300, dx: (R() - 0.5) * 360, t: tCel - 0.3 + R() * 1.6 }));
  write("compositions/cells.html", scene("cells", TITLE_CSS + `
    #ce-cam { position: absolute; inset: 0; }
    #ce-t1 { top: 215px; font-size: 84px; }
    .tag { position: absolute; font: 900 50px/1 "Archivo Black", sans-serif; color: ${INK}; background: #fff; border: 7px solid ${INK}; border-radius: 16px; padding: 10px 20px 14px; }
    #ce-tag1 { left: 70px; top: 600px; background: #fbf1d8; }
    #ce-tag2 { left: 640px; top: 560px; background: ${GAS}; }`,
`    <div id="ce-cam">
      <svg viewBox="0 0 1080 1920" width="1080" height="1920" style="position:absolute;inset:0;overflow:visible">
        <rect width="1080" height="1920" fill="#fff8e8"/>
        <circle cx="540" cy="1000" r="460" fill="#f6e7c8" stroke="${INK}" stroke-width="12"/>
        <g>${cells}</g>
        <g id="ce-knife">${KNIFE("ce-k", 400, 380, 90, true)}</g>
        <g>${gas.map((g, i) => `<circle id="ce-g${i}" cx="${g.x.toFixed(0)}" cy="${g.y.toFixed(0)}" r="${(16 + (i % 3) * 6)}" fill="${GAS}" stroke="${INK}" stroke-width="4" opacity="0"/>`).join("")}</g>
        <!-- ojo arriba -->
        <g id="ce-eye" opacity="0" transform="translate(540 420)">
          <path d="M-150 0 Q0 -110 150 0 Q0 110 -150 0 Z" fill="#fff" stroke="${INK}" stroke-width="9"/>
          <circle r="48" fill="#7b5230" stroke="${INK}" stroke-width="6"/><circle r="22" fill="${INK}"/><circle cx="12" cy="-12" r="8" fill="#fff"/>
        </g>
      </svg>
    </div>
    <div id="ce-t1" class="t">AL CORTARLA…</div>
    <div id="ce-tag1" class="tag">CELDITAS</div>
    <div id="ce-tag2" class="tag">GAS</div>`,
`      tl.fromTo("#ce-cam", { y: 1920 }, { y: 0, duration: 0.45, ease: "expo.out" }, 0);
      tl.fromTo("#ce-t1", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.18 }, 0.3);
      tl.fromTo("#ce-tag1", { opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1, duration: 0.25, ease: "back.out(2)" }, ${r3(Math.max(0.5, tCel - 0.25))});
      tl.fromTo("#ce-knife", { y: -500 }, { y: 0, duration: 0.5, ease: "power3.in" }, ${r3(Math.max(0.5, tCel - 0.9))});
      tl.to("#ce-knife", { y: 1500, duration: 0.7, ease: "power2.in" }, ${r3(Math.max(1.0, tCel - 0.4))});
      ${JSON.stringify(pops)}.forEach((p) => {
        tl.to("#" + p.id, { scale: 1.3, svgOrigin: p.x + " " + p.y, duration: 0.08 }, p.t);
        tl.to("#" + p.id, { scale: 0.2, opacity: 0, duration: 0.12 }, p.t + 0.08);
      });
      ${JSON.stringify(gas)}.forEach((g, i) => {
        tl.fromTo("#ce-g" + i, { opacity: 0, x: 0, y: 0 }, { opacity: 0.95, x: g.dx * 0.4, y: -(g.y - 470) * 0.85, duration: 1.4, ease: "power1.out" }, g.t);
      });
      tl.fromTo("#ce-tag2", { opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1, duration: 0.25, ease: "back.out(2)" }, ${r3(tGas - 0.15)});
      tl.fromTo("#ce-eye", { opacity: 0, scale: 0.4, svgOrigin: "540 420" }, { opacity: 1, scale: 1, duration: 0.35, ease: "back.out(2)" }, ${r3(tOjo - 0.35)});
      tl.set("#ce-knife", { y: -500 }, 0);
      tl.set("#ce-knife", { opacity: 0 }, ${r3(Math.max(1.0, tCel - 0.4) + 0.7)});`));
}

// ----- eye: el ojo se irrita y llora -----
{
  const S = SHOTS.find((s) => s.id === "eye");
  const D = r3(S.end - S.start);
  const tIrr = rel(at("l4", "irritan,"), S.start), tLav = rel(at("l4", "lavarse,"), S.start), tLag = rel(at("l4", "lágrimas!"), S.start);
  const tears = Array.from({ length: 8 }, (_, i) => ({ side: i % 2, t: tLag - 0.35 + i * 0.13 }));
  write("compositions/eye.html", scene("eye", TITLE_CSS + `
    #ey-cam { position: absolute; inset: 0; transform-origin: 540px 800px; }
    #ey-t1 { top: 215px; font-size: 84px; }
    #ey-t2 { top: 215px; font-size: 104px; }`,
`    <div id="ey-cam">
      <svg viewBox="0 0 1080 1920" width="1080" height="1920" style="position:absolute;inset:0;overflow:visible">
        <rect width="1080" height="1920" fill="#dff1fb"/>
        ${CLOUD("ey-gas", 540, 560, 1.6, 1)}
        <g id="ey-ball"><g transform="translate(540 820)">
          <path id="ey-white" d="M-330 0 Q0 -250 330 0 Q0 250 -330 0 Z" fill="#fff" stroke="${INK}" stroke-width="12"/>
          <g id="ey-red" opacity="0" stroke="#e8402f" stroke-width="7" fill="none" stroke-linecap="round">
            <path d="M-300 0 q40 -10 70 -40 q20 20 50 10"/><path d="M300 0 q-40 -12 -70 -36 q-20 18 -50 10"/><path d="M-250 70 q50 -10 80 -40"/><path d="M250 70 q-50 -10 -80 -40"/>
          </g>
          <circle r="110" fill="#7b5230" stroke="${INK}" stroke-width="9"/><circle r="52" fill="${INK}"/><circle cx="28" cy="-30" r="18" fill="#fff"/>
        </g></g>
        <g>${tears.map((t, i) => `<g transform="translate(${t.side ? 860 : 220} 830)"><path id="ey-tr${i}" d="M0 -40 Q30 0 0 30 Q-30 0 0 -40 Z" fill="#5bb8f0" stroke="${INK}" stroke-width="6" opacity="0"/></g>`).join("")}</g>
      </svg>
    </div>
    <div id="ey-t1" class="t">LOS OJOS<br>SE <span class="y">IRRITAN</span></div>
    <div id="ey-t2" class="t">¡A <span class="y">LAVAR</span>!</div>`,
`      tl.fromTo("#ey-cam", { x: 1080 }, { x: 0, duration: 0.4, ease: "expo.out" }, 0);
      tl.fromTo("#ey-ball", { scaleY: 1, svgOrigin: "540 820" }, { scaleY: 1, duration: 0.01 }, 0);
      tl.fromTo("#ey-gas", { y: -400, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: "power2.out" }, 0.2);
      tl.fromTo("#ey-t1", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.18 }, 0.25);
      tl.fromTo("#ey-red", { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${r3(Math.max(0.4, tIrr))});
      tl.to("#ey-ball", { scaleY: 0.55, duration: 0.25, ease: "power2.inOut" }, ${r3(Math.max(0.5, tIrr + 0.1))});
      tl.to("#ey-t1", { opacity: 0, duration: 0.12 }, ${r3(tLav - 0.3)});
      tl.fromTo("#ey-t2", { opacity: 0, scale: 1.4 }, { opacity: 1, scale: 1, duration: 0.2, ease: "power4.out" }, ${r3(tLav - 0.25)});
      ${JSON.stringify(tears)}.forEach((t, i) => {
        tl.fromTo("#ey-tr" + i, { opacity: 1, y: 0, scale: 0.4 }, { y: 520, scale: 1, duration: 0.7, ease: "power2.in" }, t.t);
        tl.set("#ey-tr" + i, { opacity: 0 }, t.t + 0.7);
      });
      tl.to("#ey-gas", { x: 700, opacity: 0, duration: 0.5, ease: "power2.in" }, ${r3(tLag + 0.2)});
      tl.set("#ey-t2", { opacity: 0 }, 0);`));
}

// ----- knives: cuchillo afilado vs sin filo -----
{
  const S = SHOTS.find((s) => s.id === "knives");
  const D = r3(S.end - S.start);
  const tAfi = rel(at("l5", "afilado."), S.start), tLim = rel(at("l5", "limpio,"), S.start), tMen = rel(at("l5", "menos", 1), S.start);
  write("compositions/knives.html", scene("knives", TITLE_CSS + `
    #kn-cam { position: absolute; inset: 0; }
    #kn-t1 { top: 215px; font-size: 76px; }
    #kn-t2 { top: 400px; font-size: 64px; }`,
`    <div id="kn-cam">
      <svg viewBox="0 0 1080 1920" width="1080" height="1920" style="position:absolute;inset:0;overflow:visible">
        <rect width="1080" height="1920" fill="#fff4e0"/>
        <line x1="540" y1="560" x2="540" y2="1300" stroke="${INK}" stroke-width="6" stroke-dasharray="20 18"/>
        <rect x="40" y="1160" width="480" height="70" rx="26" fill="#c08a55" stroke="${INK}" stroke-width="9"/>
        <rect x="560" y="1160" width="480" height="70" rx="26" fill="#c08a55" stroke="${INK}" stroke-width="9"/>
        <!-- izquierda: corte limpio -->
        <g id="kn-l">
          <path d="M120 1160 Q120 980 280 980 L280 1160 Z" fill="${ONI}" stroke="${INK}" stroke-width="9"/>
          <path d="M300 1160 L300 980 Q460 980 460 1160 Z" fill="${ONI}" stroke="${INK}" stroke-width="9"/>
          <path d="M150 1160 Q150 1010 280 1010 M180 1160 Q180 1040 280 1040 M330 1160 Q330 1010 300 1010" stroke="${ONI_S}" stroke-width="5" fill="none"/>
        </g>
        ${KNIFE("kn-sharp", 330, 690, 90, true)}
        ${CLOUD("kn-gl", 290, 880, 0.55)}
        ${CHECK("kn-ok", 290, 1350, true)}
        <!-- derecha: aplastada -->
        <g id="kn-r"><path d="M600 1160 Q620 1050 690 1040 Q760 1080 790 1030 Q870 1050 880 1100 Q960 1080 990 1160 Z" fill="${ONI}" stroke="${INK}" stroke-width="9"/>
          <circle cx="650" cy="1110" r="10" fill="#e8f3c8" stroke="${INK}" stroke-width="3"/><circle cx="930" cy="1120" r="12" fill="#e8f3c8" stroke="${INK}" stroke-width="3"/></g>
        ${KNIFE("kn-dull", 800, 690, 90, false)}
        ${CLOUD("kn-g1", 700, 860, 1.0)}${CLOUD("kn-g2", 900, 780, 1.1)}${CLOUD("kn-g3", 800, 640, 0.9)}
        ${CHECK("kn-no", 800, 1350, false)}
      </svg>
    </div>
    <div id="kn-t1" class="t">CUCHILLO BIEN <span class="y">AFILADO</span></div>
    <div id="kn-t2" class="t">MENOS <span class="y">GAS</span></div>`,
`      tl.fromTo("#kn-cam", { x: -1080 }, { x: 0, duration: 0.4, ease: "expo.out" }, 0);
      tl.fromTo("#kn-t1", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.18 }, ${r3(Math.max(0.3, tAfi - 0.9))});
      tl.fromTo("#kn-sharp", { y: -260 }, { y: 0, duration: 0.25, ease: "power3.in" }, ${r3(Math.max(0.5, tLim - 0.6))});
      tl.fromTo("#kn-l", { x: 0 }, { x: 0, duration: 0.01 }, 0);
      tl.fromTo("#kn-dull", { y: -260 }, { y: 120, duration: 0.45, ease: "power1.in" }, ${r3(Math.max(0.6, tLim - 0.3))});
      tl.fromTo("#kn-r", { scaleY: 1.6, svgOrigin: "800 1160" }, { scaleY: 1, duration: 0.35, ease: "power2.in" }, ${r3(Math.max(0.6, tLim - 0.2))});
      tl.fromTo("#kn-gl", { opacity: 0, y: 40 }, { opacity: 1, y: -60, duration: 0.9, ease: "power1.out" }, ${r3(Math.max(0.8, tLim - 0.3))});
      ["#kn-g1", "#kn-g2", "#kn-g3"].forEach((g, i) => tl.fromTo(g, { opacity: 0, y: 40, scale: 0.6, svgOrigin: "800 900" }, { opacity: 1, y: -60, scale: 1, duration: 0.9, ease: "power1.out" }, ${r3(Math.max(0.8, tLim))} + i * 0.12));
      tl.fromTo("#kn-ok", { scale: 0, svgOrigin: "290 1350" }, { scale: 1, duration: 0.3, ease: "back.out(3)" }, ${r3(tMen - 0.2)});
      tl.fromTo("#kn-no", { scale: 0, svgOrigin: "800 1350" }, { scale: 1, duration: 0.3, ease: "back.out(3)" }, ${r3(tMen)});
      tl.fromTo("#kn-t2", { opacity: 0, scale: 1.4 }, { opacity: 1, scale: 1, duration: 0.2, ease: "power4.out" }, ${r3(tMen - 0.15)});
      tl.set("#kn-t2", { opacity: 0 }, 0);`));
}

// ----- lemon: aplastar un limón -----
{
  const S = SHOTS.find((s) => s.id === "lemon");
  const D = r3(S.end - S.start);
  const tApl = rel(at("l6", "aplastar"), S.start), tSal = rel(at("l6", "salpica"), S.start);
  const hit = r3(Math.max(0.5, tApl + 0.25));
  const R = rng(61);
  const drops = Array.from({ length: 22 }, () => { const a = -Math.PI * (0.05 + R() * 0.9); const d = 220 + R() * 380; return { dx: Math.cos(a) * d, dy: Math.sin(a) * d, r: 12 + R() * 14 }; });
  write("compositions/lemon.html", scene("lemon", TITLE_CSS + `
    #le-world { position: absolute; inset: 0; }
    #le-t1 { top: 215px; font-size: 84px; }
    #le-t2 { top: 380px; font-size: 110px; }`,
`    <div id="le-world">
      <svg viewBox="0 0 1080 1920" width="1080" height="1920" style="position:absolute;inset:0;overflow:visible">
        <rect width="1080" height="1920" fill="#fff6c9"/>
        <rect x="80" y="1120" width="920" height="90" rx="30" fill="#c08a55" stroke="${INK}" stroke-width="10"/>
        <g id="le-lemon"><g transform="translate(540 1010)" stroke="${INK}" stroke-width="10" stroke-linejoin="round">
          <path d="M-190 0 Q-200 -90 -110 -110 Q0 -150 110 -110 Q200 -90 190 0 Q200 90 110 110 Q0 150 -110 110 Q-200 90 -190 0 Z" fill="${LEM}"/>
          <path d="M-190 0 L-225 -10 L-225 10 Z M190 0 L225 -10 L225 10 Z" fill="${LEM}"/>
          <ellipse cx="-70" cy="-60" rx="40" ry="16" fill="#fff59a" stroke="none"/>
        </g></g>
        <g id="le-splat" opacity="0"><g transform="translate(540 1100)" stroke="${INK}" stroke-width="10" stroke-linejoin="round">
          <path d="M-280 20 Q-300 -40 -200 -50 Q-120 -90 -40 -60 Q60 -100 140 -60 Q260 -70 280 10 Z" fill="${LEM}"/>
        </g></g>
        <g>${drops.map((d, i) => `<circle id="le-d${i}" cx="540" cy="1020" r="${d.r.toFixed(0)}" fill="#fff07a" stroke="${INK}" stroke-width="4" opacity="0"/>`).join("")}</g>
        <!-- mazo -->
        <g id="le-mallet"><g stroke="${INK}" stroke-width="10" stroke-linejoin="round">
          <rect x="420" y="520" width="240" height="140" rx="30" fill="#b9c0c6"/>
          <rect x="520" y="300" width="40" height="230" rx="16" fill="#c8894e"/>
        </g></g>
      </svg>
      <div id="le-t1" class="t">CUCHILLO SIN FILO =</div>
      <div id="le-t2" class="t">¡<span class="y">SALPICA</span> TODO!</div>
    </div>`,
`      tl.fromTo("#le-world", { clipPath: "circle(0% at 540px 960px)" }, { clipPath: "circle(120% at 540px 960px)", duration: 0.35, ease: "power2.out" }, 0);
      tl.fromTo("#le-t1", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.18 }, 0.3);
      tl.fromTo("#le-mallet", { y: -300 }, { y: -360, duration: 0.3, ease: "power2.out" }, ${r3(Math.max(0.2, hit - 0.55))});
      tl.to("#le-mallet", { y: 330, duration: 0.22, ease: "power4.in" }, ${r3(hit - 0.22)});
      tl.to("#le-mallet", { y: 120, duration: 0.4, ease: "power2.out" }, ${r3(hit + 0.05)});
      tl.set("#le-lemon", { opacity: 0 }, ${hit});
      tl.set("#le-splat", { opacity: 1 }, ${hit});
      ${JSON.stringify(drops)}.forEach((d, i) => {
        tl.fromTo("#le-d" + i, { opacity: 1, x: 0, y: 0, scale: 0.4 }, { x: d.dx, y: d.dy, scale: 1, duration: 0.45, ease: "power2.out" }, ${hit} + i * 0.005);
        tl.to("#le-d" + i, { y: d.dy + 600, duration: 0.6, ease: "power2.in" }, ${hit} + 0.45);
        tl.set("#le-d" + i, { opacity: 0 }, ${hit} + 1.05);
      });
      [[0,-14],[0,8],[0,-4],[0,0]].forEach(([x,y],i)=>tl.to("#le-world",{y,duration:0.04,ease:"none"},${hit}+i*0.04));
      tl.fromTo("#le-t2", { opacity: 0, scale: 1.5, rotation: -6 }, { opacity: 1, scale: 1, rotation: -4, duration: 0.2, ease: "power4.out" }, ${r3(Math.max(hit, tSal - 0.15))});
      tl.set(["#le-t2", "#le-splat"], { opacity: 0 }, 0);`));
}

// ----- fridge: la cebolla fría -----
{
  const S = SHOTS.find((s) => s.id === "fridge");
  const D = r3(S.end - S.start);
  const tRef = rel(at("l7", "refri"), S.start), tFri = rel(at("l7", "fría"), S.start);
  write("compositions/fridge.html", scene("fridge", TITLE_CSS + `
    #fz-cam { position: absolute; inset: 0; }
    .chk { position: absolute; left: 110px; font: 900 64px/1 "Archivo Black", sans-serif; color: #fff; -webkit-text-stroke: 9px ${INK}; paint-order: stroke fill; display: flex; align-items: center; gap: 26px; }
    .chk i { display: inline-block; width: 86px; height: 86px; border-radius: 18px; background: ${YEL}; border: 8px solid ${INK}; position: relative; }
    .chk i::after { content: ""; position: absolute; left: 22px; top: 6px; width: 24px; height: 46px; border: solid ${INK}; border-width: 0 12px 12px 0; transform: rotate(45deg); }
    #fz-c1 { top: 215px; } #fz-c2 { top: 335px; }`,
`    <div id="fz-cam">
      <svg viewBox="0 0 1080 1920" width="1080" height="1920" style="position:absolute;inset:0;overflow:visible">
        <rect width="1080" height="1920" fill="#e3f2fb"/>
        <rect x="260" y="520" width="560" height="760" rx="40" fill="#f4f7f9" stroke="${INK}" stroke-width="12"/>
        <rect x="290" y="550" width="500" height="700" rx="26" fill="#cfe9f7" stroke="${INK}" stroke-width="7"/>
        <path d="M300 800 H780 M300 1030 H780" stroke="${INK}" stroke-width="7"/>
        ${ONION("fz-oni", 540, 905, 0.45)}
        <g id="fz-snow" fill="#fff" stroke="${INK}" stroke-width="4">
          ${[[360, 640], [700, 660], [400, 960], [690, 950], [540, 1150], [360, 1170]].map(([x, y]) => `<g transform="translate(${x} ${y})"><path d="M0 -26 V26 M-22 -13 L22 13 M-22 13 L22 -13" stroke="#5bb8f0" stroke-width="7" stroke-linecap="round"/></g>`).join("")}
        </g>
        <g id="fz-door"><rect x="260" y="520" width="560" height="760" rx="40" fill="#f4f7f9" stroke="${INK}" stroke-width="12"/>
          <rect x="740" y="760" width="26" height="240" rx="12" fill="#b9c0c6" stroke="${INK}" stroke-width="6"/></g>
        <!-- termómetro -->
        <g id="fz-th" transform="translate(910 900)" stroke="${INK}" stroke-width="8">
          <rect x="-22" y="-200" width="44" height="240" rx="22" fill="#fff"/><circle cy="70" r="44" fill="#5bb8f0"/>
          <rect id="fz-merc" x="-10" y="-60" width="20" height="120" fill="#5bb8f0" stroke="none"/>
        </g>
      </svg>
    </div>
    <div id="fz-c1" class="chk"><i></i><span>CUCHILLO AFILADO</span></div>
    <div id="fz-c2" class="chk"><i></i><span style="color:${YEL}">CEBOLLA FRÍA</span></div>`,
`      tl.fromTo("#fz-cam", { y: 1920 }, { y: 0, duration: 0.4, ease: "expo.out" }, 0);
      tl.fromTo("#fz-c1", { opacity: 0, x: -60 }, { opacity: 1, x: 0, duration: 0.3, ease: "expo.out" }, 0.3);
      tl.fromTo("#fz-door", { scaleX: 1, svgOrigin: "260 900" }, { scaleX: 0.08, duration: 0.4, ease: "power2.inOut" }, ${r3(Math.max(0.4, tRef - 0.4))});
      tl.fromTo("#fz-oni", { y: -700, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: "back.out(1.6)" }, ${r3(Math.max(0.5, tRef - 0.1))});
      tl.fromTo("#fz-snow", { opacity: 0, scale: 0.6, svgOrigin: "540 900" }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(2)" }, ${r3(Math.max(0.7, tRef + 0.2))});
      tl.fromTo("#fz-merc", { attr: { y: -150, height: 210 } }, { attr: { y: 10, height: 50 }, duration: 0.9, ease: "power2.inOut" }, ${r3(Math.max(0.7, tRef + 0.2))});
      tl.fromTo("#fz-c2", { opacity: 0, x: -60 }, { opacity: 1, x: 0, duration: 0.3, ease: "expo.out" }, ${r3(tFri - 0.2)});
      tl.set("#fz-oni", { opacity: 0 }, 0);`));
}

// ========== TÍTULOS SOBRE EL CHEF ==========
{
  const tNo = rel(at("l1", "propósito,"), 0);
  const tChef = at("l2", "Chef"), tTruco = at("l7", "bonus?");
  const tSig = at("l8", "Sígame"), tPura = at("l8", "¡Pura");
  write("compositions/titles.html", scene("titles", TITLE_CSS + `
    #ti-hook { top: 215px; font-size: 84px; left: 70px; right: 70px; padding: 18px 10px 26px; background: rgba(30,18,12,0.62); border-radius: 30px; }
    #ti-hook .l2 { font-size: 104px; } #ti-hook .l1 { font-size: 72px; }
    #ti-hook .nobox { color: #fff; background: #c62a1f; border-radius: 18px; padding: 0 18px 8px; -webkit-text-stroke: 0; text-shadow: none; }
    #ti-plate { position: absolute; left: 90px; right: 90px; top: 210px; text-align: center; }
    #ti-plate .nm { display: inline-block; background: ${RED}; color: #fff; font: 900 74px/1 "Archivo Black", sans-serif; padding: 20px 34px 24px; border: 8px solid ${INK}; border-radius: 16px; }
    #ti-plate .sub { display: inline-block; margin-top: 14px; background: ${YEL}; color: ${INK}; font: 800 44px/1 "Montserrat", sans-serif; padding: 12px 24px; border: 6px solid ${INK}; border-radius: 12px; }
    #ti-truco { top: 220px; font-size: 130px; }
    #ti-cta { top: 200px; font-size: 66px; }
    #ti-btn { position: absolute; left: 0; right: 0; top: 330px; text-align: center; }
    #ti-btn b { display: inline-block; font: 900 64px/1 "Archivo Black", sans-serif; color: #fff; background: ${RED}; padding: 22px 50px 26px; border: 8px solid ${INK}; border-radius: 24px; box-shadow: 0 10px 0 ${INK}; }
    #ti-btn b.on { background: #3d3d40; }
    #ti-pura { top: 470px; font-size: 128px; color: ${YEL}; }`,
`    <div id="ti-hook" class="t"><span class="l1">LA <span class="y">CEBOLLA</span> LO HACE LLORAR</span><br><span class="l2"><span class="r nobox">¡A PROPÓSITO!</span></span></div>
    <div id="ti-plate"><div class="nm">CHEF CHINO ARTAVIA</div><br><div class="sub">Secretos de chef #4</div></div>
    <div id="ti-truco" class="t">¡<span class="y">BONUS</span>!</div>
    <div id="ti-cta" class="t">MÁS SECRETOS DE COCINA</div>
    <div id="ti-btn"><b id="ti-b1">SEGUIR +</b></div>
    <div id="ti-pura" class="t">¡PURA VIDA!</div>`,
`      // gancho: en pantalla desde el cuadro 0
      tl.set("#ti-hook", { opacity: 1 }, 0);
      tl.fromTo("#ti-hook .r", { scale: 1 }, { scale: 1.25, duration: 0.12, ease: "power2.out", yoyo: true, repeat: 1 }, ${r3(tNo)});
      tl.to("#ti-hook", { opacity: 0, filter: "blur(8px)", duration: 0.18 }, ${r3(Lb.l1.end + 0.1)});
      tl.fromTo("#ti-plate .nm", { opacity: 0, x: -500 }, { opacity: 1, x: 0, duration: 0.45, ease: "expo.out" }, ${r3(tChef - 0.1)});
      tl.fromTo("#ti-plate .sub", { opacity: 0, x: 500 }, { opacity: 1, x: 0, duration: 0.45, ease: "expo.out" }, ${r3(tChef + 0.05)});
      tl.to("#ti-plate", { opacity: 0, duration: 0.15 }, ${r3(Lb.l2.end + 0.05)});
      tl.fromTo("#ti-truco", { opacity: 0, scale: 1.3 }, { opacity: 1, scale: 1, duration: 0.2, ease: "power4.out" }, ${r3(Lb.l7.start - 0.05)});
      tl.to("#ti-truco", { opacity: 0, duration: 0.12 }, ${r3(boardIn - 0.02)});
      tl.fromTo("#ti-cta", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.2 }, ${r3(tSig)});
      tl.fromTo("#ti-btn", { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.4, ease: "expo.out" }, ${r3(tSig + 0.15)});
      tl.to("#ti-btn b", { scale: 0.9, duration: 0.08, ease: "power2.in" }, ${r3(tPura - 0.5)});
      tl.set("#ti-b1", { className: "on", textContent: "SIGUIENDO ✓" }, ${r3(tPura - 0.42)});
      tl.to("#ti-btn b", { scale: 1, duration: 0.3, ease: "back.out(3)" }, ${r3(tPura - 0.42)});
      tl.fromTo("#ti-pura", { opacity: 0, scale: 1.6, rotation: -6 }, { opacity: 1, scale: 1, rotation: -4, duration: 0.22, ease: "power4.out" }, ${r3(tPura)});
      tl.set(["#ti-plate","#ti-truco","#ti-cta","#ti-btn","#ti-pura"], { opacity: 0 }, 0);`));
}

// ========== SUBTÍTULOS ==========
{
  const groups = [];
  for (const L of LINES) {
    let cur = [];
    L.words.forEach((w, i) => {
      cur.push(w);
      const next = L.words[i + 1];
      const brk = !next || /[.,:!?]$/.test(w.text) || cur.length >= 3 || (next && next.start - w.end > 0.15);
      if (brk) { groups.push({ words: cur.map((x) => ({ ...x, a: L.start + x.start, b: L.start + x.end })) }); cur = []; }
    });
  }
  groups.forEach((g, i) => {
    g.start = r3(Math.max(0.12, g.words[0].a - 0.05));
    const nx = groups[i + 1];
    g.end = r3(g.words.at(-1).b + 0.15);
  });
  groups.forEach((g, i) => { const nx = groups[i + 1]; if (nx && g.end > nx.words[0].a - 0.05) g.end = r3(nx.words[0].a - 0.05); });
  const html = groups.map((g, i) => `      <div id="cap-g${i}" class="cg"><span class="bx">${g.words.map((w, j) => `<span id="cap-g${i}w${j}" class="${HOT.has(norm(w.text)) ? "hot" : ""}">${w.text.toUpperCase()}</span>`).join(" ")}</span></div>`).join("\n");
  const js = groups.map((g, i) => {
    const words = `      tl.fromTo("#cap-g${i} .bx", { scale: 0.82 }, { scale: 1, duration: 0.14, ease: "back.out(2.5)" }, ${g.start});`;
    return `      tl.set("#cap-g${i}", { opacity: 1, visibility: "visible" }, ${g.start});
${words}
      tl.to("#cap-g${i}", { opacity: 0, duration: 0.08, ease: "power2.in" }, ${r3(g.end - 0.08)});
      tl.set("#cap-g${i}", { opacity: 0, visibility: "hidden" }, ${g.end});`;
  }).join("\n");
  write("compositions/captions.html", scene("captions", `
    .cg { position: absolute; left: 60px; right: 60px; top: 1150px; text-align: center; opacity: 0; visibility: hidden;
          font: 900 92px/1.05 "Montserrat", sans-serif; color: #fff; -webkit-text-stroke: 12px ${INK}; paint-order: stroke fill; overflow: visible; }
    .cg span { display: inline-block; text-shadow: 0 8px 0 rgba(42,26,18,0.45); }
    .cg .bx { background: rgba(30,18,12,0.62); border-radius: 26px; padding: 8px 26px 14px; text-shadow: none; }
    .cg span.hot { color: ${YEL}; }`, html, js));
  fs.writeFileSync("captions.json", JSON.stringify(groups.map((g) => ({ start: g.start, end: g.end, text: g.words.map((w) => w.text).join(" ") })), null, 1));
}

// ========== AUDIO ==========
let sfx = [];
if (fs.existsSync("sfx.json")) sfx = JSON.parse(fs.readFileSync("sfx.json", "utf8"));
// sfx.json: [{id, src, at:"evento", vol}] ; eventos con tiempo:
const EV = {
  land: 0.2, nameplate: r3(at("l2", "Chef") - 0.1), click: r3(at("l8", "¡Pura") - 0.5), stampPura: at("l8", "¡Pura"),
};
const lemonHit = r3(carIn + Math.max(0.5, at("l6", "aplastar") - carIn + 0.25));
fs.writeFileSync("events.json", JSON.stringify({ ...EV, total: TOTAL, cut: cutHookChef, carIn, boardIn, boardOut,
  liebigIn: SHOTS[1].start, juiceIn: Lb.l4.start, banIn: SHOTS[2].start, maiIn: SHOTS[3].start, truco: r3(Lb.l7.start - 0.05),
  knifeIn: r3(Math.max(SHOTS[1].start + 0.5, at("l3", "celditas,") - 0.9)), cellPop: r3(at("l3", "celditas,") - 0.6), gas: r3(at("l3", "gas") - 0.15),
  eyeIn: r3(at("l3", "ojos.") - 0.35), irritan: at("l4", "irritan,"), lavar: r3(at("l4", "lavarse,") - 0.25), tears: r3(at("l4", "lágrimas!") - 0.35),
  sharp: r3(Math.max(SHOTS[3].start + 0.5, at("l5", "limpio,") - 0.6) + 0.25), dull: r3(Math.max(SHOTS[3].start + 0.6, at("l5", "limpio,") - 0.3) + 0.4),
  ok: r3(at("l5", "menos", 1) - 0.2), no: at("l5", "menos", 1), stamp: at("l5", "menos", 1),
  slam: lemonHit, salpica: at("l6", "salpica"), door: r3(Math.max(boardIn + 0.4, at("l7", "refri") - 0.4)), snow: r3(Math.max(boardIn + 0.7, at("l7", "refri") + 0.2)),
  fria: r3(at("l7", "fría,") - 0.2),
  lines: LINES.map((l) => [l.id, l.start, l.end]) }, null, 1));
const audioTags = [];
for (const L of LINES) if (L.src) audioTags.push(`      <audio id="vo-${L.id}" src="${L.src}" data-start="${L.start}" data-duration="${r3(L.dur)}" data-track-index="10" data-volume="1"></audio>`);
if (fs.existsSync("assets/music.wav")) audioTags.push(`      <audio id="music" src="assets/music.wav" data-start="0" data-duration="${TOTAL}" data-track-index="11" data-volume="1"></audio>`);
if (fs.existsSync("assets/sfx.wav")) audioTags.push(`      <audio id="sfx" src="assets/sfx.wav" data-start="0" data-duration="${TOTAL}" data-track-index="12" data-volume="1"></audio>`);
if (meta && meta.bgm && meta.bgm.path) {
  audioTags.push(`      <audio id="bgm" src="${meta.bgm.path.replace(/^\.?\/?/, "")}" data-start="0" data-duration="${TOTAL}" data-track-index="11" data-volume="0.14"></audio>`);
}
sfx.forEach((s, i) => {
  const st = r3(Math.max(0, (EV[s.at] ?? 0) + (s.offset || 0)));
  audioTags.push(`      <audio id="sfx-${i}" src="${s.src}" data-start="${st}" data-duration="${s.dur || 1.5}" data-track-index="12" data-volume="${s.vol ?? 0.5}"></audio>`);
});

// ========== RAÍZ ==========
const host = (id, s, e, z, track, kind = "graphics") =>
  `      <div id="${id}" class="clip" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${r3(s)}" data-duration="${r3(e - s)}" data-track-index="${track}" data-track-kind="${kind}" data-width="${W}" data-height="${H}" style="position:absolute;inset:0;z-index:${z}"></div>`;
const hosts = [
  host("chef", 0, TOTAL, 1, 0),
  ...SHOTS.map((s) => host(s.id, s.start, s.end, 2, 1)),
  host("titles", 0, TOTAL, 3, 2),
  host("captions", 0, TOTAL, 4, 3, "captions"),
];
write("index.html", `<!doctype html>
<html lang="es" data-resolution="portrait">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>Chef Chino Artavia · 04 · La cebolla</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <script src="assets/chef.js"></script>
    <script src="assets/env.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #f3eee5; }
      #root { position: relative; width: 100%; height: 100%; font-family: "Montserrat", sans-serif; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="${W}" data-height="${H}">
${hosts.join("\n")}
${audioTags.join("\n")}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`);
console.log(JSON.stringify({ total: TOTAL, lines: LINES.map((l) => [l.id, l.start, l.end, !!l.src]), shots: SHOTS }, null, 0));
