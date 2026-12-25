// Generates the site's pixel-art SVGs into public/assets/art/.
// Run with `npm run art`. Every pixel map is validated before it is written.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT_DIR = fileURLToPath(new URL("../public/assets/art/", import.meta.url));
mkdirSync(OUT_DIR, { recursive: true });

const out = (name, svg) => {
  writeFileSync(join(OUT_DIR, name), svg);
  console.log(`art: ${name}`);
};

function validateMap(name, rows, { width, height, palette }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`${name}: pixel map is empty`);
  }
  if (height !== undefined && rows.length !== height) {
    throw new Error(`${name}: expected ${height} rows, got ${rows.length}`);
  }
  const rowWidth = rows[0].length;
  if (width !== undefined && rowWidth !== width) {
    throw new Error(`${name}: expected row width ${width}, got ${rowWidth}`);
  }
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    if (typeof row !== "string") {
      throw new Error(`${name}: row ${y} is not a string`);
    }
    if (row.length !== rowWidth) {
      throw new Error(`${name}: row ${y} has length ${row.length}, expected ${rowWidth}`);
    }
    for (const ch of row) {
      if (ch !== "." && !Object.hasOwn(palette, ch)) {
        throw new Error(`${name}: row ${y} uses unknown pixel "${ch}"`);
      }
    }
  }
}

function gridToSvg(name, rows, palette, scale, label, dims = {}) {
  validateMap(name, rows, { ...dims, palette });
  const h = rows.length;
  const w = rows[0].length;
  const rects = [];
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      const ch = rows[y][x];
      const col = palette[ch];
      if (!col) {
        x++;
        continue;
      }
      let x2 = x + 1;
      while (x2 < w && rows[y][x2] === ch) x2++;
      rects.push(`<rect x="${x}" y="${y}" width="${x2 - x}" height="1" fill="${col}"/>`);
      x = x2;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" role="img" aria-label="${label}">\n${rects.join("\n")}\n</svg>`;
}

// ---- logo heart (11×10, 4× = 44×40) ----------------------------------------
const logo = [
  "..KK...KK..",
  ".KLLK.KHHK.",
  "KLLHHKHHHHK",
  "KLHHHHHHHHK",
  "KHHHHHHHHHK",
  ".KHHHHHHHK.",
  "..KHHHHHK..",
  "...KHHHK...",
  "....KHK....",
  ".....K.....",
];
out(
  "logo-heart.svg",
  gridToSvg("logo-heart.svg", logo, { K: "#2d140c", H: "#e89a2e", L: "#ffc85c" }, 4, "Medovník – pixelové srdiečko", {
    width: 11,
    height: 10,
  }),
);

// ---- bee (18×14, 6× = 108×84) ----------------------------------------------
const bee = [
  "......WW....WW....",
  ".....WWWW..WWWW...",
  ".....WWWW..WWWW...",
  "......WW....WW....",
  "....KKKKKKKKKK....",
  "...KKYYYYYYYYKK...",
  "..KKYYKKYYKKYYKK..",
  "..KKYYKKYYKKYYKK..",
  "..KKYYKKYYKKYYKK..",
  "...KKYYYYYYYYKK...",
  "....KKKKKKKKKK....",
  "......KKKKKK......",
  ".......KKKK.......",
  "........KK........",
];
out(
  "bee.svg",
  gridToSvg("bee.svg", bee, { W: "#fff8ea", K: "#2d140c", Y: "#ffc85c" }, 6, "Pixelová včielka", {
    width: 18,
    height: 14,
  }),
);

// ---- honey drip divider (30 columns × 8 px = 240×40) -----------------------
const dripCols = [2, 2, 2, 3, 3, 2, 2, 2, 3, 4, 4, 3, 2, 2, 2, 3, 3, 2, 2, 2, 3, 4, 5, 5, 4, 3, 2, 2, 3, 2];
const DRIP_UNIT = 8;
const DRIP_W = dripCols.length * DRIP_UNIT;
const DRIP_H = 5 * DRIP_UNIT;
if (dripCols.length !== 30) throw new Error(`drips.svg: expected 30 columns, got ${dripCols.length}`);
for (const col of dripCols) {
  if (!Number.isInteger(col) || col < 1 || col > 5) {
    throw new Error(`drips.svg: column height ${col} is not a pixel block between 1 and 5`);
  }
}
let dripPath = `M0 0 H${DRIP_W} V${dripCols[dripCols.length - 1] * DRIP_UNIT}`;
for (let i = dripCols.length - 1; i >= 0; i--) {
  if (i < dripCols.length - 1) dripPath += ` V${dripCols[i] * DRIP_UNIT}`;
  dripPath += ` H${i * DRIP_UNIT}`;
}
dripPath += " Z";
out(
  "drips.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" width="${DRIP_W}" height="${DRIP_H}" viewBox="0 0 ${DRIP_W} ${DRIP_H}" shape-rendering="crispEdges" role="img" aria-label="Medové kvapky">
<defs><linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4ad45"/><stop offset="1" stop-color="#e89a2e"/></linearGradient></defs>
<path fill="url(#h)" d="${dripPath}"/>
</svg>`,
);

// ---- step 1: game controller (24×20, 4× = 96×80) ---------------------------
const pad = [
  "........................",
  "......KKKKKKKKKKKK......",
  "....KKYYYYYYYYYYYYKK....",
  "...KYYYYYYYYYYYYYYYYK...",
  "..KYYYYYYYYYYYYYYYYYYK..",
  "..KYYKKKKYYYYYYKKKKYYK..",
  ".KYYYKWWKYYYYYYKWWKYYYK.",
  ".KYYYKWWKYYYYYYKWWKYYYK.",
  ".KYYYKKKKYYYYYYKKKKYYYK.",
  ".KYYYYYYYYYYYYYYYYYYYYK.",
  ".KYYYYYYYYYYYYYYYYYYYYK.",
  "..KYYYYYYYYYYYYYYYYYYK..",
  "..KYYYYYYYYYYYYYYYYYYK..",
  "...KYYYYYYYYYYYYYYYYK...",
  "....KKYYYYYYYYYYYYKK....",
  "......KKKKKKKKKKKK......",
  ".....KYK........KYK.....",
  "....KYYK........KYYK....",
  "....KKK..........KKK....",
  "........................",
];
out(
  "icon-pad.svg",
  gridToSvg("icon-pad.svg", pad, { K: "#2d140c", Y: "#f4ad45", W: "#fff8ea" }, 4, "Pixelový gamepad", {
    width: 24,
    height: 20,
  }),
);

// ---- step 2: globe (24×18, 4× = 96×72) -------------------------------------
const globe = [
  "........KKKKKKKK........",
  "......KKGGGGGGGGKK......",
  "....KKGGKKGGGGKKGGKK....",
  "...KGGGKKGGGGGGKKGGGK...",
  "..KGGGGKKGGGGGGKKGGGGK..",
  "..KGGGGKKGGGGGGKKGGGGK..",
  ".KGGGGGKKGGGGGGKKGGGGGK.",
  ".KGGGGGGGGGGGGGGGGGGGGK.",
  ".KGGGGGGGGGGGGGGGGGGGGK.",
  ".KKKKKKKKKKKKKKKKKKKKKK.",
  ".KGGGGGGGGGGGGGGGGGGGGK.",
  ".KGGGGGKKGGGGGGKKGGGGGK.",
  "..KGGGGKKGGGGGGKKGGGGK..",
  "..KGGGGGKKGGGGKKGGGGGK..",
  "...KGGGGGKKGGKKGGGGGK...",
  "....KKGGGGGKKGGGGGKK....",
  "......KKGGGGGGGGKK......",
  "........KKKKKKKK........",
];
out(
  "icon-globe.svg",
  gridToSvg("icon-globe.svg", globe, { K: "#2d140c", G: "#9dd4ef" }, 4, "Pixelová zemeguľa", {
    width: 24,
    height: 18,
  }),
);

// ---- step 3: diamond pickaxe (16×16, 5× = 80×80) ---------------------------
const pick = [
  "................",
  "................",
  "......KKKKK.....",
  ".....KLMmmMKdD..",
  "......KDDDmmHD..",
  "..........dMmD..",
  ".........dhDmMD.",
  "........dHD.DmD.",
  ".......dhD..DmD.",
  "......dHD...DMD.",
  ".....dhD....DLD.",
  "....dHD......D..",
  "...dhD..........",
  "..dHD...........",
  "..DD............",
  "................",
];
out(
  "icon-pick.svg",
  gridToSvg(
    "icon-pick.svg",
    pick,
    {
      K: "#17453c",
      M: "#7cc6a2",
      L: "#c3f3dd",
      m: "#58a886",
      H: "#e0a04a",
      h: "#c28136",
      d: "#9a5c24",
      D: "#2d140c",
      N: "#2d140c",
    },
    5,
    "Pixelová diamantová pika",
    { width: 16, height: 16 },
  ),
);

// ---- hero gingerbread heart (41×39, 12× = 492×468 and 10× = 410×390) -------
const HEART_W = 41;
const HEART_H = 39;
const HEART_R = 15; // radius of the implicit heart curve in grid cells

function inHeart(px, py) {
  const x = px / HEART_R;
  const y = py / HEART_R + 0.15;
  return Math.pow(x * x + y * y - 1, 3) - x * x * Math.pow(y, 3) <= 0;
}

function buildHeartPixels() {
  const mask = Array.from({ length: HEART_H }, (_, r) =>
    Array.from({ length: HEART_W }, (_, c) => inHeart(c - 20, 17 - r + 0.5)),
  );

  // 4-neighbour BFS depth from outside (depth 1 = outer edge of the heart).
  const depth = Array.from({ length: HEART_H }, () => Array(HEART_W).fill(Infinity));
  const queue = [];
  for (let r = 0; r < HEART_H; r++) {
    for (let c = 0; c < HEART_W; c++) {
      if (!mask[r][c]) {
        depth[r][c] = 0;
        queue.push([r, c]);
      }
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const [r, c] = queue[qi];
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= HEART_H || nc < 0 || nc >= HEART_W) continue;
      if (!mask[nr][nc]) continue;
      if (depth[nr][nc] > depth[r][c] + 1) {
        depth[nr][nc] = depth[r][c] + 1;
        queue.push([nr, nc]);
      }
    }
  }

  const pixels = Array.from({ length: HEART_H }, () => Array(HEART_W).fill(null));
  const set = (r, c, col) => {
    if (r >= 0 && r < HEART_H && c >= 0 && c < HEART_W) pixels[r][c] = col;
  };

  const highlight = new Set(["5,7", "5,8", "6,6", "7,6", "8,5", "9,5", "7,9", "8,8", "12,5", "11,5", "10,10"]);
  for (let r = 0; r < HEART_H; r++) {
    for (let c = 0; c < HEART_W; c++) {
      if (!mask[r][c]) continue;
      const d = depth[r][c];
      let col;
      if (d === 1) col = "#2d140c";
      else if (d === 2) col = "#4f2714";
      else if (d === 3) col = "#733a18";
      else if (d === 4) col = "#9a4e1b";
      else {
        const t = r / 35;
        col = t < 0.3 ? "#c87327" : t < 0.6 ? "#b86220" : t < 0.82 ? "#a5531c" : "#8c4518";
        if (highlight.has(`${r},${c}`)) col = "#e99b39";
        if (d === 8 && (r + c) % 7 === 0) col = "#cf7a29";
      }
      // piped icing border: white rope with a toasted-cream shadow underneath
      if (d === 5) col = "#fff8ea";
      if (d === 6) col = "#dcc3a0";
      set(r, c, col);
    }
  }

  // Piped monogram M (2px strokes), rendered as a shadow pass then a white pass.
  const motif = [
    "...............",
    ".##.........##.",
    ".###.......###.",
    ".####.....####.",
    ".##.##...##.##.",
    ".##.##...##.##.",
    ".##..##.##..##.",
    ".##..##.##..##.",
    ".##...###...##.",
    ".##...###...##.",
    ".##....#....##.",
    ".##.........##.",
    "...............",
  ];
  validateMap("heart motif", motif, { width: 15, height: 13, palette: { "#": "#fff8ea" } });
  const MOTIF_X = 13;
  const MOTIF_Y = 10;
  for (let y = 0; y < motif.length; y++) {
    for (let x = 0; x < motif[y].length; x++) {
      if (motif[y][x] !== "#") continue;
      const r = MOTIF_Y + y + 1;
      const c = MOTIF_X + x + 1;
      if (mask[r]?.[c] && depth[r][c] >= 8) set(r, c, "#7e3e18");
    }
  }
  for (let y = 0; y < motif.length; y++) {
    for (let x = 0; x < motif[y].length; x++) {
      if (motif[y][x] !== "#") continue;
      const r = MOTIF_Y + y;
      const c = MOTIF_X + x;
      if (mask[r]?.[c] && depth[r][c] >= 8) set(r, c, "#fff8ea");
    }
  }

  // Tiny piped rosettes / berries in the upper corners of the icing frame.
  const berries = [
    [9, 9, "#d84a4f", "#ad333b"],
    [9, 31, "#d84a4f", "#ad333b"],
  ];
  for (const [r, c, a, b] of berries) {
    set(r, c, a);
    set(r + 1, c, b);
    set(r, c + 1, b);
    set(r - 1, c, "#fff8ea");
    set(r + 2, c, "#fff8ea");
    set(r, c - 1, "#fff8ea");
    set(r, c + 2, "#fff8ea");
  }
  // Little white dots along the top cleft.
  for (const [r, c] of [[6, 19], [7, 20], [7, 18], [12, 19], [13, 19]]) set(r, c, "#fff8ea");

  if (pixels.length !== HEART_H || pixels.some((row) => row.length !== HEART_W)) {
    throw new Error("heart.svg: pixel grid does not match 41×39");
  }
  return pixels;
}

function heartToSvg(pixels, scale) {
  const rects = [];
  for (let r = 0; r < HEART_H; r++) {
    let c = 0;
    while (c < HEART_W) {
      const col = pixels[r][c];
      if (!col) {
        c++;
        continue;
      }
      let c2 = c + 1;
      while (c2 < HEART_W && pixels[r][c2] === col) c2++;
      rects.push(`<rect x="${c}" y="${r}" width="${c2 - c}" height="1" fill="${col}"/>`);
      c = c2;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${HEART_W * scale}" height="${HEART_H * scale}" viewBox="0 0 ${HEART_W} ${HEART_H}" shape-rendering="crispEdges" role="img" aria-label="Pixel-art medovníkové srdce s bielou polevou a monogramom M">\n${rects.join("\n")}\n</svg>`;
}

const heartPixels = buildHeartPixels();
out("heart.svg", heartToSvg(heartPixels, 12));
out("heart-small.svg", heartToSvg(heartPixels, 10));

console.log(`art: wrote 8 SVGs to ${OUT_DIR}`);
