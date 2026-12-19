// Renders the profile cards (light + dark) into profile/cards/ and writes README.md.
// Cards are self-contained animated SVGs: no JavaScript, no external files,
// CSS keyframes only, JetBrains Mono subset embedded as base64 per card.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import subsetFont from "subset-font";
import * as simpleIcons from "simple-icons";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const config = JSON.parse(readFileSync(join(here, "config.json"), "utf8"));
const dataPath = join(here, "data", "github.json");
const data = existsSync(dataPath) ? JSON.parse(readFileSync(dataPath, "utf8")) : null;

// ---------- themes ----------
function shadeRamp(stops, steps = 7) {
  const rgb = stops.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const out = [];
  for (let s = 0; s < steps; s++) {
    const t = (s / (steps - 1)) * (rgb.length - 1);
    const i = Math.min(Math.floor(t), rgb.length - 2);
    const f = t - i;
    const c = rgb[i].map((v, k) => Math.round(v + (rgb[i + 1][k] - v) * f));
    out.push("#" + c.map((v) => v.toString(16).padStart(2, "0")).join(""));
  }
  return out;
}

const THEMES = {
  light: {
    card: "#FBF3EC", border: "#EAD3CC", text: "#1E0B0C", secondary: "#7A5E5A",
    tile: "#F6E7DE", shades: shadeRamp(["#F1E2DD", "#F7C6BF", "#F08A80", "#E1141A", "#9A0B10"]),
    accent: "#E1141A", accentSoft: "#F08A80", head: "#1E0B0C",
  },
  dark: {
    card: "#140A0B", border: "#2E1A1C", text: "#FBF3EC", secondary: "#A98F8B",
    tile: "#1F1113", shades: shadeRamp(["#24100F", "#5A0D12", "#9A1218", "#E1141A", "#FF5A5E"]),
    accent: "#FF5A5E", accentSoft: "#E1141A", head: "#FBF3EC",
  },
};

const LANG_COLORS = {
  TypeScript: "#3178C6", Rust: "#DEA584", JavaScript: "#F1E05A", Python: "#3572A5",
  HTML: "#E34C26", CSS: "#663399", Java: "#B07219", Vue: "#41B883", Svelte: "#FF3E00",
  Shell: "#89E051", PowerShell: "#5391FE", Other: "#8B949E",
};

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash7(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(7, "0").slice(0, 7);
}
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function wrapText(text, maxChars) {
  const words = text.split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars && line) { lines.push(line); line = w; }
    else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

// ---------- fonts (subset per card) ----------
const fontRegular = readFileSync(join(here, "fonts", "JetBrainsMono-Regular.ttf"));
const fontBold = readFileSync(join(here, "fonts", "JetBrainsMono-Bold.ttf"));
const fontCache = new Map();
async function fontFace(weight, chars) {
  const key = weight + "|" + [...new Set(chars)].sort().join("");
  if (fontCache.has(key)) return fontCache.get(key);
  const src = weight === "700" ? fontBold : fontRegular;
  const subset = await subsetFont(src, [...new Set(chars)].join(""), { targetFormat: "woff2" });
  const css = `@font-face{font-family:'JBM';font-weight:${weight};src:url(data:font/woff2;base64,${subset.toString("base64")}) format('woff2');}`;
  fontCache.set(key, css);
  return css;
}

// ---------- shared SVG scaffolding ----------
const ANIM_CSS = `
@keyframes pop{0%{opacity:.12}7%{opacity:1}88%{opacity:1}96%{opacity:.12}100%{opacity:.12}}
@keyframes fadeUp{0%{opacity:0;transform:translateY(8px)}7%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0)}96%{opacity:0;transform:translateY(8px)}100%{opacity:0;transform:translateY(8px)}}
@keyframes dropIn{0%{opacity:0;transform:translateY(-16px)}7%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0)}96%{opacity:0;transform:translateY(-16px)}100%{opacity:0;transform:translateY(-16px)}}
@keyframes flipIn{0%{opacity:0;transform:rotateX(85deg)}8%{opacity:1;transform:rotateX(0deg)}88%{opacity:1;transform:rotateX(0deg)}96%{opacity:0;transform:rotateX(85deg)}100%{opacity:0;transform:rotateX(85deg)}}
@keyframes drawLine{0%{stroke-dashoffset:var(--len)}10%{stroke-dashoffset:0}88%{stroke-dashoffset:0}96%{stroke-dashoffset:var(--len)}100%{stroke-dashoffset:var(--len)}}
@keyframes sweep{0%{transform:translateX(-260px)}30%{transform:translateX(900px)}100%{transform:translateX(900px)}}
@keyframes showLate{0%{opacity:0}30%{opacity:0}36%{opacity:1}88%{opacity:1}96%{opacity:0}100%{opacity:0}}
.pop{animation:pop 12s ease-in-out infinite backwards}
.fadeUp{animation:fadeUp 12s ease-in-out infinite backwards}
.dropIn{animation:dropIn 12s ease-in-out infinite backwards}
.flipIn{animation:flipIn 12s ease-in-out infinite backwards;transform-box:fill-box;transform-origin:center}
.drawLine{animation:drawLine 12s ease-in-out infinite backwards}
.sweep{animation:sweep 12s ease-in-out infinite}
.showLate{animation:showLate 12s ease-in-out infinite backwards}
@media (prefers-reduced-motion: reduce){*{animation:none!important}.sweep{opacity:0}}
`;

async function svgCard({ w, h, theme, title, sample = false, body, chars }) {
  const t = THEMES[theme];
  const allChars = chars + "Sample data" + title;
  const [fr, fb] = await Promise.all([fontFace("400", allChars), fontFace("700", allChars)]);
  const badge = sample
    ? `<g><rect x="${w - 150}" y="22" width="118" height="26" rx="13" fill="none" stroke="${t.secondary}" stroke-width="1.5"/><text x="${w - 91}" y="40" font-size="14" fill="${t.secondary}" text-anchor="middle">Sample data</text></g>`
    : "";
  const heading = title
    ? `<text x="36" y="46" font-size="19" font-weight="700" fill="${t.secondary}">// ${esc(title)}</text>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title || "profile card")}">
<style>${fr}${fb}
text{font-family:'JBM',ui-monospace,monospace}
${ANIM_CSS}</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="18" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>
${heading}${badge}
${body}
</svg>`;
}

function sq(x, y, s, fill, cls = "", delay = 0, rx = 2) {
  const style = cls ? ` style="animation-delay:${delay.toFixed(2)}s"` : "";
  return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${s}" height="${s}" rx="${rx}" fill="${fill}"${cls ? ` class="${cls}"` : ""}${style}/>`;
}

// ---------- photo grid ----------
async function photoLevels() {
  const img = sharp(join(here, "avatar.jpg"));
  const meta = await img.metadata();
  // Tight crop around head and shoulders (fractions of the source photo).
  const cropW = Math.round(meta.width * 0.44);
  const crop = {
    left: Math.round(meta.width * 0.28),
    top: 0,
    width: cropW,
    height: Math.min(cropW, meta.height),
  };
  const { data: raw, info } = await img
    .extract(crop)
    .resize(40, 40, { fit: "cover" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const levels = [];
  for (let i = 0; i < 40 * 40; i++) {
    const r = raw[i * info.channels], g = raw[i * info.channels + 1], b = raw[i * info.channels + 2];
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const isSky = b > r + 12 && lum > 0.48;
    const isFoliage = g > r + 8 && g > b + 8 && lum < 0.5;
    levels.push({ lum, bg: isSky || isFoliage });
  }
  return levels;
}

// ---------- pixel font 5x7 ----------
const GLYPHS = {
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};
function namePixels(name) {
  const cells = [];
  let cx = 0;
  for (const ch of name.toUpperCase()) {
    const glyph = GLYPHS[ch] || GLYPHS[" "];
    glyph.forEach((row, ry) => {
      [...row].forEach((px, rx) => { if (px === "#") cells.push([cx + rx, ry]); });
    });
    cx += 6;
  }
  return { cells, width: cx - 1 };
}

// ---------- card 1: header ----------
async function headerCard(theme, levels) {
  const t = THEMES[theme];
  const dark = theme === "dark";
  let body = "";
  // photo 40x40
  const cell = 7.6, gap = 1.4, step = cell + gap, ox = 36, oy = 30;
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const { lum, bg } = levels[y * 40 + x];
      let lvl;
      if (bg) lvl = 0;
      else if (dark) lvl = Math.max(2, Math.min(6, Math.round(Math.pow(lum, 0.65) * 6)));
      else lvl = Math.max(1, Math.min(6, Math.round((1 - lum) * 6)));
      const delay = (x + y) * 0.012;
      body += sq(ox + x * step, oy + y * step, cell, t.shades[lvl], lvl > 0 ? "pop" : "", delay, 1.6);
    }
  }
  // name grid
  const gx = 440, gy = 64, gc = 16, gg = 3.2, gs = gc + gg, cols = 41, rows = 11;
  const rnd = mulberry32(20261219);
  const { cells, width } = namePixels(config.name);
  const nameSet = new Set(cells.map(([x, y]) => `${x},${y}`));
  const offX = Math.floor((cols - width) / 2), offY = 2;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = gx + x * gs, py = gy + y * gs;
      if (nameSet.has(`${x - offX},${y - offY}`)) {
        body += sq(px, py, gc, t.shades[6], "pop", 0.4 + x * 0.07, 3);
      } else {
        const lvl = Math.floor(rnd() * rnd() * 4);
        body += `<rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${gc}" height="${gc}" rx="3" fill="${t.shades[lvl]}" opacity="${dark ? 0.35 : 0.5}"/>`;
      }
    }
  }
  // light sweep over the name
  body += `<clipPath id="nameClip"><rect x="${gx}" y="${gy}" width="${cols * gs}" height="${rows * gs}"/></clipPath>
<g clip-path="url(#nameClip)"><rect class="sweep" x="${gx}" y="${gy - 10}" width="180" height="${rows * gs + 20}" fill="${dark ? "#FF5A5E" : "#E1141A"}" opacity="0.10"/></g>`;
  // role + location
  const ry = gy + rows * gs + 46;
  body += sq(gx, ry - 16, 14, t.shades[6], "pop", 1.2, 3) + sq(gx + 20, ry - 16, 14, t.shades[4], "pop", 1.3, 3) + sq(gx + 40, ry - 16, 14, t.shades[2], "pop", 1.4, 3);
  body += `<text x="${gx + 68}" y="${ry}" font-size="27" font-weight="700" fill="${t.head}">${esc(config.role)}</text>`;
  body += `<text x="${gx + 68}" y="${ry + 38}" font-size="21" fill="${t.secondary}">${esc(config.location)} · github.com/${esc(config.username)}</text>`;
  return svgCard({ w: 1280, h: 420, theme, title: "", body, chars: config.role + config.location + config.username });
}

// ---------- card 2: about (git log) ----------
async function aboutCard(theme) {
  const t = THEMES[theme];
  const lineX = 86, top = 96, rowH = 48;
  const lineLen = rowH * (config.about.length - 1);
  let body = `<line x1="${lineX}" y1="${top}" x2="${lineX}" y2="${top + lineLen}" stroke="${t.accentSoft}" stroke-width="3" stroke-dasharray="${lineLen}" style="--len:${lineLen}" class="drawLine"/>`;
  config.about.forEach((commit, i) => {
    const y = top + i * rowH;
    const delay = 0.3 + i * 0.35;
    const hash = hash7(commit.message);
    const head = i === 0 ? `<tspan fill="${t.accent}" font-weight="700"> (HEAD -&gt; main)</tspan>` : "";
    body += `<g class="fadeUp" style="animation-delay:${delay.toFixed(2)}s">
<circle cx="${lineX}" cy="${y}" r="7" fill="${t.card}" stroke="${t.accent}" stroke-width="3"/>
<text x="112" y="${y + 7}" font-size="19"><tspan fill="${t.accent}" font-weight="700">${hash}</tspan>${head}<tspan fill="${t.text}"> ${esc(commit.message)}</tspan></text>
<text x="1244" y="${y + 7}" font-size="17" fill="${t.secondary}" text-anchor="end">${esc(commit.date)}</text>
</g>`;
  });
  const chars = config.about.map((c) => c.message + c.date).join("") + "HEADmain->()";
  return svgCard({ w: 1280, h: 320, theme, title: "about", body, chars });
}

// ---------- card 3: stack ----------
const ICON_KEYS = {
  Rust: "siRust", Tauri: "siTauri", TypeScript: "siTypescript", JavaScript: "siJavascript",
  React: "siReact", "Node.js": "siNodedotjs", Python: "siPython", PostgreSQL: "siPostgresql",
  MongoDB: "siMongodb", Svelte: "siSvelte", HTML5: "siHtml5", CSS3: "siCss", Git: "siGit",
  "GitHub Actions": "siGithubactions", Vercel: "siVercel", Turso: "siTurso",
  Instagram: "siInstagram", GitHub: "siGithub", LinkedIn: "siLinkedin",
};
function iconSvg(name, size, theme) {
  const t = THEMES[theme];
  const icon = simpleIcons[ICON_KEYS[name]];
  if (!icon) {
    // fallback: simple line icon (a square with a dot)
    return `<g fill="none" stroke="${t.accent}" stroke-width="2"><rect x="3" y="3" width="${size - 6}" height="${size - 6}" rx="6"/><circle cx="${size / 2}" cy="${size / 2}" r="${size / 7}" fill="${t.accent}" stroke="none"/></g>`;
  }
  let color = "#" + icon.hex;
  const lum = luminance(color);
  if (theme === "dark" && lum < 0.22) color = t.text;
  if (theme === "light" && lum > 0.9) color = t.text;
  const scale = size / 24;
  return `<g transform="scale(${scale.toFixed(3)})"><path d="${icon.path}" fill="${color}"/></g>`;
}
async function stackCard(theme) {
  const t = THEMES[theme];
  const tileW = 136, tileH = 128, gap = 14, perRow = 8;
  const totalW = perRow * tileW + (perRow - 1) * gap;
  const ox = (1280 - totalW) / 2, oy = 76;
  let body = "";
  config.stack.slice(0, 16).forEach((name, i) => {
    const col = i % perRow, row = Math.floor(i / perRow);
    const x = ox + col * (tileW + gap), y = oy + row * (tileH + gap);
    body += `<g class="flipIn" style="animation-delay:${(i * 0.12).toFixed(2)}s">
<rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="14" fill="${t.tile}" stroke="${t.border}" stroke-width="1.5"/>
<g transform="translate(${(x + tileW / 2 - 26).toFixed(1)},${y + 18})">${iconSvg(name, 52, theme)}</g>
<text x="${x + tileW / 2}" y="${y + 104}" font-size="16" fill="${t.text}" text-anchor="middle">${esc(name)}</text>
</g>`;
  });
  return svgCard({ w: 1280, h: 380, theme, title: "stack", body, chars: config.stack.join("") });
}

// ---------- card 4: stats ----------
function statsData() {
  if (data?.stats) return { stats: data.stats, sample: false };
  return { stats: { commits: 842, pullRequests: 64, issues: 23, stars: 128, repos: 31 }, sample: true };
}
async function statsCard(theme) {
  const t = THEMES[theme];
  const { stats, sample } = statsData();
  const items = [
    ["commits", stats.commits], ["pull requests", stats.pullRequests], ["issues", stats.issues],
    ["stars", stats.stars], ["repos", stats.repos],
  ];
  const maxLog = Math.log10(1 + Math.max(...items.map(([, v]) => v)));
  const baseY = 296, slotW = 630 / items.length;
  let body = "";
  items.forEach(([label, value], i) => {
    const cx = slotW * i + slotW / 2;
    const heightPx = 26 + 168 * (Math.log10(1 + value) / maxLog);
    const blocks = Math.max(1, Math.round(heightPx / 19));
    for (let b = 0; b < blocks; b++) {
      const y = baseY - (b + 1) * 19 + 3;
      const lvl = 2 + Math.min(4, Math.floor((b / blocks) * 5));
      body += sq(cx - 22, y, 44, t.shades[lvl], "dropIn", i * 0.15 + b * 0.05, 4).replace(`height="44"`, `height="16"`);
    }
    const topY = baseY - blocks * 19 - 12;
    body += `<text x="${cx}" y="${topY}" font-size="27" font-weight="700" fill="${t.head}" text-anchor="middle" class="fadeUp" style="animation-delay:${(0.4 + i * 0.15).toFixed(2)}s">${value}</text>`;
    body += `<text x="${cx}" y="${baseY + 30}" font-size="15" fill="${t.secondary}" text-anchor="middle">${label}</text>`;
  });
  body += `<line x1="36" y1="${baseY + 4}" x2="594" y2="${baseY + 4}" stroke="${t.border}" stroke-width="2"/>`;
  return svgCard({ w: 630, h: 380, theme, title: "stats", sample, body, chars: items.map(([l, v]) => l + v).join("") });
}

// ---------- card 5: languages ----------
function languagesData() {
  if (data?.languages?.length) return { langs: data.languages, sample: false };
  return {
    langs: [
      { name: "TypeScript", bytes: 5200 }, { name: "Rust", bytes: 1900 }, { name: "JavaScript", bytes: 1200 },
      { name: "Python", bytes: 800 }, { name: "HTML", bytes: 500 }, { name: "CSS", bytes: 400 },
    ],
    sample: true,
  };
}
function allocateSquares(langs) {
  const total = langs.reduce((s, l) => s + l.bytes, 0);
  const raw = langs.map((l) => (100 * l.bytes) / total);
  const squares = raw.map((v) => Math.floor(v));
  let left = 100 - squares.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - squares[i], i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; k < left; k++) squares[order[k][1]] += 1;
  return langs.map((l, i) => ({ ...l, squares: squares[i], pct: Math.round(raw[i]) }));
}
async function languagesCard(theme) {
  const t = THEMES[theme];
  const { langs, sample } = languagesData();
  const alloc = allocateSquares(langs);
  const cell = 25, gap = 4, step = cell + gap, ox = 36, oy = 78;
  let body = "";
  let idx = 0;
  for (const lang of alloc) {
    const color = LANG_COLORS[lang.name] || "#8B949E";
    for (let s = 0; s < lang.squares; s++, idx++) {
      const x = ox + (idx % 10) * step, y = oy + Math.floor(idx / 10) * step;
      body += sq(x, y, cell, color, "pop", idx * 0.02, 5);
    }
  }
  alloc.forEach((lang, i) => {
    const y = 96 + i * 38;
    const color = LANG_COLORS[lang.name] || "#8B949E";
    body += `<g class="fadeUp" style="animation-delay:${(0.3 + i * 0.12).toFixed(2)}s">
${sq(352, y - 14, 15, color, "", 0, 3)}
<text x="378" y="${y}" font-size="17" fill="${t.text}">${esc(lang.name)}</text>
<text x="594" y="${y}" font-size="17" font-weight="700" fill="${t.head}" text-anchor="end">${lang.pct}%</text>
</g>`;
  });
  return svgCard({ w: 630, h: 380, theme, title: "languages", sample, body, chars: alloc.map((l) => l.name + l.pct + "%").join("") });
}

// ---------- card 6: streak ----------
function sampleContributions() {
  const rnd = mulberry32(987654321);
  const days = [];
  const end = new Date("2026-12-19T00:00:00Z");
  for (let i = 370; i >= 0; i--) {
    const d = new Date(end.getTime() - i * 86400000);
    const dow = d.getUTCDay();
    let count = 0;
    const r = rnd();
    if (dow !== 0 && dow !== 6) count = r < 0.25 ? 0 : r < 0.55 ? 1 + Math.floor(rnd() * 3) : r < 0.85 ? 3 + Math.floor(rnd() * 5) : 8 + Math.floor(rnd() * 6);
    else count = r < 0.6 ? 0 : 1 + Math.floor(rnd() * 4);
    days.push({ date: d.toISOString().slice(0, 10), contributionCount: count });
  }
  // plant a 23-day longest streak ending 2026-11-02
  const endIdx = days.findIndex((d) => d.date === "2026-11-02");
  for (let k = 0; k < 23; k++) days[endIdx - k].contributionCount = 3 + Math.floor(rnd() * 7);
  // current streak: last 6 days active, today included
  for (let k = 0; k < 6; k++) days[days.length - 1 - k].contributionCount = 2 + Math.floor(rnd() * 5);
  days[days.length - 7].contributionCount = 0;
  const total = days.reduce((s, d) => s + d.contributionCount, 0);
  return {
    total,
    days,
    streaks: {
      current: { length: 6, start: days[days.length - 6].date, end: days[days.length - 1].date },
      longest: { length: 23, start: days[endIdx - 22].date, end: "2026-11-02" },
    },
  };
}
function fmtDate(iso) {
  if (!iso) return "-";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [y, m, d] = iso.split("-");
  return `${months[Number(m) - 1]} ${Number(d)}, ${y}`;
}
async function streakCard(theme) {
  const t = THEMES[theme];
  const real = data?.contributions?.days?.length ? data.contributions : null;
  const contrib = real || sampleContributions();
  const sample = !real;
  const days = contrib.days.slice(-371);
  const cell = 13, gap = 3, step = cell + gap, ox = 36, oy = 104;
  const longest = contrib.streaks.longest;
  const inLongest = (date) => longest.start && date >= longest.start && date <= longest.end;
  let body = "";
  let streakIdx = 0;
  const monthMarks = new Map();
  days.forEach((day, i) => {
    const col = Math.floor(i / 7), row = i % 7;
    const x = ox + col * step, y = oy + row * step;
    const c = day.contributionCount;
    const lvl = c === 0 ? 0 : c <= 2 ? 2 : c <= 5 ? 3 : c <= 9 ? 4 : 5;
    if (inLongest(day.date)) {
      body += sq(x, y, cell, t.shades[6], "pop", 0.6 + streakIdx * 0.09, 3);
      streakIdx += 1;
    } else {
      body += sq(x, y, cell, t.shades[lvl], "", 0, 3);
    }
    const month = day.date.slice(0, 7);
    if (!monthMarks.has(month)) monthMarks.set(month, col);
  });
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  for (const [month, col] of monthMarks) {
    body += `<text x="${ox + col * step}" y="${oy - 12}" font-size="13" fill="${t.secondary}">${months[Number(month.slice(5)) - 1]}</text>`;
  }
  const px = 930;
  const rows = [
    ["Total contributions", String(contrib.total), "last year"],
    ["Current streak", `${contrib.streaks.current.length} days`, `${fmtDate(contrib.streaks.current.start)} - ${fmtDate(contrib.streaks.current.end)}`],
    ["Longest streak", `${longest.length} days`, `${fmtDate(longest.start)} - ${fmtDate(longest.end)}`],
  ];
  rows.forEach(([label, value, sub], i) => {
    const y = 128 + i * 84;
    body += `<g class="fadeUp" style="animation-delay:${(0.4 + i * 0.2).toFixed(2)}s">
${sq(px, y - 18, 13, t.shades[5 - i], "pop", 0.4 + i * 0.2, 3)}
<text x="${px + 24}" y="${y}" font-size="16" fill="${t.secondary}">${label}</text>
<text x="${px + 24}" y="${y + 32}" font-size="27" font-weight="700" fill="${t.head}">${esc(value)}</text>
<text x="${px + 24}" y="${y + 56}" font-size="14" fill="${t.secondary}">${esc(sub)}</text>
</g>`;
  });
  const chars = rows.map((r) => r.join("")).join("") + months.join("") + "0123456789";
  return svgCard({ w: 1280, h: 360, theme, title: "streak", sample, body, chars });
}

// ---------- card 7: projects ----------
async function projectsTitleCard(theme) {
  const t = THEMES[theme];
  let body = `<text x="36" y="62" font-size="30" font-weight="700" fill="${t.head}">// projects</text>`;
  body += sq(268, 40, 16, t.shades[6], "pop", 0.2, 3) + sq(292, 40, 16, t.shades[4], "pop", 0.35, 3) + sq(316, 40, 16, t.shades[2], "pop", 0.5, 3);
  body += `<text x="1244" y="62" font-size="17" fill="${t.secondary}" text-anchor="end">click a card to open the repo</text>`;
  return svgCard({ w: 1280, h: 96, theme, title: "", body, chars: "projects click a card to open the repo" });
}
async function projectCard(theme, project, index) {
  const t = THEMES[theme];
  let body = "";
  for (let i = 0; i < 5; i++) body += sq(36, 40 + i * 34, 20, t.shades[6 - i], "pop", index * 0.15 + i * 0.08, 4);
  body += `<text x="84" y="70" font-size="27" font-weight="700" fill="${t.head}">${esc(project.name)}</text>`;
  const lines = wrapText(project.description, 54).slice(0, 3);
  lines.forEach((line, i) => {
    body += `<text x="84" y="${106 + i * 24}" font-size="17" fill="${t.text}">${esc(line)}</text>`;
  });
  const langColor = LANG_COLORS[project.language] || "#8B949E";
  body += `<circle cx="92" cy="196" r="7" fill="${langColor}"/><text x="108" y="202" font-size="16" fill="${t.secondary}">${esc(project.language)}</text>`;
  let tx = 84 + 120;
  for (const tag of project.tags) {
    const w = Math.round(tag.length * 9.2) + 20;
    body += `<g class="fadeUp" style="animation-delay:${(0.5 + index * 0.15).toFixed(2)}s"><rect x="${tx}" y="184" width="${w}" height="26" rx="13" fill="${t.tile}" stroke="${t.border}"/><text x="${tx + w / 2}" y="202" font-size="14" fill="${t.secondary}" text-anchor="middle">${esc(tag)}</text></g>`;
    tx += w + 10;
  }
  const chars = project.name + project.description + project.language + project.tags.join("");
  return svgCard({ w: 630, h: 250, theme, title: "", body, chars });
}

// ---------- card 8: links ----------
async function linkCard(theme, link, index) {
  const t = THEMES[theme];
  let icon;
  if (link.icon === "mail") {
    icon = `<g fill="none" stroke="${t.accent}" stroke-width="2.4"><rect x="2" y="6" width="32" height="24" rx="4"/><path d="M3 8 L18 20 L33 8"/></g>`;
  } else {
    icon = iconSvg(link.label, 36, theme);
  }
  const body = `<g class="fadeUp" style="animation-delay:${(index * 0.15).toFixed(2)}s">
<g transform="translate(30,38)">${icon}</g>
<text x="82" y="66" font-size="20" font-weight="700" fill="${t.head}">${esc(link.label)}</text>
</g>`;
  return svgCard({ w: 300, h: 112, theme, title: "", body, chars: link.label });
}

// ---------- card 9: footer ----------
async function footerCard(theme) {
  const t = THEMES[theme];
  let body = `<text x="36" y="58" font-size="23" fill="${t.text}">$ git push origin main</text>`;
  const squares = 40, cell = 22, gap = 5, step = cell + gap;
  for (let i = 0; i < squares; i++) {
    const x = 36 + i * step;
    body += sq(x, 80, cell, t.shades[0], "", 0, 4);
    body += sq(x, 80, cell, t.shades[3 + (i % 3)], "pop", 0.3 + i * 0.09, 4);
  }
  body += `<text x="36" y="140" font-size="19" font-weight="700" fill="${t.accent}" class="showLate">Everything up-to-date</text>`;
  return svgCard({ w: 1280, h: 160, theme, title: "", body, chars: "$ git push origin main Everything up-to-date" });
}

// ---------- README + preview ----------
function picture(name, alt, widthPct) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg">
  <img alt="${esc(alt)}" src="profile/cards/${name}-dark.svg" width="${widthPct}%">
</picture>`;
}
function linkedPicture(name, alt, widthPct, url) {
  return `<a href="${url}">${picture(name, alt, widthPct)}</a>`;
}
function buildReadme() {
  const projectPairs = [];
  for (let i = 0; i < config.projects.length; i += 2) {
    const pair = config.projects.slice(i, i + 2)
      .map((p, j) => linkedPicture(`project-${i + j + 1}`, `${p.name}: ${p.description}`, 49, p.url))
      .join("\n");
    projectPairs.push(pair);
  }
  const links = config.links.map((l, i) => linkedPicture(`link-${i + 1}`, l.label, 23, l.url)).join("\n");
  return `<div align="center">

${picture("header", `${config.name} - ${config.role}, ${config.location}`, 100)}

${picture("about", "About, written as a git log", 100)}

${picture("stack", "Stack: " + config.stack.join(", "), 100)}

${picture("stats", "GitHub stats: commits, pull requests, issues, stars and repos", 49)}
${picture("languages", "Languages by share of code", 49)}

${picture("streak", "Contribution streak", 100)}

${picture("projects-title", "Projects", 100)}

${projectPairs.join("\n\n")}

${links}

${picture("footer", "git push origin main - Everything up-to-date", 100)}

</div>
`;
}
function buildPreview() {
  const img = (name, w) => `<img src="cards/${name}.svg" style="width:${w}%;display:inline-block;vertical-align:top">`;
  const section = (theme, bg) => `
<section style="background:${bg};padding:24px">
<h2 style="color:${theme === "dark" ? "#e6edf3" : "#1f2328"};font-family:monospace">${theme}</h2>
<div style="max-width:900px;margin:0 auto;text-align:center">
${img(`header-${theme}`, 100)}${img(`about-${theme}`, 100)}${img(`stack-${theme}`, 100)}
${img(`stats-${theme}`, 49)}${img(`languages-${theme}`, 49)}
${img(`streak-${theme}`, 100)}${img(`projects-title-${theme}`, 100)}
${img(`project-1-${theme}`, 49)}${img(`project-2-${theme}`, 49)}
${img(`project-3-${theme}`, 49)}${img(`project-4-${theme}`, 49)}
${img(`link-1-${theme}`, 23)}${img(`link-2-${theme}`, 23)}${img(`link-3-${theme}`, 23)}${img(`link-4-${theme}`, 23)}
${img(`footer-${theme}`, 100)}
</div>
</section>`;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Profile cards preview</title>
<style>body{margin:0;font-family:sans-serif}img{margin:4px 0}</style></head>
<body>
${section("light", "#ffffff")}
${section("dark", "#0d1117")}
</body></html>`;
}

// ---------- main ----------
const levels = await photoLevels();
const cardsDir = join(here, "cards");
mkdirSync(cardsDir, { recursive: true });

const builders = [
  ["header", (theme) => headerCard(theme, levels)],
  ["about", aboutCard],
  ["stack", stackCard],
  ["stats", statsCard],
  ["languages", languagesCard],
  ["streak", streakCard],
  ["projects-title", projectsTitleCard],
  ...config.projects.map((p, i) => [`project-${i + 1}`, (theme) => projectCard(theme, p, i)]),
  ...config.links.map((l, i) => [`link-${i + 1}`, (theme) => linkCard(theme, l, i)]),
  ["footer", footerCard],
];

for (const [name, build] of builders) {
  for (const theme of ["light", "dark"]) {
    const svg = await build(theme);
    writeFileSync(join(cardsDir, `${name}-${theme}.svg`), svg);
    console.log(`cards/${name}-${theme}.svg (${(svg.length / 1024).toFixed(0)} KB)`);
  }
}

writeFileSync(join(root, "README.md"), buildReadme());
writeFileSync(join(here, "preview.html"), buildPreview());
console.log("README.md and profile/preview.html written.");
console.log(data ? `Data: ${data.source} (${data.fetchedAt})` : "Data: none, sample data used.");
