(() => {
  "use strict";

  const canvas = document.getElementById("stage");
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const mod = (n, m) => ((n % m) + m) % m;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOutCubic = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const easeOutBack = (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const params = new URLSearchParams(location.search);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------ *
   *  Camera
   * ------------------------------------------------------------------ */

  const CAMERA = {
    eye: { x: 0, y: 0.78, z: 9.9 },
    target: { x: 0, y: 0.15, z: 0 },
    fov: 40,
    fitWidth: 4.02
  };

  const FWD = (() => {
    const x = CAMERA.target.x - CAMERA.eye.x;
    const y = CAMERA.target.y - CAMERA.eye.y;
    const z = CAMERA.target.z - CAMERA.eye.z;
    const l = Math.hypot(x, y, z);
    return { x: x / l, y: y / l, z: z / l };
  })();

  const RIGHT = (() => {
    // cross(forward, worldUp)
    const x = -FWD.z;
    const z = FWD.x;
    const l = Math.hypot(x, z) || 1;
    return { x: x / l, y: 0, z: z / l };
  })();

  const CAM_UP = {
    x: RIGHT.y * FWD.z - RIGHT.z * FWD.y,
    y: RIGHT.z * FWD.x - RIGHT.x * FWD.z,
    z: RIGHT.x * FWD.y - RIGHT.y * FWD.x
  };

  const LIGHT = (() => {
    const v = { x: -0.48, y: 0.72, z: 0.58 };
    const l = Math.hypot(v.x, v.y, v.z);
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  })();

  const TREE = {
    bottom: -2.04,
    height: 4.18,
    radius: 1.80
  };
  TREE.top = TREE.bottom + TREE.height;
  TREE.starY = TREE.top + 0.46;
  TREE.bough = TREE.bottom + 0.40;

  const view = {
    w: 0, h: 0, dpr: 1,
    cols: 0, rows: 0,
    fontSize: 12, cellW: 7.2, cellH: 13.4, font: "", mono: "",
    focal: 1000, cx: 0, cy: 0,
    portrait: false
  };

  const state = {
    time: params.has("t") ? clamp(parseFloat(params.get("t")) || 0, 0, 10000) : 0,
    angle: params.has("angle") ? parseFloat(params.get("angle")) || 0.4 : 0.42,
    velocity: 0,
    zoom: 1,
    targetZoom: 1,
    paused: params.has("still") || reduceMotion,
    dragging: false,
    dirty: true,
    lastFrame: 0
  };

  if (params.has("paused")) state.paused = true;

  /* Three same-green ribbons spiral first. Once every ribbon is gone, the
   * original tree appears; only then does the garland and star arrive. */
  const INTRO = {
    leafStart: 0.28,
    bandDelay: 0.22,
    bandDuration: 2.05,
    treeStart: 2.82,
    treeEnd: 3.18,
    lightsStart: 3.28,
    lightsDuration: 1.60,
    starAt: 5.02,
    total: 6.20
  };
  INTRO.leafEnd = INTRO.leafStart + INTRO.bandDelay * 2 + INTRO.bandDuration;


  const intro = {
    active: !reduceMotion && !state.paused && !params.has("skipIntro"),
    done: true,
    time: INTRO.total,
    phase: -1
  };

  if (intro.active) {
    intro.done = false;
    intro.time = 0;
  }

  /* ------------------------------------------------------------------ *
   *  Palette & glyphs
   * ------------------------------------------------------------------ */

  const PALETTES = {
    tree: ["#05160f", "#082117", "#0c3021", "#10422c", "#175a3a", "#21764c", "#31925f", "#59bc7e", "#a9eabe"],
    ribbon: ["#063a22", "#0a5330", "#0f7141", "#169354", "#25b96c", "#4ddd8c", "#a5f7c4", "#e2ffed"],
    gold: ["#3b2a0e", "#664814", "#95691f", "#c09033", "#e4b652", "#f7d783", "#fff0bd"],
    red: ["#2e0b0d", "#541214", "#7e1e20", "#a92d2c", "#d9483c", "#ff7561", "#ffb7a1"],
    ice: ["#10252b", "#183b45", "#265865", "#397b89", "#5ba3b0", "#92d4df", "#dcf8fb"],
    snow: ["#31474c", "#49636a", "#647f87", "#88a4ac", "#b1c7cd", "#e1f0f2"],
    trunk: ["#1b120c", "#2b1d13", "#402d1e", "#5b4028", "#775638"],
    bark: ["#241208", "#3a1e0f", "#542a15", "#733b1e", "#96512a", "#bd6d3c", "#e39a5f"],
    floor: ["#0d241f", "#16352d", "#20483c", "#2e5e4e", "#437966", "#6b9c89"],
    sky: ["#162625", "#223733", "#354d44", "#526b5c"],
    light: ["#a77c30", "#e9c05c", "#fff3c8"]
  };

  const COLORS = [];
  const PALETTE_IDS = {};
  for (const [name, list] of Object.entries(PALETTES)) {
    PALETTE_IDS[name] = list.map((hex) => {
      COLORS.push(hex);
      return COLORS.length - 1;
    });
  }


  const FOLIAGE_GLYPHS = [".", ",", ":", "*", "+", "x", "#", "%", "@"];
  const TIP_GLYPHS = ["*", "+", "x", "*", "#"];
  const GARLAND_GLYPHS = ["~", "~", "~", "*", "+", "~"];
  const ORNAMENT_GLYPHS = ["o", "O", "@", "*"];
  const LIGHT_GLYPHS = [".", "*", "+", "*"];
  const SNOW_GLYPHS = [".", ".", ":", "*", "+"];
  const FLOOR_GLYPHS = [".", ",", ":", ";"];
  const SKY_GLYPHS = [".", "'", "+"];

  const CHAR_CACHE = new Array(128);
  for (let i = 0; i < 128; i++) CHAR_CACHE[i] = String.fromCharCode(i);

  const EMPTY = 255;
  let cellGlyph = null;
  let cellColor = null;
  let cellDepth = null;
  let colorBuckets = [];

  /* ------------------------------------------------------------------ *
   *  Scene data
   * ------------------------------------------------------------------ */

  const scene = {
    leaves: [],
    garland: [],
    lights: [],
    ornaments: [],
    trunk: [],
    trunkBase: [],
    ground: [],
    snow: [],
    sky: [],
    glows: []
  };

  const skyFx = {
    snow: { start: -Infinity, duration: 8.2, flakes: [] },
    meteors: { start: -Infinity, duration: 7.2, items: [] },
    sleigh: { start: -Infinity, duration: 9.6 }
  };

  const SLEIGH_PIXELS = [
    '............r.........................a..aa.',
    '.........w.rrrr......................a.a.aaa',
    '........wwwrrrr.....................tttaaa..',
    '..........kpppp.......................bbkb..',
    '..ssssss..ppwwww..........b..........bbbbbbn',
    '..sssssss.rwwwww........bbb.bbbbbbb...bbbbn.',
    '..swwwwssrrwwwwwrrgggggggbbggggggggggggg....',
    '..ssrrrrsrrrrwwwrrrr.....bbbttttttttbbbb....',
    '..ssrrggrwwwwwrrggggggrrr.bbbdbttbbbddb.....',
    '....r.rrrrkkkrrrrrrrrrrrrrbbdd.....bbbdd....',
    '.gggggrgrrrrrrrrrgrrrrrrggkkdk......bbkkk...'
  ];

  const SLEIGH_STYLE = {
    b: { glyph: "#", color: COLORS[PALETTE_IDS.bark[4]] },
    d: { glyph: "#", color: COLORS[PALETTE_IDS.bark[2]] },
    t: { glyph: "+", color: COLORS[PALETTE_IDS.bark[5]] },
    w: { glyph: "o", color: COLORS[PALETTE_IDS.light[2]] },
    a: { glyph: "*", color: COLORS[PALETTE_IDS.gold[5]] },
    r: { glyph: "@", color: COLORS[PALETTE_IDS.red[5]] },
    R: { glyph: "@", color: COLORS[PALETTE_IDS.red[4]] },
    p: { glyph: "o", color: "#e9b58d" },
    k: { glyph: ":", color: COLORS[PALETTE_IDS.bark[1]] },
    g: { glyph: "*", color: COLORS[PALETTE_IDS.gold[6]] },
    s: { glyph: "#", color: COLORS[PALETTE_IDS.bark[5]] },
    n: { glyph: "O", color: COLORS[PALETTE_IDS.red[6]] }
  };

  const SLEIGH_CELLS = [];
  SLEIGH_PIXELS.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const style = SLEIGH_STYLE[row[x]];
      if (style) SLEIGH_CELLS.push({ x, y, glyph: style.glyph, color: style.color });
    }
  });

  function createScene() {
    const rand = mulberry32(0x1a25ce);
    const introRand = mulberry32(0x51ee7);
    const leaves = scene.leaves;

    function leaf(x, y, z, tone, tip) {
      const l = Math.hypot(x, z) || 1;
      leaves.push({
        x, y, z,
        nx: x / l,
        nz: z / l,
        tone: tone == null ? rand() : tone,
        tip: tip ? 1 : 0,
        bias: (rand() - 0.5) * 1.25,
        h: clamp((y - TREE.bottom) / TREE.height, 0, 1),
        introJitter: introRand() * 0.045
      });
    }

    /* Layered whorls: each tier is a collection of drooping branches. */
    const TIERS = 12;
    for (let tier = 0; tier < TIERS; tier++) {
      const f = tier / TIERS;
      const yBase = TREE.bottom + f * TREE.height * 0.955;
      const tierRadius = TREE.radius * Math.pow(1 - f, 0.91) * (0.94 + rand() * 0.07);
      const branchCount = Math.max(7, Math.round(21 - f * 12));

      for (let b = 0; b < branchCount; b++) {
        const baseAngle = (b / branchCount) * TAU + (tier % 2 ? Math.PI / branchCount : 0) + (rand() - 0.5) * 0.07;
        const length = tierRadius * (0.74 + rand() * 0.31);
        const startY = yBase + 0.15 + (rand() - 0.5) * 0.08;
        const droop = 0.09 + length * 0.115 + rand() * 0.07;
        const steps = 9 + Math.floor(rand() * 4);

        for (let s = 1; s <= steps; s++) {
          const u = s / steps;
          const radial = length * Math.pow(u, 0.8);
          const y = startY - droop * Math.pow(u, 1.65);
          const angle = baseAngle + (rand() - 0.5) * (0.025 + u * 0.045);
          const flutter = 0.025 + u * 0.06;

          for (let k = 0; k < 3; k++) {
            const rr = Math.max(0.005, radial + (rand() - 0.5) * flutter);
            const aa = angle + (rand() - 0.5) * 0.035;
            const yy = y + (rand() - 0.5) * (0.035 + u * 0.06);
            leaf(Math.cos(aa) * rr, yy, Math.sin(aa) * rr, 0.18 + rand() * 0.72, u > 0.82 && k === 0);
          }

          if (u > 0.58 && rand() < 0.58) {
            const twigAngle = angle + (rand() < 0.5 ? -1 : 1) * (0.06 + rand() * 0.08);
            const twigLength = radial + (0.05 + rand() * 0.08);
            leaf(Math.cos(twigAngle) * twigLength, y + (rand() - 0.5) * 0.045, Math.sin(twigAngle) * twigLength, 0.42 + rand() * 0.48, true);
          }
        }

        /* A little fan of needles at the branch tip. */
        const tipAngle = baseAngle + (rand() - 0.5) * 0.035;
        const tipY = startY - droop * 1.03;
        for (let k = 0; k < 4; k++) {
          const aa = tipAngle + (rand() - 0.5) * 0.13;
          const rr = length * (0.96 + rand() * 0.11);
          leaf(Math.cos(aa) * rr, tipY + (rand() - 0.5) * 0.075, Math.sin(aa) * rr, 0.55 + rand() * 0.45, true);
        }
      }
    }

    /* Dense spire at the crown. */
    for (let i = 0; i < 620; i++) {
      const u = Math.pow(rand(), 0.72);
      const y = TREE.bottom + TREE.height * (0.87 + u * 0.135);
      const rr = (1 - u) * 0.235 * (0.35 + rand() * 0.75);
      const a = rand() * TAU;
      leaf(Math.cos(a) * rr, y, Math.sin(a) * rr, 0.35 + rand() * 0.62, rand() < 0.12);
    }

    /* Interior filler gives the silhouette some body. */
    for (let i = 0; i < 1350; i++) {
      const f = Math.pow(rand(), 0.68);
      const y = TREE.bottom + f * TREE.height * 0.995;
      const maxR = TREE.radius * Math.pow(1 - f, 0.94) * 0.93;
      const rr = maxR * Math.pow(rand(), 0.62);
      const a = rand() * TAU;
      leaf(Math.cos(a) * rr, y + (rand() - 0.5) * 0.08, Math.sin(a) * rr, 0.05 + rand() * 0.45, false);
    }

    /* Trunk: only the bottom few handspans remain visible. */
    for (let i = 0; i < 240; i++) {
      const t = rand();
      const y = TREE.bottom - 0.24 + t * 0.92;
      const rr = 0.09 + t * 0.075 + (rand() - 0.5) * 0.025;
      const a = rand() * TAU;
      scene.trunk.push({
        x: Math.cos(a) * rr,
        y,
        z: Math.sin(a) * rr,
        nx: Math.cos(a),
        nz: Math.sin(a),
        tone: rand()
      });
    }

    /* A dense lower trunk. It is drawn before the boughs, so the leaves
     * and the garland naturally cover its upper part. */
    const trunkRand = mulberry32(0x7a11c0);
    const trunkFloor = TREE.bottom - 0.24;
    const trunkTop = TREE.bottom + 0.82;
    for (let i = 0; i < 1400; i++) {
      const t = trunkRand();
      const y = trunkFloor + t * (trunkTop - trunkFloor);
      const rr = 0.135 + 0.075 * Math.pow(1 - t, 1.6) + (trunkRand() - 0.5) * 0.016;
      const a = trunkRand() * TAU;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const l = Math.hypot(x, z) || 1;
      scene.trunkBase.push({
        x,
        y,
        z,
        nx: x / l,
        nz: z / l,
        tone: trunkRand(),
        t
      });
    }

    /* Gold garland, wound just outside the foliage. */
    const garlandCount = 560;
    for (let i = 0; i < garlandCount; i++) {
      const u = i / (garlandCount - 1);
      const y = TREE.bottom + 0.34 + u * (TREE.height - 1.02);
      const f = (y - TREE.bottom) / TREE.height;
      const rr = TREE.radius * Math.pow(1 - f, 0.92) * 1.035 + 0.035;
      const a = u * TAU * 2.78 + 0.52 + Math.sin(u * 19) * 0.012;
      scene.garland.push({
        x: Math.cos(a) * rr,
        y,
        z: Math.sin(a) * rr,
        nx: Math.cos(a),
        nz: Math.sin(a),
        u,
        phase: rand() * TAU
      });
    }

    /* Ornaments: tiny 3D spheres of light. */
    const ornamentStyles = [
      { palette: "red", glow: "red" },
      { palette: "gold", glow: "gold" },
      { palette: "ice", glow: "ice" },
      { palette: "red", glow: "red" }
    ];

    for (let i = 0; i < 34; i++) {
      const f = 0.10 + rand() * 0.78;
      const y = TREE.bottom + f * TREE.height;
      const rr = TREE.radius * Math.pow(1 - f, 0.92) * (0.87 + rand() * 0.16) + 0.045;
      const a = rand() * TAU;
      const radius = 0.052 + rand() * 0.045;
      const style = ornamentStyles[Math.floor(rand() * ornamentStyles.length)];
      const points = [];
      const count = 30;

      for (let k = 0; k < count; k++) {
        const yy = 1 - (k + 0.5) * 2 / count;
        const ring = Math.sqrt(Math.max(0, 1 - yy * yy));
        const theta = k * 2.399963229728653;
        const nx = Math.cos(theta) * ring;
        const nz = Math.sin(theta) * ring;
        points.push({
          x: Math.cos(a) * rr + nx * radius,
          y: y + yy * radius,
          z: Math.sin(a) * rr + nz * radius,
          nx, ny: yy, nz,
          tone: 0.54 + rand() * 0.46
        });
      }

      scene.ornaments.push({
        cx: Math.cos(a) * rr,
        cy: y,
        cz: Math.sin(a) * rr,
        radius,
        points,
        palette: style.palette,
        glow: style.glow,
        phase: rand() * TAU,
        speed: 0.45 + rand() * 0.85,
        strength: 0.66 + rand() * 0.34,
        introAt: INTRO.lightsStart + 0.16 + f * 1.35 + introRand() * 0.15,
        introSeed: introRand()
      });
    }

    /* Individual fairy lights. */
    const lightStyles = [
      { palette: "gold", glow: "gold" },
      { palette: "gold", glow: "gold" },
      { palette: "ice", glow: "ice" },
      { palette: "red", glow: "red" }
    ];

    for (let i = 0; i < 92; i++) {
      const f = 0.045 + rand() * 0.91;
      const y = TREE.bottom + f * TREE.height;
      const rr = TREE.radius * Math.pow(1 - f, 0.92) * (0.93 + rand() * 0.12) + 0.035;
      const a = rand() * TAU;
      const style = lightStyles[Math.floor(rand() * lightStyles.length)];
      scene.lights.push({
        x: Math.cos(a) * rr,
        y,
        z: Math.sin(a) * rr,
        nx: Math.cos(a),
        nz: Math.sin(a),
        palette: style.palette,
        glow: style.glow,
        phase: rand() * TAU,
        speed: 0.6 + rand() * 1.4,
        base: 0.5 + rand() * 0.45,
        introAt: INTRO.lightsStart + 0.08 + f * 1.40 + introRand() * 0.16,
        introSeed: introRand()
      });
    }

    /* Snow-covered ground: a soft elliptical drift below the tree. */
    for (let i = 0; i < 820; i++) {
      const a = rand() * TAU;
      const r = Math.pow(rand(), 0.62) * 2.65;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r * 0.86;
      scene.ground.push({
        x,
        y: TREE.bottom - 0.075 + (rand() - 0.5) * 0.018,
        z,
        tone: rand(),
        edge: r / 2.65
      });
    }

    /* A few glints of snow piled near the base. */
    for (let i = 0; i < 46; i++) {
      const a = rand() * TAU;
      const r = 0.55 + rand() * 1.1;
      scene.ground.push({
        x: Math.cos(a) * r,
        y: TREE.bottom - 0.035,
        z: Math.sin(a) * r * 0.55,
        tone: 0.72 + rand() * 0.28,
        edge: 0.15
      });
    }

    /* Volumetric snow. */
    for (let i = 0; i < 205; i++) {
      scene.snow.push({
        x: (rand() - 0.5) * 10.5,
        y: -2.1 + rand() * 7.2,
        z: -3.8 + rand() * 8.4,
        speed: 0.055 + rand() * 0.20,
        sway: 0.08 + rand() * 0.28,
        phase: rand() * TAU,
        size: rand()
      });
    }

    /* A quiet, screen-space star field. */
    for (let i = 0; i < 78; i++) {
      const bright = rand();
      scene.sky.push({
        x: rand(),
        y: rand() * 0.88,
        phase: rand() * TAU,
        speed: 0.18 + rand() * 0.55,
        bright,
        glyph: bright > 0.9 ? "+" : (bright > 0.54 ? "'" : ".")
      });
    }
  }

  /* ------------------------------------------------------------------ *
   *  Resize & buffers
   * ------------------------------------------------------------------ */

  function resize() {
    view.w = window.innerWidth;
    view.h = window.innerHeight;
    view.dpr = Math.min(window.devicePixelRatio || 1, view.w < 700 ? 1.5 : 2);

    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    canvas.style.width = view.w + "px";
    canvas.style.height = view.h + "px";
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);

    let size = Math.min(view.w / 105, view.h / 65);
    size = clamp(size, 10, 15);
    view.fontSize = Math.round(size * 2) / 2;

    view.mono = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || '"Cascadia Mono", Consolas, monospace';
    view.font = `600 ${view.fontSize}px ${view.mono}`;
    ctx.font = view.font;
    view.cellW = Math.max(4, ctx.measureText("MMMMMMMMMM").width / 10);
    view.cellH = view.fontSize * 1.12;

    view.cols = Math.ceil(view.w / view.cellW);
    view.rows = Math.ceil(view.h / view.cellH);

    view.portrait = view.h > view.w * 1.06;
    view.cx = view.portrait ? view.w * 0.5 : view.w * 0.52;
    view.cy = view.portrait ? view.h * 0.56 : view.h * 0.505;

    const fH = view.h / (2 * Math.tan((CAMERA.fov * Math.PI / 180) / 2));
    const fW = (view.w * (view.portrait ? 0.88 : 0.92) * 9.9) / CAMERA.fitWidth;
    view.focal = Math.min(fH, fW);

    cellGlyph = new Uint16Array(view.cols * view.rows);
    cellColor = new Uint8Array(view.cols * view.rows);
    cellDepth = new Float32Array(view.cols * view.rows);
    colorBuckets = Array.from({ length: COLORS.length }, () => []);

    state.dirty = true;
    if (state.paused) render(state.time);
  }

  function project(x, y, z) {
    const dx = x - CAMERA.eye.x;
    const dy = y - CAMERA.eye.y;
    const dz = z - CAMERA.eye.z;

    const depth = dx * FWD.x + dy * FWD.y + dz * FWD.z;
    if (depth < 0.15) return null;

    const vx = dx * RIGHT.x + dy * RIGHT.y + dz * RIGHT.z;
    const vy = dx * CAM_UP.x + dy * CAM_UP.y + dz * CAM_UP.z;
    const s = view.focal / depth * state.zoom;

    return {
      x: view.cx + vx * s,
      y: view.cy - vy * s,
      depth
    };
  }

  function writeCell(col, row, glyph, colorIndex, depth) {
    if (col < 0 || col >= view.cols || row < 0 || row >= view.rows) return;
    const idx = row * view.cols + col;
    if (depth > cellDepth[idx]) return;
    cellDepth[idx] = depth;
    cellGlyph[idx] = glyph.charCodeAt(0);
    cellColor[idx] = colorIndex;
  }

  function writeScreen(x, y, glyph, colorIndex, depth) {
    const col = Math.floor(x / view.cellW);
    const row = Math.floor(y / view.cellH);
    writeCell(col, row, glyph, colorIndex, depth);
  }

  function addGlow(x, y, size, alpha, kind, depth, always, squash) {
    if (x < -size || x > view.w + size || y < -size || y > view.h + size) return;
    scene.glows.push({ x, y, size, alpha, kind, depth, always: !!always, squash: squash || 1 });
  }

  function paletteLevel(name, value) {
    const ids = PALETTE_IDS[name];
    return ids[clamp(Math.floor(value * ids.length), 0, ids.length - 1)];
  }

  function glyphForFoliage(shade, bias, tip) {
    const ramp = tip ? TIP_GLYPHS : FOLIAGE_GLYPHS;
    const index = clamp(Math.floor(shade * ramp.length + bias * 0.7), 0, ramp.length - 1);
    return ramp[index];
  }

  /* ------------------------------------------------------------------ *
   *  Glow sprites
   * ------------------------------------------------------------------ */

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function makeGlowSprite(hex) {
    const size = 160;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    const { r, g: gg, b } = hexToRgb(hex);
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, `rgba(${r}, ${gg}, ${b}, 0.9)`);
    grad.addColorStop(0.12, `rgba(${r}, ${gg}, ${b}, 0.46)`);
    grad.addColorStop(0.38, `rgba(${r}, ${gg}, ${b}, 0.14)`);
    grad.addColorStop(0.72, `rgba(${r}, ${gg}, ${b}, 0.035)`);
    grad.addColorStop(1, `rgba(${r}, ${gg}, ${b}, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  const glowSprites = {
    gold: makeGlowSprite("#ffd477"),
    red: makeGlowSprite("#ff6958"),
    ice: makeGlowSprite("#a5e9f5"),
    pine: makeGlowSprite("#4f9e78"),
    star: makeGlowSprite("#fff0b4")
  };

  /* ------------------------------------------------------------------ *
   *  Render: sky
   * ------------------------------------------------------------------ */

  function drawSky(t) {
    const { cols, rows } = view;
    for (const star of scene.sky) {
      const twinkle = 0.5 + 0.5 * Math.sin(t * star.speed + star.phase);
      const bright = star.bright * (0.38 + twinkle * 0.62);
      const col = Math.floor(star.x * cols);
      const row = Math.floor(star.y * rows);
      const level = bright > 0.78 ? 3 : (bright > 0.43 ? 2 : (bright > 0.2 ? 1 : 0));
      writeCell(col, row, star.glyph, PALETTE_IDS.sky[level], 10000 + (1 - star.bright) * 80);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Render: ground
   * ------------------------------------------------------------------ */

  function drawGround(t) {
    const reveal = intro.done ? 1 : smoothstep(0.35, 1.55, intro.time);
    if (reveal <= 0.01) return;

    for (let i = 0; i < scene.ground.length; i++) {
      const p = scene.ground[i];
      const q = project(p.x, p.y, p.z);
      if (!q || q.x < -10 || q.x > view.w + 10 || q.y < -10 || q.y > view.h + 10) continue;

      const edgeFade = 1 - p.edge * 0.46;
      const depthFade = clamp((11.4 - q.depth) / 3.0, 0.42, 1);
      const shimmer = 0.82 + 0.18 * Math.sin(t * 0.8 + p.x * 2.1 + p.z * 1.7);
      const value = clamp((0.18 + p.tone * 0.62) * edgeFade * depthFade * shimmer * (0.28 + reveal * 0.72), 0, 0.95);
      const color = paletteLevel("snow", value * 0.88);
      const glyph = p.tone > 0.885 ? (p.tone > 0.965 ? "*" : "+") : FLOOR_GLYPHS[clamp(Math.floor(value * 4), 0, 3)];
      writeScreen(q.x, q.y, glyph, color, q.depth + 0.02);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Render: tree
   * ------------------------------------------------------------------ */

  function shadeFoliage(nrx, nrz, depth, tone, tip) {
    const diffuse = Math.max(0, nrx * LIGHT.x + nrz * LIGHT.z + 0.16 * LIGHT.y);
    const front = 0.5 + 0.5 * nrz;
    const depthLift = clamp((10.8 - depth) / 4.4, 0, 1);
    return clamp(0.17 + diffuse * 0.57 + front * 0.17 + depthLift * 0.09 + tone * 0.13 + (tip ? 0.08 : 0), 0, 1);
  }

  function ribbonScreenFrame() {
    const base = project(0, TREE.bottom, 0);
    const top = project(0, TREE.top, 0);
    if (!base || !top) return null;

    let half = 0;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const q = project(
        Math.cos(a) * TREE.radius * 1.03,
        TREE.bottom,
        Math.sin(a) * TREE.radius * 1.03
      );
      if (q) half = Math.max(half, Math.abs(q.x - view.cx));
    }

    return {
      baseY: base.y,
      span: Math.max(1, base.y - top.y),
      half
    };
  }

  function drawFoliage(t, cosA, sinA) {
    const reveal = intro.done ? 1 : smoothstep(INTRO.treeStart, INTRO.treeEnd, intro.time);
    if (reveal <= 0.001) return;

    for (let i = 0; i < scene.leaves.length; i++) {
      const p = scene.leaves[i];
      if (p.y < TREE.bough) continue;
      const x = p.x * cosA - p.z * sinA;
      const z = p.x * sinA + p.z * cosA;
      const q = project(x, p.y, z);
      if (!q || q.x < -12 || q.x > view.w + 12 || q.y < -12 || q.y > view.h + 12) continue;


      const nrx = p.nx * cosA - p.nz * sinA;
      const nrz = p.nx * sinA + p.nz * cosA;
      const shade = shadeFoliage(nrx, nrz, q.depth, p.tone, p.tip);
      const sway = 0.96 + 0.04 * Math.sin(t * 0.72 + p.y * 2.2 + p.tone * 5);
      let level = clamp(Math.floor(shade * sway * PALETTES.tree.length), 0, PALETTES.tree.length - 1);
      const glyph = glyphForFoliage(shade, p.bias, p.tip);
      level = Math.round(level * reveal);

      writeScreen(q.x, q.y, glyph, PALETTE_IDS.tree[level], q.depth);
    }
  }

  function drawWrappingRibbons(t) {
    if (intro.done || intro.time < INTRO.leafStart || intro.time >= INTRO.leafEnd) return;

    const frame = ribbonScreenFrame();
    if (!frame) return;

    const heads = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const start = INTRO.leafStart + INTRO.bandDelay * k;
      const raw = clamp((intro.time - start) / INTRO.bandDuration, 0, 1);
      heads[k] = easeInOutCubic(raw);
    }

    const glowScale = clamp(Math.min(view.w, view.h) / 900, 0.45, 1);
    const ribbonHalfU = 0.14;
    const turns = 1.25;

    for (let k = 0; k < 3; k++) {
      const head = heads[k];
      if (head <= 0.012) continue;

      const settle = smoothstep(0.90, 1.0, head);
      if (settle >= 0.995) continue;

      const headHalf = frame.half * Math.pow(1 - head, 0.91);
      const headCenter = Math.sin(k * TAU / 3 + head * TAU * turns) * 0.80;
      const headY = frame.baseY - head * frame.span;

      /* The luminous green leading edge of the ribbon. */
      const headCols = Math.max(4, Math.ceil((ribbonHalfU * 2 * headHalf) / view.cellW));
      for (let c = 0; c <= headCols; c++) {
        const u = headCenter - ribbonHalfU + (c / headCols) * ribbonHalfU * 2;
        const x = view.cx + u * headHalf;
        writeScreen(
          x,
          headY,
          c % 2 ? "+" : "*",
          settle > 0.55 ? PALETTE_IDS.ribbon[4] : PALETTE_IDS.ribbon[7],
          0.001
        );
      }

      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + k * 2.1);
      for (let s = -1; s <= 1; s++) {
        const x = view.cx + (headCenter + s * ribbonHalfU * 0.78) * headHalf;
        addGlow(x, headY, (26 + pulse * 10) * glowScale, 0.10, "pine", 0, true);
      }

      /* The broad body trails behind the head along the same spiral. */
      const tail = Math.max(0, head - 0.38);
      const rows = Math.max(4, Math.ceil(((head - tail) * frame.span) / view.cellH));
      for (let r = 0; r <= rows; r++) {
        const trail = r / rows;
        const v = tail + (head - tail) * trail;
        const y = frame.baseY - v * frame.span;
        const half = frame.half * Math.pow(1 - v, 0.91);
        if (half <= 1) continue;

        const centerU = Math.sin(k * TAU / 3 + v * TAU * turns) * 0.80;
        const cols = Math.max(4, Math.ceil((ribbonHalfU * 2 * half) / view.cellW));

        for (let c = 0; c <= cols; c++) {
          const u = centerU - ribbonHalfU + (c / cols) * ribbonHalfU * 2;
          if (u < -1.02 || u > 1.02) continue;

          const n = Math.sin(r * 12.9898 + c * 78.233 + k * 37.719) * 43758.5453;
          const rnd = n - Math.floor(n);
          const edge = Math.abs(c / cols - 0.5) * 2;

          if (edge > 0.965) {
            writeScreen(view.cx + u * half, y, ":", PALETTE_IDS.ribbon[0], 0.001);
            continue;
          }

          if (rnd < 0.035 + (1 - trail) * 0.22) continue;

          let level = trail > 0.55 ? (edge > 0.80 ? 6 : 4) : 3;
          level = clamp(level - Math.round(settle * 3), 0, 6);

          const x = view.cx + u * half;
          const glyph = edge > 0.80 ? "*" : (rnd > 0.62 ? "%" : (rnd > 0.30 ? "*" : "+"));
          writeScreen(x, y, glyph, PALETTE_IDS.ribbon[level], 0.001);
        }
      }
    }
  }

  function drawTrunk(cosA, sinA) {
    const reveal = intro.done ? 1 : smoothstep(INTRO.treeStart, INTRO.treeEnd, intro.time);
    if (reveal <= 0.001) return;

    for (let i = 0; i < scene.trunk.length; i++) {
      const p = scene.trunk[i];
      if (p.y < TREE.bough) continue;
      const x = p.x * cosA - p.z * sinA;
      const z = p.x * sinA + p.z * cosA;
      const q = project(x, p.y, z);
      if (!q) continue;

      const nrx = p.nx * cosA - p.nz * sinA;
      const nrz = p.nx * sinA + p.nz * cosA;
      const diffuse = Math.max(0, nrx * LIGHT.x + nrz * LIGHT.z);
      const value = clamp(0.22 + diffuse * 0.58 + p.tone * 0.15, 0, 1);
      const glyph = value > 0.6 ? "#" : (value > 0.35 ? "|" : ":");
      writeScreen(q.x, q.y, glyph, paletteLevel("trunk", value * reveal), q.depth);
    }
  }

  function drawTrunkBase(cosA, sinA) {
    const reveal = intro.done ? 1 : smoothstep(INTRO.treeStart, INTRO.treeEnd, intro.time);
    if (reveal <= 0.001) return;

    for (let i = 0; i < scene.trunkBase.length; i++) {
      const p = scene.trunkBase[i];
      const x = p.x * cosA - p.z * sinA;
      const z = p.x * sinA + p.z * cosA;
      const q = project(x, p.y, z);
      if (!q) continue;

      const nrx = p.nx * cosA - p.nz * sinA;
      const nrz = p.nx * sinA + p.nz * cosA;
      const diffuse = Math.max(0, nrx * LIGHT.x + nrz * LIGHT.z);
      const value = clamp(0.28 + diffuse * 0.56 + p.tone * 0.16, 0, 1);
      const glyph = value > 0.60 ? "#" : (value > 0.34 ? "|" : ":");
      writeScreen(q.x, q.y, glyph, paletteLevel("bark", value * reveal), q.depth);
    }
  }

  function drawGarland(t, cosA, sinA) {
    const winding = !intro.done;
    const progress = winding ? clamp((intro.time - INTRO.lightsStart) / INTRO.lightsDuration, 0, 1) : 1;
    if (progress <= 0) return;

    const headU = easeInOutCubic(progress);
    const headActive = winding && progress < 1;
    let head = null;

    for (let i = 0; i < scene.garland.length; i++) {
      const p = scene.garland[i];
      if (headActive && p.u > headU + 0.006) continue;

      const x = p.x * cosA - p.z * sinA;
      const z = p.x * sinA + p.z * cosA;
      const q = project(x, p.y, z);
      if (!q) continue;

      const nrx = p.nx * cosA - p.nz * sinA;
      const nrz = p.nx * sinA + p.nz * cosA;
      const facing = 0.5 + 0.5 * nrz;
      const twinkle = 0.5 + 0.5 * Math.sin(t * 1.15 + p.phase + p.u * 18);
      const nearHead = headActive && headU - p.u < 0.035;
      const value = clamp(0.20 + facing * 0.38 + twinkle * 0.28 + (nearHead ? 0.28 : 0), 0, 1);
      const level = clamp(Math.floor(value * PALETTES.gold.length), 0, PALETTES.gold.length - 1);
      const glyph = nearHead ? "*" : GARLAND_GLYPHS[Math.floor(mod(i * 0.37 + p.u * 5, GARLAND_GLYPHS.length))];

      writeScreen(q.x, q.y, glyph, nearHead ? PALETTE_IDS.light[2] : PALETTE_IDS.gold[level], q.depth - 0.015);

      if (headActive && p.u <= headU) {
        head = { x: q.x, y: q.y, depth: q.depth };
      }

      if (headActive && headU - p.u < 0.075 && i % 3 === 0) {
        const tail = 1 - (headU - p.u) / 0.075;
        addGlow(q.x, q.y, 24 + tail * 18, 0.05 + tail * 0.17, "gold", q.depth - 0.015);
      }

      if (i % 96 === 0) {
        addGlow(q.x, q.y, 44, 0.13 + twinkle * 0.13, "gold", q.depth - 0.015);
      }
    }

    if (headActive && head) {
      writeScreen(head.x, head.y, "@", PALETTE_IDS.light[2], 0.001);
      addGlow(head.x, head.y, 72, 0.5, "gold", head.depth, true);
      addGlow(head.x, head.y, 28, 0.62, "star", head.depth, true);

      for (let k = 0; k < 3; k++) {
        const a = t * 1.8 + k * 2.094;
        const r = 13 + k * 7;
        writeScreen(head.x + Math.cos(a) * r, head.y + Math.sin(a) * r * 0.8, "+", PALETTE_IDS.gold[4], 0.001);
      }
    }
  }

  function drawOrnaments(t, cosA, sinA) {
    for (let oi = 0; oi < scene.ornaments.length; oi++) {
      const o = scene.ornaments[oi];
      const age = intro.done ? 8 : intro.time - o.introAt;
      if (!intro.done && age < 0) {
        o.screen = null;
        continue;
      }

      const pop = intro.done ? 0 : clamp(1 - age / 0.55, 0, 1);
      const pulse = 0.66 + 0.34 * Math.sin(t * o.speed + o.phase);
      const facingBase = 0.72 + pulse * 0.28;

      for (let i = 0; i < o.points.length; i++) {
        const p = o.points[i];
        const x = p.x * cosA - p.z * sinA;
        const z = p.x * sinA + p.z * cosA;
        const q = project(x, p.y, z);
        if (!q) continue;

        const nrx = p.nx * cosA - p.nz * sinA;
        const nrz = p.nx * sinA + p.nz * cosA;
        const light = Math.max(0, nrx * LIGHT.x + p.ny * LIGHT.y + nrz * LIGHT.z);
        const front = 0.5 + 0.5 * nrz;
        const value = clamp(0.24 + light * 0.62 + front * 0.18 + p.tone * 0.10 + pop * 0.2, 0, 1) * facingBase;
        const level = clamp(Math.floor(1 + value * (PALETTES[o.palette].length - 2)), 1, PALETTES[o.palette].length - 1);
        const glyph = value > 0.82 ? "@" : (value > 0.54 ? "O" : (value > 0.3 ? "o" : "*"));
        writeScreen(q.x, q.y, glyph, PALETTE_IDS[o.palette][level], q.depth - 0.035);
      }

      const cx = o.cx * cosA - o.cz * sinA;
      const cz = o.cx * sinA + o.cz * cosA;
      const center = project(cx, o.cy, cz);
      if (center) {
        const radial = Math.hypot(cx, cz) || 1;
        o.screen = {
          x: center.x,
          y: center.y,
          depth: center.depth,
          facing: 0.5 + 0.5 * (cz / radial)
        };
        const glyph = o.radius > 0.077 ? "@" : "O";
        const color = PALETTE_IDS[o.palette][PALETTES[o.palette].length - 1];
        writeScreen(center.x, center.y, glyph, color, center.depth - o.radius * 0.88);
        addGlow(center.x, center.y, (74 + o.radius * 500) * (1 + pop * 0.45), 0.22 + pulse * 0.34 + pop * 0.22, o.glow, center.depth);
        addGlow(center.x, center.y, 26 + o.radius * 150, 0.22 + pulse * 0.2, o.glow, center.depth);

        if (pop > 0.25) {
          const sparkRadius = 14 + (1 - pop) * 18;
          for (let k = 0; k < 3; k++) {
            const a = o.introSeed * TAU + k * (TAU / 3) + (1 - pop) * 0.9;
            writeScreen(center.x + Math.cos(a) * sparkRadius, center.y + Math.sin(a) * sparkRadius, "+", PALETTE_IDS.light[2], center.depth - 0.06);
          }
        }
      } else {
        o.screen = null;
      }
    }
  }

  function drawLights(t, cosA, sinA) {
    for (let i = 0; i < scene.lights.length; i++) {
      const p = scene.lights[i];
      if (p.y < TREE.bough) {
        p.screen = null;
        continue;
      }
      const age = intro.done ? 8 : intro.time - p.introAt;
      if (!intro.done && age < 0) {
        p.screen = null;
        continue;
      }

      const pop = intro.done ? 0 : clamp(1 - age / 0.45, 0, 1);
      const x = p.x * cosA - p.z * sinA;
      const z = p.x * sinA + p.z * cosA;
      const q = project(x, p.y, z);
      if (!q) {
        p.screen = null;
        continue;
      }

      const nrx = p.nx * cosA - p.nz * sinA;
      const nrz = p.nx * sinA + p.nz * cosA;
      const front = 0.5 + 0.5 * nrz;
      const twinkle = 0.5 + 0.5 * Math.sin(t * p.speed + p.phase);
      const value = clamp((0.18 + p.base * 0.45 + twinkle * 0.42 + pop * 0.22) * (0.45 + front * 0.55), 0, 1);
      const level = clamp(Math.floor(1 + value * (PALETTES[p.palette].length - 2)), 1, PALETTES[p.palette].length - 1);
      const glyph = LIGHT_GLYPHS[clamp(Math.floor(value * LIGHT_GLYPHS.length), 0, LIGHT_GLYPHS.length - 1)];

      p.screen = { x: q.x, y: q.y, depth: q.depth, front, value };
      writeScreen(q.x, q.y, glyph, PALETTE_IDS[p.palette][level], q.depth - 0.06);

      if ((twinkle > 0.66 && i % 3 === 0) || pop > 0.2) {
        addGlow(q.x, q.y, 30 + twinkle * 22 + pop * 22, 0.13 + twinkle * 0.17 + pop * 0.2, p.glow, q.depth);
      }
    }
  }

  /* Clickable lights. Ice calls heavy snow, gold calls a meteor shower,
   * red calls Santa's sleigh across the sky. Everything is ASCII. */
  function hitLightTarget(x, y) {
    if (intro.active || !intro.done || state.paused || reduceMotion || letterOpen) return null;

    const lightRadius = Math.max(17, view.cellH * 1.35);
    const ornamentRadius = Math.max(22, view.cellH * 1.8);
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < scene.lights.length; i++) {
      const p = scene.lights[i];
      const s = p.screen;
      if (!s || s.front < 0.18) continue;
      const d = Math.hypot(x - s.x, y - s.y);
      if (d > lightRadius) continue;
      const score = d / lightRadius;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }

    for (let i = 0; i < scene.ornaments.length; i++) {
      const o = scene.ornaments[i];
      const s = o.screen;
      if (!s || s.facing < 0.12) continue;
      const d = Math.hypot(x - s.x, y - s.y);
      if (d > ornamentRadius) continue;
      const score = d / ornamentRadius;
      if (score < bestScore) {
        bestScore = score;
        best = o;
      }
    }

    return best;
  }

  function startHeavySnow() {
    const ev = skyFx.snow;
    ev.start = state.time;
    ev.duration = 8.2;
    const count = Math.round(clamp((view.w * view.h) / 2500, 160, 560));
    const glyphSets = [
      [".", ",", "'"],
      ["*", "+", "."],
      ["*", "x", "+"]
    ];
    ev.flakes = [];
    for (let i = 0; i < count; i++) {
      const roll = Math.random();
      const layer = roll < 0.55 ? 0 : (roll < 0.9 ? 1 : 2);
      const glyphs = glyphSets[layer];
      ev.flakes.push({
        x: Math.random(),
        y: Math.random(),
        speed: 0.07 + Math.random() * 0.13 + layer * 0.03,
        drift: -0.018 + Math.random() * 0.05,
        sway: 0.008 + Math.random() * 0.03,
        freq: 0.6 + Math.random() * 1.4,
        phase: Math.random() * TAU,
        layer,
        glyph: glyphs[Math.floor(Math.random() * glyphs.length)]
      });
    }
  }

  function startMeteorShower() {
    const ev = skyFx.meteors;
    ev.start = state.time;
    ev.duration = 7.2;
    ev.items = [];
    const count = 26;
    for (let i = 0; i < count; i++) {
      const angle = 0.48;
      ev.items.push({
        delay: (i / count) * 4.6 + Math.random() * 0.25,
        life: 1.0 + Math.random() * 0.8,
        x: -0.12 + Math.random() * 0.55,
        y: -0.14 + Math.random() * 0.30,
        vx: Math.cos(angle),
        vy: Math.sin(angle),
        speed: 0.65 + Math.random() * 0.45,
        tail: 110 + Math.random() * 160,
        segs: 10 + (i % 4) * 2,
        shade: i % 3
      });
    }
  }

  function startSleighFlyby() {
    skyFx.sleigh.start = state.time;
    skyFx.sleigh.duration = 9.6;
  }

  function triggerLightTarget(target) {
    if (!target || !target.screen) return;
    if (intro.active || !intro.done || state.paused || reduceMotion || letterOpen) return;

    if (target.palette === "ice") startHeavySnow();
    else if (target.palette === "gold") startMeteorShower();
    else if (target.palette === "red") startSleighFlyby();
  }

  function stopSkyFx() {
    skyFx.snow.start = -Infinity;
    skyFx.meteors.start = -Infinity;
    skyFx.sleigh.start = -Infinity;
    skyFx.snow.flakes.length = 0;
    skyFx.meteors.items.length = 0;
  }

  function drawHeavySnow(t) {
    const ev = skyFx.snow;
    const age = t - ev.start;
    if (age < 0 || age > ev.duration || !ev.flakes.length) return;

    const fade = smoothstep(0, 0.7, age) * (1 - smoothstep(ev.duration - 1.4, ev.duration, age));
    if (fade <= 0.001) return;

    const sizes = [view.fontSize * 0.75, view.fontSize * 1.25, view.fontSize * 1.85];
    const colors = [PALETTE_IDS.snow[4], PALETTE_IDS.ice[5], PALETTE_IDS.snow[5]];
    const opacities = [0.40, 0.55, 0.78];
    const spanX = view.w + 160;
    const spanY = view.h + 160;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (let layer = 0; layer < 3; layer++) {
      ctx.font = `600 ${sizes[layer]}px ${view.mono}`;
      ctx.fillStyle = COLORS[colors[layer]];
      for (let i = 0; i < ev.flakes.length; i++) {
        const f = ev.flakes[i];
        if (f.layer !== layer) continue;
        const y = mod(f.y + age * f.speed, 1.15) * spanY - 80;
        const x = mod(f.x + age * f.drift + Math.sin(age * f.freq + f.phase) * f.sway, 1.15) * spanX - 80;
        ctx.globalAlpha = opacities[layer] * fade;
        ctx.fillText(f.glyph, x, y);
      }
    }

    ctx.restore();
  }

  function drawMeteorShower(t) {
    const ev = skyFx.meteors;
    const age = t - ev.start;
    if (age < 0 || age > ev.duration || !ev.items.length) return;

    const fade = smoothstep(0, 0.5, age) * (1 - smoothstep(ev.duration - 1.1, ev.duration, age));
    if (fade <= 0.001) return;

    const scale = clamp(Math.min(view.w, view.h) / 900, 0.64, 1.12);
    ctx.save();
    ctx.font = `600 ${view.fontSize * 1.12}px ${view.mono}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (let i = 0; i < ev.items.length; i++) {
      const m = ev.items[i];
      const local = age - m.delay;
      if (local < 0 || local > m.life) continue;

      const u = local / m.life;
      const alpha = fade * (1 - u);
      const hx = m.x * view.w + m.vx * m.speed * local * view.h;
      const hy = m.y * view.h + m.vy * m.speed * local * view.h;
      const tail = m.tail * scale;

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const glowSize = (30 + m.tail * 0.36) * scale;
      ctx.globalAlpha = 0.38 * alpha;
      ctx.drawImage(glowSprites.gold, hx - glowSize / 2, hy - glowSize / 2, glowSize, glowSize);
      ctx.restore();

      for (let k = m.segs; k >= 1; k--) {
        const f = k / m.segs;
        const tx = hx - m.vx * tail * f;
        const ty = hy - m.vy * tail * f;
        const color = f < 0.36 ? PALETTE_IDS.gold[6] : (f < 0.7 ? PALETTE_IDS.gold[5] : PALETTE_IDS.gold[4]);
        ctx.globalAlpha = alpha * (1 - f) * 0.95;
        ctx.fillStyle = COLORS[color];
        ctx.fillText(k % 3 === 0 ? "*" : (k % 2 === 0 ? "+" : "."), tx, ty);
      }

      ctx.globalAlpha = alpha;
      ctx.fillStyle = COLORS[PALETTE_IDS.gold[6]];
      ctx.fillText("*", hx, hy);
    }

    ctx.restore();
  }

  function drawSleighFlyby(t) {
    const ev = skyFx.sleigh;
    const age = t - ev.start;
    if (age < 0 || age > ev.duration) return;

    const fade = smoothstep(0, 0.7, age) * (1 - smoothstep(ev.duration - 1.2, ev.duration, age));
    if (fade <= 0.001) return;

    const cols = SLEIGH_PIXELS[0].length;
    const rows = SLEIGH_PIXELS.length;
    const charW = view.cellW;
    const lineH = view.cellH;
    const rawW = cols * charW;
    const scale = Math.min(0.84, (view.w * 0.70) / rawW);
    const artW = rawW * scale;
    const artH = rows * lineH * scale;
    const progress = clamp(age / ev.duration, 0, 1);
    const x = -artW - 24 + progress * (view.w + artW + 60);
    const y = view.h * 0.04 - Math.sin(progress * Math.PI) * view.h * 0.018 + Math.sin(age * 2.1) * 2.5;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const glowW = artW * 0.88;
    ctx.globalAlpha = 0.11 * fade;
    ctx.drawImage(glowSprites.red, x + artW * 0.30 - glowW / 2, y + artH * 0.48 - glowW / 2, glowW, glowW);
    ctx.globalAlpha = 0.08 * fade;
    ctx.drawImage(glowSprites.gold, x + artW * 0.78 - glowW / 2, y + artH * 0.48 - glowW / 2, glowW, glowW);
    ctx.restore();

    /* Stardust trailing behind the sleigh, which is flying to the right. */
    ctx.font = view.font;
    for (let k = 0; k < 24; k++) {
      const f = k / 24;
      const tx = x - f * (artW * 0.45 + 64 * scale) + Math.sin(age * 1.5 + k * 1.3) * 4;
      const ty = y + artH * 0.56 + Math.sin(age * 1.9 + k * 2.1) * (7 + 10 * f) * scale + (k % 3 - 1) * artH * 0.07;
      ctx.globalAlpha = fade * (1 - f) * 0.36;
      ctx.fillStyle = COLORS[PALETTE_IDS.gold[k % 2 ? 6 : 5]];
      ctx.fillText(k % 3 === 0 ? "*" : (k % 2 === 0 ? "+" : "."), tx, ty);
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.font = view.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = fade;

    for (let i = 0; i < SLEIGH_CELLS.length; i++) {
      const cell = SLEIGH_CELLS[i];
      ctx.fillStyle = cell.color;
      ctx.fillText(cell.glyph, (cell.x + 0.5) * charW, (cell.y + 0.5) * lineH);
    }

    ctx.restore();
    ctx.restore();
  }

  function drawSkyFx(t) {
    drawHeavySnow(t);
    drawMeteorShower(t);
    drawSleighFlyby(t);
  }

  /* ------------------------------------------------------------------ *
   *  Render: star & snow
   * ------------------------------------------------------------------ */

  function starPolygon(radiusX, radiusY, rotation) {
    const points = [];
    for (let i = 0; i < 10; i++) {
      const a = rotation + i * Math.PI / 5;
      const scale = i % 2 === 0 ? 1 : 0.405;
      points.push({
        x: Math.cos(a) * radiusX * scale,
        y: Math.sin(a) * radiusY * scale
      });
    }
    return points;
  }

  function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y;
      const xj = poly[j].x, yj = poly[j].y;
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function distanceToPolygonEdge(x, y, poly) {
    let closest = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = poly[j].x, ay = poly[j].y;
      const bx = poly[i].x, by = poly[i].y;
      const vx = bx - ax, vy = by - ay;
      const len2 = vx * vx + vy * vy || 1;
      const t = clamp(((x - ax) * vx + (y - ay) * vy) / len2, 0, 1);
      const ex = x - (ax + vx * t);
      const ey = y - (ay + vy * t);
      closest = Math.min(closest, Math.hypot(ex, ey));
    }
    return closest;
  }

  function drawStar(t) {
    const p = project(0, TREE.starY, 0);
    if (!p) return;

    const introOn = !intro.done;
    const starAge = introOn ? intro.time - INTRO.starAt : 9;
    if (introOn && starAge < 0) return;

    const pop = introOn ? clamp(starAge / 0.55, 0, 1) : 1;
    const scale = introOn ? Math.max(0.06, easeOutBack(pop)) : 1;
    const flash = introOn ? clamp(1 - starAge / 1.05, 0, 1) : 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.25);
    const radius = clamp(Math.min(view.h * 0.071, view.w * 0.115), 32, 76) * state.zoom * (0.98 + pulse * 0.035) * scale;
    const radiusY = radius * 1.22;
    const rotation = -Math.PI / 2 + Math.sin(t * 0.34) * 0.055 + (1 - pop) * 0.22;
    const poly = starPolygon(radius, radiusY, rotation);

    const minCol = Math.max(0, Math.floor((p.x - radius) / view.cellW) - 1);
    const maxCol = Math.min(view.cols - 1, Math.ceil((p.x + radius) / view.cellW) + 1);
    const minRow = Math.max(0, Math.floor((p.y - radiusY) / view.cellH) - 1);
    const maxRow = Math.min(view.rows - 1, Math.ceil((p.y + radiusY) / view.cellH) + 1);

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const sx = col * view.cellW + view.cellW / 2;
        const sy = row * view.cellH + view.cellH / 2;
        const dx = sx - p.x;
        const dy = sy - p.y;
        if (!pointInPolygon(dx, dy, poly)) continue;

        const d = Math.hypot(dx / radius, dy / radiusY);
        const rim = distanceToPolygonEdge(dx, dy, poly) < Math.max(view.cellW, view.cellH) * 0.58;
        let glyph, color;

        if (rim) {
          glyph = d > 0.83 ? "+" : "*";
          color = PALETTE_IDS.light[2];
        } else if (d < 0.18) {
          glyph = "@";
          color = PALETTE_IDS.light[2];
        } else if (d < 0.42) {
          glyph = "#";
          color = PALETTE_IDS.gold[6];
        } else {
          glyph = ".";
          color = PALETTE_IDS.gold[4];
        }
        writeCell(col, row, glyph, color, 0.001);
      }
    }

    /* Give the two lower points a little more reach than the coarse grid allows. */
    for (const index of [4, 6]) {
      const a = rotation + index * Math.PI / 5;
      for (let k = 0; k < 5; k++) {
        const t = 0.34 + k * 0.17;
        const lx = p.x + Math.cos(a) * radius * t;
        const ly = p.y + Math.sin(a) * radiusY * t;
        writeScreen(lx, ly, k > 2 ? "+" : "*", PALETTE_IDS.light[2], 0.001);
      }
    }

    addGlow(p.x, p.y, radiusY * 7.0, 0.12 + pulse * 0.04 + flash * 0.22, "star", 0.001, true);
    addGlow(p.x, p.y, radiusY * 3.5, 0.27 + pulse * 0.12 + flash * 0.30, "star", 0.001, true);
    addGlow(p.x, p.y, radiusY * 1.7, 0.48 + flash * 0.28, "star", 0.001, true);

    if (flash > 0.01) {
      addGlow(p.x, p.y, Math.min(view.w, view.h) * (1.0 + (1 - flash) * 0.8), flash * 0.16, "star", 0.001, true);
    }

    if (introOn && starAge >= 0 && starAge < 1.15) {
      const wave = clamp(starAge / 1.15, 0, 1);
      const baseRadius = clamp(Math.min(view.h * 0.071, view.w * 0.115), 32, 76) * state.zoom;
      const ringRadius = baseRadius * (0.75 + ease(wave) * 5.4);

      for (let i = 0; i < 34; i++) {
        const a = (i / 34) * TAU + rotation * 0.32;
        const wobble = 1 + Math.sin(i * 2.3 + t * 0.8) * 0.055;
        const x = p.x + Math.cos(a) * ringRadius * wobble;
        const y = p.y + Math.sin(a) * ringRadius * 0.74;
        const glyph = wave < 0.30 ? "*" : (wave < 0.62 ? "+" : ".");
        const color = wave < 0.30 ? PALETTE_IDS.light[2] : (wave < 0.62 ? PALETTE_IDS.gold[5] : PALETTE_IDS.gold[3]);
        writeScreen(x, y, glyph, color, 0.001);
      }
    }
  }

  function drawSnow(t) {
    for (let i = 0; i < scene.snow.length; i++) {
      const p = scene.snow[i];
      const y = -2.15 + mod(p.y + 2.15 - p.speed * t, 7.25);
      const x = p.x + Math.sin(t * 0.28 + p.phase) * p.sway;
      const q = project(x, y, p.z);
      if (!q || q.x < -8 || q.x > view.w + 8 || q.y < -8 || q.y > view.h + 8) continue;

      const depthFade = clamp((11.5 - q.depth) / 4.2, 0.2, 1);
      const value = clamp((0.24 + p.size * 0.52) * (0.38 + depthFade * 0.62), 0, 0.92);
      const glyph = p.size > 0.82 ? (q.depth < 9.4 ? "+" : ":") : SNOW_GLYPHS[clamp(Math.floor(value * SNOW_GLYPHS.length), 0, SNOW_GLYPHS.length - 1)];
      const color = p.size > 0.9 ? PALETTE_IDS.snow[5] : paletteLevel("snow", value);
      writeScreen(q.x, q.y, glyph, color, q.depth - 0.02);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Composite
   * ------------------------------------------------------------------ */

  function drawGlowLayer() {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < scene.glows.length; i++) {
      const g = scene.glows[i];
      let alpha = g.alpha;

      if (!g.always) {
        const col = clamp(Math.floor(g.x / view.cellW), 0, view.cols - 1);
        const row = clamp(Math.floor(g.y / view.cellH), 0, view.rows - 1);
        const d = cellDepth[row * view.cols + col];
        if (Number.isFinite(d) && d < g.depth - 0.32) alpha *= 0.26;
      }

      const sprite = glowSprites[g.kind] || glowSprites.gold;
      const h = g.size * g.squash;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.drawImage(sprite, g.x - g.size / 2, g.y - h / 2, g.size, h);
    }
    ctx.restore();
  }

  function drawCells() {
    const total = view.cols * view.rows;
    for (let i = 0; i < colorBuckets.length; i++) colorBuckets[i].length = 0;

    for (let i = 0; i < total; i++) {
      const c = cellColor[i];
      if (c !== EMPTY) colorBuckets[c].push(i);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = view.font;

    for (let c = 0; c < colorBuckets.length; c++) {
      const bucket = colorBuckets[c];
      if (!bucket.length) continue;
      ctx.fillStyle = COLORS[c];
      for (let i = 0; i < bucket.length; i++) {
        const idx = bucket[i];
        const col = idx % view.cols;
        const row = (idx / view.cols) | 0;
        const glyph = cellGlyph[idx];
        if (!glyph) continue;
        ctx.fillText(CHAR_CACHE[glyph], col * view.cellW + view.cellW / 2, row * view.cellH + view.cellH * 0.515);
      }
    }
  }

  function render(t) {
    cellDepth.fill(1e9);
    cellColor.fill(EMPTY);
    scene.glows.length = 0;

    ctx.clearRect(0, 0, view.w, view.h);

    drawSky(t);
    drawGround(t);
    drawSnow(t);

    const cosA = Math.cos(state.angle);
    const sinA = Math.sin(state.angle);
    drawTrunk(cosA, sinA);
    drawTrunkBase(cosA, sinA);
    drawFoliage(t, cosA, sinA);
    drawWrappingRibbons(t);
    drawGarland(t, cosA, sinA);
    drawLights(t, cosA, sinA);
    drawOrnaments(t, cosA, sinA);

    const formation = intro.done ? 1 : smoothstep(INTRO.treeStart, INTRO.treeEnd + 0.10, intro.time);
    if (formation > 0.01) {
      const halo = project(0, TREE.bottom + TREE.height * 0.44, 0);
      if (halo) addGlow(halo.x, halo.y, Math.min(view.w, view.h) * 1.08, 0.11 * formation, "pine", halo.depth, true);

      const base = project(0, TREE.bottom, 0);
      if (base) {
        addGlow(base.x, base.y + view.cellH * 0.8, Math.min(view.w, view.h) * 0.92, 0.20 * formation, "pine", base.depth, true, 0.42);
        addGlow(base.x, base.y + view.cellH * 0.7, Math.min(view.w, view.h) * 0.66, 0.14 * formation, "ice", base.depth, true, 0.30);
      }
    }

    drawStar(t);
    drawSkyFx(t);
    drawGlowLayer();
    drawCells();
    updateStarButton();

    document.body.classList.add("is-ready");
  }

  /* ------------------------------------------------------------------ *
   *  Loop, interaction, chrome
   * ------------------------------------------------------------------ */

  const pauseButton = document.getElementById("pauseToggle");
  const pauseLabel = document.getElementById("pauseLabel");
  const skipButton = document.getElementById("skipIntro");
  const replayButton = document.getElementById("replayIntro");
  const introStatus = document.getElementById("introStatus");
  const introSteps = Array.from(document.querySelectorAll(".intro-step"));
  const starButton = document.getElementById("starButton");
  const letterLayer = document.getElementById("letterLayer");
  const letterBackdrop = document.getElementById("letterBackdrop");
  const letterClose = document.getElementById("letterClose");
  const letterCloseBottom = document.getElementById("letterCloseBottom");
  const letterPanel = letterLayer.querySelector(".letter");
  const bgm = document.getElementById("bgm");
  const musicToggle = document.getElementById("musicToggle");
  let letterOpen = false;

  function syncPauseUI() {
    const paused = state.paused;
    pauseButton.setAttribute("aria-pressed", paused ? "true" : "false");
    pauseButton.setAttribute("aria-label", paused ? "播放动画" : "暂停动画");
    pauseLabel.textContent = paused ? "继续" : "暂停";
    document.body.classList.toggle("is-paused", paused);
  }

  function setPaused(paused) {
    if (state.paused === paused) return;
    state.paused = paused;
    state.velocity = 0;
    state.lastFrame = performance.now();
    if (paused) canvas.style.cursor = "";
    syncPauseUI();
    if (state.paused) render(state.time);
  }

  const music = {
    on: false,
    autoStart: true,
    level: 0.44,
    fadeRaf: 0
  };

  function syncMusicUI() {
    if (!musicToggle) return;
    musicToggle.setAttribute("aria-pressed", music.on ? "true" : "false");
    musicToggle.setAttribute("aria-label", music.on ? "暂停背景音乐" : "播放背景音乐");
  }

  function cancelMusicFade() {
    if (music.fadeRaf) {
      cancelAnimationFrame(music.fadeRaf);
      music.fadeRaf = 0;
    }
  }

  function fadeMusicTo(target, duration, done) {
    if (!bgm) return;
    cancelMusicFade();
    const from = bgm.volume;
    const started = performance.now();
    const step = (now) => {
      const u = clamp((now - started) / duration, 0, 1);
      bgm.volume = from + (target - from) * u;
      if (u < 1) {
        music.fadeRaf = requestAnimationFrame(step);
      } else {
        music.fadeRaf = 0;
        bgm.volume = target;
        if (done) done();
      }
    };
    music.fadeRaf = requestAnimationFrame(step);
  }

  function loadMusicSource() {
    if (!bgm || bgm.getAttribute("src")) return;
    bgm.src = "bgm-64.mp3";
    bgm.load();
  }

  function startMusic(isAutomatic = false) {
    if (!bgm || music.on) return;
    music.on = true;
    syncMusicUI();
    loadMusicSource();
    bgm.volume = 0;

    const failed = () => {
      if (!music.on) return;
      music.on = false;
      syncMusicUI();
      if (!isAutomatic) music.autoStart = false;
    };

    let playResult;
    try {
      playResult = bgm.play();
    } catch (_) {
      failed();
      return;
    }

    if (playResult && typeof playResult.then === "function") {
      playResult.then(() => {
        if (!music.on) {
          bgm.pause();
          return;
        }
        music.autoStart = false;
        fadeMusicTo(music.level, 900);
      }).catch(failed);
    } else {
      music.autoStart = false;
      fadeMusicTo(music.level, 900);
    }
  }

  function stopMusic() {
    if (!bgm || !music.on) return;
    music.autoStart = false;
    music.on = false;
    syncMusicUI();
    fadeMusicTo(0, 500, () => {
      if (!music.on) bgm.pause();
    });
  }

  function autoStartMusic(event) {
    if (!music.autoStart) return;
    const target = event && event.target;
    if (target && target.closest) {
      if (target.closest("#musicToggle") || target.closest("audio")) return;
    }
    startMusic(true);
  }

  function setIntroPhase(index) {
    if (intro.phase === index) return;
    intro.phase = index;
    for (let i = 0; i < introSteps.length; i++) {
      introSteps[i].classList.toggle("is-active", index === i);
    }
  }

  function finishIntro() {
    if (!intro.active) return;
    intro.active = false;
    intro.done = true;
    intro.time = INTRO.total;
    setIntroPhase(-1);
    document.body.classList.remove("intro-active");
    introStatus.setAttribute("aria-hidden", "true");
    syncPauseUI();
    if (state.paused) render(state.time);
  }

  function startIntro() {
    if (intro.active) return;
    if (state.paused) setPaused(false);

    if (letterOpen) {
      letterOpen = false;
      letterLayer.classList.remove("is-open");
      letterLayer.hidden = true;
    }
    starButton.hidden = true;
    stopSkyFx();
    canvas.style.cursor = "";

    intro.active = true;
    intro.done = false;
    intro.time = 0;
    intro.phase = -1;
    state.angle = 0.42;
    state.velocity = 0;
    state.zoom = 1;
    state.targetZoom = 1;
    state.dragging = false;
    state.lastFrame = performance.now();

    document.body.classList.add("intro-active");
    introStatus.setAttribute("aria-hidden", "false");
    setIntroPhase(0);
    syncPauseUI();
    render(state.time);
  }

  function updateStarButton() {
    const live = intro.done && !letterOpen;
    if (!live) {
      starButton.hidden = true;
      return;
    }

    const q = project(0, TREE.starY, 0);
    if (!q) {
      starButton.hidden = true;
      return;
    }

    starButton.hidden = false;
    starButton.style.left = `${q.x}px`;
    starButton.style.top = `${q.y}px`;
  }

  function openLetter() {
    if (!intro.done || letterOpen) return;
    letterOpen = true;
    starButton.hidden = true;
    canvas.style.cursor = "";
    letterLayer.hidden = false;
    letterPanel.scrollTop = 0;
    requestAnimationFrame(() => letterLayer.classList.add("is-open"));
    letterClose.focus({ preventScroll: true });
  }

  function closeLetter(restoreFocus = true) {
    if (!letterOpen) return;
    letterOpen = false;
    letterLayer.classList.remove("is-open");
    letterClose.blur();
    setTimeout(() => {
      letterLayer.hidden = true;
      if (intro.done) {
        starButton.hidden = false;
        if (restoreFocus) starButton.focus({ preventScroll: true });
      }
    }, 300);
  }

  starButton.addEventListener("click", openLetter);
  letterClose.addEventListener("click", () => closeLetter(true));
  letterCloseBottom.addEventListener("click", () => closeLetter(true));
  letterBackdrop.addEventListener("click", () => closeLetter(true));

  pauseButton.addEventListener("click", () => setPaused(!state.paused));
  skipButton.addEventListener("click", finishIntro);
  replayButton.addEventListener("click", startIntro);
  musicToggle.addEventListener("click", () => {
    music.autoStart = false;
    if (music.on) stopMusic();
    else startMusic(false);
  });

  window.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    autoStartMusic(event);
  }, { capture: true, passive: true });

  window.addEventListener("click", (event) => {
    if (!music.autoStart) return;
    autoStartMusic(event);
  }, { capture: true });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Tab" || event.key === "Shift" || event.key === "Control" ||
        event.key === "Alt" || event.key === "Meta") return;
    autoStartMusic(event);
  }, { capture: true });

  const pointers = new Map();
  const drag = {
    active: false,
    x: 0,
    startX: 0,
    startY: 0,
    time: 0,
    moved: false,
    multi: false
  };
  const pinch = {
    active: false,
    distance: 1,
    zoom: 1
  };

  function zoomLimits() {
    return view.portrait ? { min: 0.88, max: 1.12 } : { min: 0.84, max: 1.28 };
  }

  function twoPointerDistance() {
    const [a, b] = Array.from(pointers.values());
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (intro.active) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    canvas.classList.add("is-grabbing");
    canvas.style.cursor = "";

    state.dragging = true;
    state.velocity = 0;

    if (pointers.size === 1) {
      drag.active = true;
      drag.x = e.clientX;
      drag.startX = e.clientX;
      drag.startY = e.clientY;
      drag.time = performance.now();
      drag.moved = false;
      drag.multi = false;
      pinch.active = false;
    } else if (pointers.size === 2) {
      drag.active = false;
      drag.moved = true;
      drag.multi = true;
      pinch.active = true;
      pinch.distance = twoPointerDistance();
      pinch.zoom = state.zoom;
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) {
      if (!state.dragging && !intro.active) {
        canvas.style.cursor = hitLightTarget(e.clientX, e.clientY) ? "pointer" : "";
      }
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinch.active && pointers.size >= 2) {
      const limits = zoomLimits();
      const next = clamp(pinch.zoom * twoPointerDistance() / pinch.distance, limits.min, limits.max);
      state.targetZoom = next;
      state.zoom = next;
      if (state.paused) render(state.time);
      return;
    }

    if (!drag.active) return;
    const now = performance.now();
    const dt = Math.max(0.012, Math.min(0.08, (now - drag.time) / 1000));
    const dx = e.clientX - drag.x;

    if (Math.abs(dx) > 0.3) {
      drag.moved = true;
      state.angle += dx * 0.0072;
      state.velocity = clamp((dx * 0.0072) / dt * 0.23, -3.4, 3.4);
      drag.time = now;
      drag.x = e.clientX;
      state.dirty = true;
      if (state.paused) render(state.time);
    }
  });

  function releasePointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

    if (pointers.size === 1) {
      const remaining = Array.from(pointers.values())[0];
      drag.active = true;
      drag.x = remaining.x;
      drag.time = performance.now();
      drag.moved = true;
      pinch.active = false;
      state.velocity = 0;
    } else if (pointers.size === 0) {
      const wasTap = e.type === "pointerup" && !drag.multi &&
        Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 10;

      drag.active = false;
      pinch.active = false;
      state.dragging = false;
      canvas.classList.remove("is-grabbing");
      if (!drag.moved) state.velocity = 0;

      if (wasTap) {
        const target = hitLightTarget(drag.startX, drag.startY);
        if (target) triggerLightTarget(target);
      }

      if (!intro.active && !state.paused) {
        canvas.style.cursor = hitLightTarget(e.clientX, e.clientY) ? "pointer" : "";
      }
    } else {
      pinch.distance = twoPointerDistance();
      pinch.zoom = state.zoom;
    }
  }

  canvas.addEventListener("pointerup", releasePointer);
  canvas.addEventListener("pointercancel", releasePointer);
  canvas.addEventListener("pointerleave", () => {
    if (!state.dragging) canvas.style.cursor = "";
  });
  canvas.addEventListener("lostpointercapture", (e) => {
    if (pointers.has(e.pointerId)) releasePointer(e);
  });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (intro.active) return;
    const zoom = zoomLimits();
    const factor = Math.exp(-e.deltaY * 0.00115);
    state.targetZoom = clamp(state.targetZoom * factor, zoom.min, zoom.max);
    if (state.paused) {
      state.zoom = state.targetZoom;
      render(state.time);
    }
  }, { passive: false });

  canvas.addEventListener("dblclick", () => {
    if (intro.active) return;
    state.angle = 0.42;
    state.velocity = 0;
    state.targetZoom = 1;
    state.zoom = 1;
    state.dirty = true;
    if (state.paused) render(state.time);
  });

  window.addEventListener("keydown", (e) => {
    if (letterOpen) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeLetter(true);
      }
      return;
    }
    if (e.target && e.target.closest && e.target.closest("button")) return;
    if (e.code === "Space") {
      e.preventDefault();
      setPaused(!state.paused);
    } else if (e.key === "Escape" && intro.active) {
      finishIntro();
    }
  });

  let resizeQueued = false;
  window.addEventListener("resize", () => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      resize();
    });
  });

  document.addEventListener("visibilitychange", () => {
    state.lastFrame = performance.now();
  });

  function loop(now) {
    const dt = clamp((now - (state.lastFrame || now)) / 1000, 0, 0.05);
    state.lastFrame = now;

    if (!state.paused) {
      state.time += dt;

      if (intro.active) {
        intro.time += dt;
        const phase = intro.time < INTRO.lightsStart ? 0 : (intro.time < INTRO.starAt ? 1 : 2);
        setIntroPhase(phase);
        if (intro.time >= INTRO.total) finishIntro();
      }

      if (!intro.active && !state.dragging) {
        state.angle += (0.115 + state.velocity) * dt;
        state.velocity *= Math.exp(-dt * 2.2);
        if (Math.abs(state.velocity) < 0.0015) state.velocity = 0;
      }

      const smoothing = 1 - Math.exp(-dt * 7.5);
      state.zoom += (state.targetZoom - state.zoom) * smoothing;
      render(state.time);
    } else if (state.dirty) {
      render(state.time);
      state.dirty = false;
    }

    requestAnimationFrame(loop);
  }

  /* ------------------------------------------------------------------ *
   *  Boot
   * ------------------------------------------------------------------ */

  function boot() {
    createScene();

    document.body.classList.toggle("intro-active", intro.active);
    introStatus.setAttribute("aria-hidden", intro.active ? "false" : "true");
    if (intro.active) setIntroPhase(0);

    syncPauseUI();
    syncMusicUI();
    resize();

    if (state.paused) {
      render(state.time);
      state.dirty = false;
    } else {
      state.lastFrame = performance.now();
      requestAnimationFrame(loop);
    }

    // The render loop services resize and pause-button redraws even when the
    // scene begins as a still frame.
    if (state.paused) requestAnimationFrame(loop);
  }

  // Let the page background and HUD paint before building the 3D scene.
  requestAnimationFrame(() => {
    requestAnimationFrame(boot);
  });
})();