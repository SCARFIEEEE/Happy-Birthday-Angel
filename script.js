(() => {
  const canvas = document.getElementById('viewport');
  const ctx = canvas.getContext('2d', { alpha: false });
  const playOverlay = document.getElementById('playOverlay');
  const playBtn = document.getElementById('playBtn');

  // Pure Stargazer Lily State — Awaits Play click, spawns closed bud, blooms to 100% + UHD ASCII greeting
  const state = {
    started: false,
    spawnAlpha: 0.0,
    cellSize: 6,           // Ultra HD 6px ASCII grid
    bloomTarget: 0.0,
    bloomCurrent: 0.0,
    openingActive: false,
    openingElapsed: 0.0,
    openingDuration: 4.5,  // Seconds to gracefully unfold into full bloom
    bannerAlpha: 0.0,
    windSpeed: 1.0,
    spinSpeed: 0.18,
    yaw: -0.22,
    pitch: 0.22,
    zoom: 0.94,
    gustVelocity: 0,
    gustOffset: 0,
    pointerX: 0,
    pointerY: 0,
    targetPointerX: 0,
    targetPointerY: 0,
    isDragging: false,
    lastMouseX: 0,
    lastMouseY: 0
  };

  const RAMP = " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";
  const RAMP_LEN = RAMP.length - 1;

  let cols = 0;
  let rows = 0;
  let zBuffer = new Float32Array(0);
  let charBuffer = new Uint16Array(0);
  let colorBuffer = new Uint32Array(0);

  // Ultra HD 3D-Beveled "HAPPY BIRTHDAY ANGEL" Heightmap & Normal Field
  let bannerVoxels = [];
  let bannerSparkles = [];

  function buildBannerField() {
    const off = document.createElement('canvas');
    const bw = 640;
    const bh = 190;
    off.width = bw;
    off.height = bh;
    const bctx = off.getContext('2d');

    bctx.clearRect(0, 0, bw, bh);
    bctx.fillStyle = '#ffffff';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';

    // Line 1: HAPPY BIRTHDAY
    bctx.font = '700 54px "Cormorant Garamond", Georgia, serif';
    bctx.fillText('HAPPY BIRTHDAY', bw * 0.5, bh * 0.34);

    // Line 2: ANGEL with delicate ornamental flourishes
    bctx.font = '700 66px "Cormorant Garamond", Georgia, serif';
    bctx.fillText('✦  ANGEL  ✦', bw * 0.5, bh * 0.72);

    const img = bctx.getImageData(0, 0, bw, bh).data;
    const alphaGrid = new Float32Array(bw * bh);
    for (let i = 0; i < bw * bh; i++) {
      alphaGrid[i] = img[i * 4 + 3] / 255;
    }

    // Two-pass 3x3 smoothing to create a plush 3D sculpted bevel heightfield
    const smooth1 = new Float32Array(bw * bh);
    const heightMap = new Float32Array(bw * bh);

    for (let y = 1; y < bh - 1; y++) {
      for (let x = 1; x < bw - 1; x++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            sum += alphaGrid[(y + dy) * bw + (x + dx)];
          }
        }
        smooth1[y * bw + x] = sum / 9;
      }
    }

    for (let y = 1; y < bh - 1; y++) {
      for (let x = 1; x < bw - 1; x++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            sum += smooth1[(y + dy) * bw + (x + dx)];
          }
        }
        heightMap[y * bw + x] = sum / 9;
      }
    }

    // Extract surface voxels with computed 3D normals for directional + rim shading
    bannerVoxels = [];
    for (let y = 2; y < bh - 2; y++) {
      const isSecondLine = y > bh * 0.52;
      for (let x = 2; x < bw - 2; x++) {
        const idx = y * bw + x;
        const h = heightMap[idx];
        const raw = alphaGrid[idx];
        if (raw < 0.14 && h < 0.22) continue;

        const dhdx = (heightMap[idx + 1] - heightMap[idx - 1]) * 2.8;
        const dhdy = (heightMap[idx + bw] - heightMap[idx - bw]) * 2.8;
        const nz = 1.0;
        const invLen = 1 / Math.hypot(-dhdx, dhdy, nz);

        bannerVoxels.push({
          nxPos: (x / bw - 0.5) * 2.0,
          nyPos: (y / bh - 0.5) * 2.0,
          elev: h,
          isRidge: h > 0.78 && raw > 0.75,
          isAngelLine: isSecondLine,
          nx: -dhdx * invLen,
          ny: dhdy * invLen,
          nz: nz * invLen
        });
      }
    }

    // Orbiting ASCII stardust sparkles around the banner
    bannerSparkles = Array.from({ length: 42 }, (_, i) => ({
      nxPos: Math.sin(i * 17.3) * 0.96,
      nyPos: Math.cos(i * 11.7) * 0.92,
      phase: i * 1.49,
      speed: 1.6 + (i % 5) * 0.42,
      char: i % 3 === 0 ? '✦' : (i % 2 === 0 ? '*' : '+')
    }));
  }

  // Ambient floating pollen motes
  const motes = Array.from({ length: 65 }, (_, i) => ({
    x: (Math.sin(i * 19.31) * 0.5) * 4.4,
    y: (Math.cos(i * 7.73) * 0.5) * 4.4,
    z: (Math.sin(i * 13.17) * 0.5) * 3.8,
    speed: 0.22 + (i % 7) * 0.065,
    phase: i * 1.37,
    isGold: i % 2 === 0
  }));

  function resizeGrid() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cw = state.cellSize * 0.62;
    const ch = state.cellSize;
    cols = Math.max(40, Math.floor(w / cw));
    rows = Math.max(30, Math.floor(h / ch));
    const total = cols * rows;

    zBuffer = new Float32Array(total);
    charBuffer = new Uint16Array(total);
    colorBuffer = new Uint32Array(total);
  }

  function packRGB(r, g, b) {
    return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function easeBotanicalBloom(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5
      ? 4 * x * x * x
      : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function startExperience() {
    if (state.started) return;
    state.started = true;
    playOverlay.classList.add('hidden');
    triggerReplayBloom();
  }

  function triggerReplayBloom() {
    if (!state.started) {
      startExperience();
      return;
    }
    state.bloomCurrent = 0.0;
    state.bloomTarget = 0.0;
    state.openingActive = true;
    state.openingElapsed = 0.0;
    state.bannerAlpha = 0.0;
    state.gustVelocity += 0.95;
  }

  // Authentic Stargazer Lily Color Shader
  function shadeStargazer(part, light, rim, u, v, speckleFactor, isOuter, alphaMul) {
    const shade = clamp(0.16 + light * 0.78 + rim * 0.28, 0.06, 1.32);

    let r = 240, g = 220, b = 235;

    if (part === 'stem' || part === 'leaf') {
      const tipTint = part === 'leaf' ? smoothstep(0.65, 1.0, u) : 0;
      r = lerp(34, 72, tipTint) * shade;
      g = lerp(128, 168, tipTint) * shade;
      b = lerp(58, 76, tipTint) * shade;
    } else if (part === 'tepals' || part === 'midrib' || part === 'speckle') {
      const distFromCenter = Math.abs(v);
      const throatStar = (1 - smoothstep(0.0, 0.34, u)) * (1 - smoothstep(0.0, 0.55, distFromCenter));
      const edgeWhite = smoothstep(0.56, 0.90, distFromCenter) + smoothstep(0.76, 0.98, u) * 0.72;
      const whiteMask = clamp(edgeWhite, 0, 1);

      const heartBlend = smoothstep(0.15, 0.65, u);
      let baseR = lerp(196, 246, heartBlend);
      let baseG = lerp(18, 56, heartBlend);
      let baseB = lerp(88, 146, heartBlend);

      if (isOuter) {
        baseR *= 0.96;
        baseG *= 0.92;
      }

      baseR = lerp(baseR, 255, whiteMask);
      baseG = lerp(baseG, 246, whiteMask);
      baseB = lerp(baseB, 252, whiteMask);

      baseR = lerp(baseR, 146, throatStar * 0.92);
      baseG = lerp(baseG, 224, throatStar * 0.95);
      baseB = lerp(baseB, 96, throatStar * 0.88);

      if (part === 'midrib') {
        const ribGreen = 1 - smoothstep(0.0, 0.52, u);
        baseR = lerp(baseR, 164, ribGreen * 0.65);
        baseG = lerp(baseG, 232, ribGreen * 0.65);
        baseB = lerp(baseB, 118, ribGreen * 0.65);
      }

      if (part === 'speckle' && speckleFactor > 0) {
        baseR = lerp(baseR, 82, speckleFactor);
        baseG = lerp(baseG, 4, speckleFactor);
        baseB = lerp(baseB, 34, speckleFactor);
      }

      r = baseR * shade;
      g = baseG * shade;
      b = baseB * shade;
    } else if (part === 'filament') {
      const baseGrad = smoothstep(0.0, 0.55, u);
      r = lerp(155, 250, baseGrad) * shade;
      g = lerp(225, 215, baseGrad) * shade;
      b = lerp(115, 228, baseGrad) * shade;
    } else if (part === 'anther') {
      const pollenGlow = clamp(0.45 + light * 0.72 + rim * 0.35, 0.25, 1.35);
      r = 248 * pollenGlow;
      g = 112 * pollenGlow;
      b = 22 * pollenGlow;
    } else if (part === 'pistil') {
      const tip = smoothstep(0.75, 1.0, u);
      r = lerp(152, 198, tip) * shade;
      g = lerp(222, 118, tip) * shade;
      b = lerp(112, 168, tip) * shade;
    }

    r *= alphaMul;
    g *= alphaMul;
    b *= alphaMul;

    return {
      rgb: packRGB(clamp(r | 0, 0, 255), clamp(g | 0, 0, 255), clamp(b | 0, 0, 255)),
      lum: clamp(shade * 0.88, 0.06, 1)
    };
  }

  // Ultra HD 3D-Shaded ASCII Greeting Renderer ("HAPPY BIRTHDAY ANGEL")
  function renderHdAsciiBanner(timeSec, lightDir) {
    const targetAlpha = smoothstep(0.45, 0.92, state.bloomCurrent);
    state.bannerAlpha += (targetAlpha - state.bannerAlpha) * 0.06;
    if (state.bannerAlpha <= 0.01 || bannerVoxels.length === 0) return;

    const alpha = state.bannerAlpha;
    const aspect = 0.52;

    const bannerHalfW = Math.min(cols * 0.43, (rows * 0.72) / aspect);
    const bannerHalfH = bannerHalfW * 0.295 * aspect;
    const bannerCenterX = cols * 0.5 + state.pointerX * 2.2;
    const bannerCenterY = rows * lerp(0.20, 0.165, alpha) + Math.sin(timeSec * 1.45) * 1.1 + state.pointerY * 1.2;

    const tiltY = state.pointerX * 0.18 + Math.sin(timeSec * 0.7) * 0.04;
    const cosT = Math.cos(tiltY);
    const sinT = Math.sin(tiltY);

    for (let i = 0; i < bannerVoxels.length; i++) {
      const v = bannerVoxels[i];

      const wavePhase = v.nxPos * 3.4 - timeSec * 2.1;
      const waveY = Math.sin(wavePhase) * 0.65 * alpha;
      const waveZ = Math.cos(wavePhase) * 0.22;

      const localX = v.nxPos * bannerHalfW;
      const localZ = (v.elev * 0.35 + waveZ) * 18.0;

      const rotX = localX * cosT - localZ * sinT;
      const rotZ = localX * sinT + localZ * cosT;

      const sx = Math.round(bannerCenterX + rotX);
      const sy = Math.round(bannerCenterY + v.nyPos * bannerHalfH + waveY);

      if (sx < 0 || sx >= cols || sy < 0 || sy >= rows) continue;

      const zDepth = 3.2 + rotZ * 0.02 + v.elev * 0.15;
      const idx = sy * cols + sx;

      if (zDepth > zBuffer[idx]) {
        zBuffer[idx] = zDepth;

        const rnx = v.nx * cosT - v.nz * sinT;
        const rnz = v.nx * sinT + v.nz * cosT;
        const rny = v.ny;

        const diff = Math.max(0, rnx * lightDir[0] + rny * lightDir[1] + rnz * lightDir[2]);
        const rim = Math.pow(1 - Math.abs(rnz), 1.8);
        const glint = 0.5 + 0.5 * Math.sin(v.nxPos * 6.5 - timeSec * 2.8 + v.nyPos * 2.0);
        const shade = clamp((0.28 + diff * 0.76 + rim * 0.34 + glint * 0.16) * alpha, 0.05, 1.32);

        let baseR, baseG, baseB;
        if (v.isAngelLine) {
          const core = smoothstep(0.35, 0.85, v.elev);
          baseR = lerp(248, 255, core);
          baseG = lerp(112, 244, core);
          baseB = lerp(178, 250, core);
          if (v.isRidge && glint > 0.78) {
            baseR = 255;
            baseG = lerp(baseG, 218, 0.45);
            baseB = lerp(baseB, 145, 0.45);
          }
        } else {
          const core = smoothstep(0.38, 0.86, v.elev);
          baseR = lerp(236, 255, core);
          baseG = lerp(82, 236, core);
          baseB = lerp(154, 246, core);
        }

        const r = clamp((baseR * shade * alpha) | 0, 0, 255);
        const g = clamp((baseG * shade * alpha) | 0, 0, 255);
        const b = clamp((baseB * shade * alpha) | 0, 0, 255);

        colorBuffer[idx] = packRGB(r, g, b);
        const lum = clamp(v.elev * shade * 0.96, 0.08, 1.0);
        const charIdx = clamp(Math.floor(lum * RAMP_LEN), 2, RAMP_LEN);
        charBuffer[idx] = RAMP.charCodeAt(charIdx);
      }
    }

    // Orbiting ASCII sparkles around the greeting
    for (let s = 0; s < bannerSparkles.length; s++) {
      const sp = bannerSparkles[s];
      const twinkle = (0.35 + 0.65 * Math.sin(timeSec * sp.speed + sp.phase)) * alpha;
      if (twinkle < 0.28) continue;

      const sx = Math.round(bannerCenterX + (sp.nxPos + Math.sin(timeSec * 0.8 + sp.phase) * 0.04) * bannerHalfW * 1.08);
      const sy = Math.round(bannerCenterY + (sp.nyPos + Math.cos(timeSec * 0.9 + sp.phase) * 0.08) * bannerHalfH * 1.28);

      if (sx >= 0 && sx < cols && sy >= 0 && sy < rows) {
        const idx = sy * cols + sx;
        if (3.1 > zBuffer[idx]) {
          zBuffer[idx] = 3.1;
          charBuffer[idx] = sp.char.charCodeAt(0);
          const r = clamp((255 * twinkle) | 0, 0, 255);
          const g = clamp(((165 + twinkle * 75) * twinkle) | 0, 0, 255);
          const b = clamp(((210 + twinkle * 45) * twinkle) | 0, 0, 255);
          colorBuffer[idx] = packRGB(r, g, b);
        }
      }
    }
  }

  function renderFrame(timeSec) {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    if (!state.started) {
      return;
    }

    state.spawnAlpha = clamp(state.spawnAlpha + 0.035, 0, 1);

    zBuffer.fill(-1e9);
    charBuffer.fill(0);

    if (state.openingActive) {
      state.openingElapsed += 1 / 60;
      const progress = clamp(state.openingElapsed / state.openingDuration, 0, 1);
      const eased = easeBotanicalBloom(progress);
      state.bloomTarget = eased;
      state.bloomCurrent = eased;

      if (progress >= 1) {
        state.openingActive = false;
        state.bloomTarget = 1.0;
        state.bloomCurrent = 1.0;
      }
    } else {
      state.bloomCurrent += (state.bloomTarget - state.bloomCurrent) * 0.08;
    }

    state.pointerX += (state.targetPointerX - state.pointerX) * 0.08;
    state.pointerY += (state.targetPointerY - state.pointerY) * 0.08;

    state.gustOffset += state.gustVelocity * 0.04;
    state.gustVelocity *= 0.935;
    state.gustOffset *= 0.955;

    if (!state.isDragging) {
      state.yaw += state.spinSpeed * 0.0065;
    }

    const effectiveYaw = state.yaw + state.pointerX * 0.42;
    const effectivePitch = clamp(state.pitch + state.pointerY * 0.26, -0.78, 0.98);

    const cosY = Math.cos(effectiveYaw);
    const sinY = Math.sin(effectiveYaw);
    const cosP = Math.cos(effectivePitch);
    const sinP = Math.sin(effectivePitch);

    const t = timeSec * (0.4 + state.windSpeed * 0.85);
    const breatheAmp = 0.025 * smoothstep(0.15, 0.85, state.bloomCurrent);
    const bloom = clamp(
      state.bloomCurrent + Math.sin(timeSec * 1.15) * breatheAmp,
      0.0,
      1.08
    );

    const swayX = (Math.sin(t * 1.25) * 0.14 + Math.sin(t * 2.55) * 0.045) * state.windSpeed + state.gustOffset * 0.55;
    const swayZ = (Math.cos(t * 1.05) * 0.11) * state.windSpeed + state.gustOffset * 0.25;

    const lx = 0.54, ly = 0.72, lz = -0.44;
    const lLen = Math.hypot(lx, ly, lz);
    const lightDir = [lx / lLen, ly / lLen, lz / lLen];

    const aspect = 0.52;
    const spawnScale = lerp(0.88, 1.0, smoothstep(0, 1, state.spawnAlpha));
    const scale = Math.min(cols * aspect, rows) * 0.33 * state.zoom * spawnScale;
    const centerX = cols * 0.5;
    const centerY = rows * 0.64;
    const camDist = 6.2;

    function plotPoint(wx, wy, wz, nx, ny, nz, part, u, v, speckleFactor, isOuter, customChar) {
      const rx = wx * cosY - wz * sinY;
      const rz1 = wx * sinY + wz * cosY;
      const ry = wy * cosP - rz1 * sinP;
      const rz = wy * sinP + rz1 * cosP;

      const depth = camDist - rz;
      if (depth <= 0.4) return;

      const invZ = 1 / depth;
      const sx = Math.round(centerX + (rx * scale * invZ * 3.15) / aspect);
      const sy = Math.round(centerY - ry * scale * invZ * 3.15);

      if (sx < 0 || sx >= cols || sy < 0 || sy >= rows) return;

      const idx = sy * cols + sx;
      if (rz > zBuffer[idx]) {
        zBuffer[idx] = rz;

        const nLen = Math.hypot(nx, ny, nz) || 1;
        const nnx = nx / nLen, nny = ny / nLen, nnz = nz / nLen;
        const rnx = nnx * cosY - nnz * sinY;
        const rnz1 = nnx * sinY + nnz * cosY;
        const rny = nny * cosP - rnz1 * sinP;
        const rnz = nny * sinP + rnz1 * cosP;

        const diff = Math.max(0, rnx * lightDir[0] + rny * lightDir[1] + rnz * lightDir[2]);
        const rim = Math.pow(1 - Math.abs(rnz), 2.1);

        const shaded = shadeStargazer(part, diff, rim, u, v, speckleFactor, isOuter, state.spawnAlpha);
        colorBuffer[idx] = shaded.rgb;

        if (customChar) {
          charBuffer[idx] = customChar.charCodeAt(0);
        } else {
          const charIdx = clamp(Math.floor(shaded.lum * RAMP_LEN), 1, RAMP_LEN);
          charBuffer[idx] = RAMP.charCodeAt(charIdx);
        }
      }
    }

    const densityBoost = 1.15;

    // 1. Graceful S-Curved Pedicel & Stem
    const stemSteps = Math.floor(150 * densityBoost);
    const stemRadial = Math.floor(20 * densityBoost);
    for (let i = 0; i <= stemSteps; i++) {
      const u = i / stemSteps;
      const y = -2.75 + u * 2.75;
      const curve = Math.pow(u, 1.55);
      const x = swayX * curve + Math.sin(u * 3.1) * 0.08;
      const z = swayZ * curve - Math.pow(u, 2.0) * 0.14;
      const radius = lerp(0.068, 0.044, u);

      for (let j = 0; j < stemRadial; j++) {
        const a = (j / stemRadial) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        plotPoint(
          x + ca * radius, y, z + sa * radius,
          ca, 0.12, sa,
          'stem', u, 0, 0, false
        );
      }
    }

    // 2. Alternate Lanceolate Lily Leaves
    const leaves = [
      { h: 0.22, angle: 0.45, len: 1.48, width: 0.25, droop: 0.56 },
      { h: 0.42, angle: 2.55, len: 1.62, width: 0.27, droop: 0.62 },
      { h: 0.62, angle: 4.55, len: 1.42, width: 0.23, droop: 0.50 },
      { h: 0.78, angle: 1.35, len: 1.12, width: 0.19, droop: 0.42 }
    ];

    const leafU = Math.floor(68 * densityBoost);
    const leafV = Math.floor(22 * densityBoost);
    for (let l = 0; l < leaves.length; l++) {
      const lf = leaves[l];
      const baseCurve = Math.pow(lf.h, 1.55);
      const bx = swayX * baseCurve + Math.sin(lf.h * 3.1) * 0.08;
      const by = -2.75 + lf.h * 2.75;
      const bz = swayZ * baseCurve - Math.pow(lf.h, 2.0) * 0.14;

      const flutter = Math.sin(t * 2.1 + l * 1.7) * 0.06 * state.windSpeed + state.gustOffset * 0.16;
      const dirX = Math.cos(lf.angle);
      const dirZ = Math.sin(lf.angle);
      const perpX = -dirZ;
      const perpZ = dirX;

      for (let iu = 0; iu <= leafU; iu++) {
        const u = iu / leafU;
        const reach = u * lf.len;
        const archY = Math.sin(u * Math.PI * 0.76) * 0.34 - Math.pow(u, 2.15) * lf.droop + flutter * u;
        const halfW = Math.sin(Math.pow(u, 0.74) * Math.PI) * lf.width;

        for (let iv = -leafV; iv <= leafV; iv++) {
          const v = iv / leafV;
          const fold = Math.abs(v) * 0.045 - (1 - v * v) * 0.022;
          const wx = bx + dirX * reach + perpX * (v * halfW);
          const wy = by + archY + fold;
          const wz = bz + dirZ * reach + perpZ * (v * halfW);

          plotPoint(wx, wy, wz, -dirX * 0.25 + perpX * v * 0.4, 0.92, -dirZ * 0.25 + perpZ * v * 0.4, 'leaf', u, v, 0, false);
        }
      }
    }

    // Flower Head Anchor
    const headX = swayX + Math.sin(3.1) * 0.08;
    const headY = 0.02;
    const headZ = swayZ - 0.14;
    const headNod = lerp(0.18, 0.62, smoothstep(0.1, 1.0, bloom));
    const headYaw = 0.35 + Math.sin(t * 0.9) * 0.05 * state.windSpeed;

    function transformHead(lx, ly, lz) {
      const y1 = ly * Math.cos(headNod) - lz * Math.sin(headNod);
      const z1 = ly * Math.sin(headNod) + lz * Math.cos(headNod);
      const x1 = lx;
      const x2 = x1 * Math.cos(headYaw) - z1 * Math.sin(headYaw);
      const z2 = x1 * Math.sin(headYaw) + z1 * Math.cos(headYaw);
      return [headX + x2, headY + y1, headZ + z2];
    }

    function transformHeadNormal(nx, ny, nz) {
      const y1 = ny * Math.cos(headNod) - nz * Math.sin(headNod);
      const z1 = ny * Math.sin(headNod) + nz * Math.cos(headNod);
      const x1 = nx;
      const x2 = x1 * Math.cos(headYaw) - z1 * Math.sin(headYaw);
      const z2 = x1 * Math.sin(headYaw) + z1 * Math.cos(headYaw);
      return [x2, y1, z2];
    }

    // 3. Six Pointed Stargazer Tepals (3 Outer Sepals + 3 Inner Ruffled Petals)
    const uSteps = Math.floor(96 * densityBoost);
    const vSteps = Math.floor(38 * densityBoost);

    for (let p = 0; p < 6; p++) {
      const isOuter = p % 2 === 0;
      const baseAzimuth = (p / 6) * Math.PI * 2 + (isOuter ? 0 : 0.03);
      const pLength = isOuter ? 2.18 : 2.10;
      const pMaxWidth = isOuter ? 0.50 : 0.60;
      const pFlutter = Math.sin(t * 1.9 + p * 1.15) * 0.038 * state.windSpeed + state.gustOffset * 0.085;

      const whorlBloom = isOuter
        ? smoothstep(0.0, 0.88, bloom)
        : smoothstep(0.10, 1.0, bloom);

      const openFlare = lerp(0.16, isOuter ? 1.18 : 1.08, whorlBloom) + pFlutter;
      const recurveStrength = lerp(0.04, isOuter ? 0.94 : 0.76, Math.pow(whorlBloom, 1.15));

      for (let iu = 0; iu <= uSteps; iu++) {
        const u = iu / uSteps;
        const s = u * pLength;

        const trumpetBend = Math.pow(u, 1.24) * openFlare;
        const tipRecurve = Math.pow(Math.max(0, u - 0.36) / 0.64, 2.05) * recurveStrength;
        const theta = trumpetBend + tipRecurve;

        const radialDist = 0.045 + s * Math.sin(theta) * 0.85;
        const axialHeight = s * Math.cos(theta) * 0.90;

        const widthProfile = Math.sin(Math.pow(u, 0.72) * Math.PI) * Math.pow(1 - u * 0.22, 0.62);
        const halfWidth = widthProfile * pMaxWidth;

        for (let iv = -vSteps; iv <= vSteps; iv++) {
          const v = iv / vSteps;
          const absV = Math.abs(v);

          const midribGroove = -Math.exp(-absV * 9.5) * 0.042 * (1 - u * 0.45);
          const cup = (1 - v * v) * 0.075 * (1 - u * 0.42);
          const ruffle = Math.sin(u * 23.0 + p * 1.7) * Math.pow(absV, 2.1) * 0.052 * (0.25 + 0.75 * whorlBloom);

          const localR = radialDist + cup + midribGroove + ruffle;
          const localW = v * halfWidth;
          const localH = axialHeight - absV * 0.032;

          const budTwist = (1 - whorlBloom) * 0.24 * (1 - u * 0.4);
          const effCosA = Math.cos(baseAzimuth + budTwist);
          const effSinA = Math.sin(baseAzimuth + budTwist);

          const lx = effCosA * localR - effSinA * localW;
          const lz = effSinA * localR + effCosA * localW;
          const ly = localH;

          const [wx, wy, wz] = transformHead(lx, ly, lz);

          const nRad = Math.cos(theta) * 0.72;
          const nAx = Math.sin(theta) * 0.82;
          const nSide = v * 0.56;
          const lnx = effCosA * nRad - effSinA * nSide;
          const lnz = effSinA * nRad + effCosA * nSide;
          const lny = nAx;
          const [nx, ny, nz] = transformHeadNormal(lnx, lny, lnz);

          let speckleFactor = 0;
          let part = absV < 0.085 ? 'midrib' : 'tepals';

          if (u > 0.13 && u < 0.65 && absV < 0.54) {
            const spotWave =
              Math.sin(u * 54.0 + p * 3.1) *
              Math.cos(v * 34.0 - p * 2.3) +
              Math.sin((u + v) * 42.0) * 0.45;
            if (spotWave > 0.92) {
              speckleFactor = clamp((spotWave - 0.92) * 3.2, 0.35, 1.0);
              part = 'speckle';
            }
          }

          plotPoint(wx, wy, wz, nx, ny, nz, part, u, v, speckleFactor, isOuter);
        }
      }
    }

    // 4. Six Long Arching Stamens + Dual-Lobed T-Shaped Pollen Anthers
    const stamenBloom = smoothstep(0.18, 1.0, bloom);
    const filSteps = Math.floor(64 * densityBoost);
    const antherUSteps = Math.floor(24 * densityBoost);
    const antherVSteps = Math.floor(14 * densityBoost);

    for (let s = 0; s < 6; s++) {
      const az = (s / 6) * Math.PI * 2 + 0.52;
      const fLen = 1.62;
      const spread = lerp(0.05, 0.48, stamenBloom) + Math.sin(t * 2.6 + s * 1.4) * 0.028 * state.windSpeed;
      const cosA = Math.cos(az);
      const sinA = Math.sin(az);

      let tipX = 0, tipY = 0, tipZ = 0;
      for (let i = 0; i <= filSteps; i++) {
        const u = i / filSteps;
        const r = 0.03 + Math.pow(u, 1.28) * spread * fLen;
        const h = u * fLen * lerp(0.84, 0.96, stamenBloom) - Math.pow(u, 3.1) * 0.15;

        for (let k = 0; k < 6; k++) {
          const ka = (k / 6) * Math.PI * 2;
          const thick = lerp(0.022, 0.012, u);
          const lx = cosA * r + Math.cos(ka) * thick;
          const lz = sinA * r + Math.sin(ka) * thick;
          const [wx, wy, wz] = transformHead(lx, h, lz);
          const [nx, ny, nz] = transformHeadNormal(Math.cos(ka), 0.35, Math.sin(ka));
          plotPoint(wx, wy, wz, nx, ny, nz, 'filament', u, 0, 0, false);
        }

        if (i === filSteps) {
          tipX = cosA * r;
          tipY = h;
          tipZ = sinA * r;
        }
      }

      const antherLen = 0.25;
      const antherRad = 0.044;
      const tangentX = -sinA;
      const tangentZ = cosA;

      for (let au = -antherUSteps; au <= antherUSteps; au++) {
        const uNorm = au / antherUSteps;
        const offset = uNorm * (antherLen * 0.5);
        const lobePinch = 1 - Math.pow(Math.abs(uNorm), 2.6) * 0.45;
        const groove = 1 - Math.exp(-Math.pow(uNorm * 6, 2)) * 0.22;

        for (let av = 0; av < antherVSteps; av++) {
          const ang = (av / antherVSteps) * Math.PI * 2;
          const rad = antherRad * lobePinch * groove;
          const lx = tipX + tangentX * offset + cosA * Math.cos(ang) * rad;
          const ly = tipY + Math.sin(ang) * rad;
          const lz = tipZ + tangentZ * offset + sinA * Math.cos(ang) * rad;

          const [wx, wy, wz] = transformHead(lx, ly, lz);
          const [nx, ny, nz] = transformHeadNormal(cosA * Math.cos(ang), Math.sin(ang), sinA * Math.cos(ang));
          plotPoint(wx, wy, wz, nx, ny, nz, 'anther', (uNorm + 1) * 0.5, 0, 0, false, av % 3 === 0 ? '@' : '#');
        }
      }
    }

    // 5. Central Style & 3-Lobed Stigma (Pistil)
    const pistilLen = 1.78;
    const pistilSteps = Math.floor(68 * densityBoost);
    for (let i = 0; i <= pistilSteps; i++) {
      const u = i / pistilSteps;
      const curve = Math.pow(u, 2.2) * lerp(0.03, 0.20, stamenBloom);
      const h = u * pistilLen * lerp(0.86, 0.98, stamenBloom);
      const isStigma = u > 0.91;
      const rad = isStigma
        ? 0.056 * Math.sin(((u - 0.91) / 0.09) * Math.PI * 0.85) + 0.02
        : lerp(0.028, 0.019, u);

      for (let k = 0; k < 12; k++) {
        const ka = (k / 12) * Math.PI * 2;
        const lobeMod = isStigma ? (1 + 0.28 * Math.cos(ka * 3)) : 1;
        const lx = curve + Math.cos(ka) * rad * lobeMod;
        const lz = Math.sin(ka) * rad * lobeMod;
        const [wx, wy, wz] = transformHead(lx, h, lz);
        const [nx, ny, nz] = transformHeadNormal(Math.cos(ka), 0.35, Math.sin(ka));
        plotPoint(wx, wy, wz, nx, ny, nz, 'pistil', u, 0, 0, false);
      }
    }

    // 6. Floating Ambient Pollen Motes
    const moteVisibility = smoothstep(0.25, 0.95, bloom) * state.spawnAlpha;
    if (moteVisibility > 0.02) {
      const activeMotes = Math.floor(motes.length * moteVisibility);
      for (let m = 0; m < activeMotes; m++) {
        const p = motes[m];
        const my = ((p.y + timeSec * p.speed + 2.2) % 4.4) - 2.2;
        const mx = p.x + Math.sin(timeSec * 0.75 + p.phase) * 0.36 + state.gustOffset * 0.45;
        const mz = p.z + Math.cos(timeSec * 0.65 + p.phase) * 0.36;

        const rx = mx * cosY - mz * sinY;
        const rz1 = mx * sinY + mz * cosY;
        const ry = my * cosP - rz1 * sinP;
        const rz = my * sinP + rz1 * cosP;
        const depth = camDist - rz;
        if (depth <= 0.5) continue;

        const invZ = 1 / depth;
        const sx = Math.round(centerX + (rx * scale * invZ * 3.15) / aspect);
        const sy = Math.round(centerY - ry * scale * invZ * 3.15);

        if (sx >= 0 && sx < cols && sy >= 0 && sy < rows) {
          const idx = sy * cols + sx;
          if (rz > zBuffer[idx]) {
            zBuffer[idx] = rz;
            const twinkle = (0.42 + 0.58 * Math.sin(timeSec * 3.2 + p.phase)) * state.spawnAlpha;
            charBuffer[idx] = (twinkle > 0.78 ? '+' : '.').charCodeAt(0);
            if (p.isGold) {
              colorBuffer[idx] = packRGB(Math.floor(215 + twinkle * 40), Math.floor(140 + twinkle * 90), Math.floor(55 + twinkle * 65));
            } else {
              colorBuffer[idx] = packRGB(Math.floor(210 + twinkle * 45), Math.floor(105 + twinkle * 95), Math.floor(175 + twinkle * 75));
            }
          }
        }
      }
    }

    // 7. Ultra HD 3D-Shaded "HAPPY BIRTHDAY ANGEL" ASCII Art
    renderHdAsciiBanner(timeSec, lightDir);

    // Flush ASCII Matrix to Canvas
    const cw = state.cellSize * 0.62;
    const ch = state.cellSize;
    ctx.font = `700 ${state.cellSize}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'top';

    let lastColor = -1;
    for (let r = 0; r < rows; r++) {
      const yPos = r * ch;
      const rowOffset = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = rowOffset + c;
        const code = charBuffer[idx];
        if (code === 0) continue;

        const colInt = colorBuffer[idx];
        if (colInt !== lastColor) {
          const cr = (colInt >> 16) & 255;
          const cg = (colInt >> 8) & 255;
          const cb = colInt & 255;
          ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
          lastColor = colInt;
        }

        ctx.fillText(String.fromCharCode(code), c * cw, yPos);
      }
    }
  }

  function triggerGust() {
    if (!state.started) return;
    state.gustVelocity += 2.6 + Math.random() * 1.1;
  }

  // Cursor-tracking optical specular highlight on the HD Play button
  playBtn.addEventListener('pointermove', (e) => {
    const rect = playBtn.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    playBtn.style.setProperty('--mx', `${x.toFixed(1)}%`);
    playBtn.style.setProperty('--my', `${y.toFixed(1)}%`);
  });

  playBtn.addEventListener('pointerleave', () => {
    playBtn.style.setProperty('--mx', '50%');
    playBtn.style.setProperty('--my', '50%');
  });

  playBtn.addEventListener('click', startExperience);

  // Silent Interactive Gestures (Orbit, Zoom, Breeze, Replay)
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.started) return;
    state.isDragging = true;
    state.lastMouseX = e.clientX;
    state.lastMouseY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  window.addEventListener('pointermove', (e) => {
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = (e.clientY / window.innerHeight) * 2 - 1;
    state.targetPointerX = nx;
    state.targetPointerY = ny;

    if (state.isDragging) {
      const dx = e.clientX - state.lastMouseX;
      const dy = e.clientY - state.lastMouseY;
      state.yaw += dx * 0.008;
      state.pitch = clamp(state.pitch + dy * 0.006, -0.78, 0.98);
      state.lastMouseX = e.clientX;
      state.lastMouseY = e.clientY;
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (state.isDragging) {
      state.isDragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    }
  });

  canvas.addEventListener('wheel', (e) => {
    if (!state.started) return;
    e.preventDefault();
    state.zoom = clamp(state.zoom - e.deltaY * 0.0008, 0.58, 1.85);
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (!state.started) startExperience();
      else triggerGust();
    } else if (e.key === 'r' || e.key === 'R') {
      triggerReplayBloom();
    }
  });

  window.addEventListener('resize', resizeGrid);

  // Build banner heightfield once fonts are ready, then initialize grid
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(buildBannerField);
  } else {
    buildBannerField();
  }
  resizeGrid();

  const startTime = performance.now();
  function loop(now) {
    renderFrame((now - startTime) * 0.001);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();