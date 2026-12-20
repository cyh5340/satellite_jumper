// Earth, atmosphere and sky for the game and the tracker. Scene units are Earth radii, y points north
// and the frame is inertial (x = ECI x, z = -ECI y). Light is physical: a white surface facing the Sun
// has radiance 1, and auto exposure with a hue-preserving tone curve (Khronos PBR Neutral) plays the camera.
function createSky(renderer, scene, base = '') {
  const T = THREE, PI = Math.PI, KM = 1 / 6371;
  const TOP = 1 + 110 * KM, HR = 8 * KM, HM = 1.2 * KM;
  // Scattering per Earth radius: Rayleigh, ozone folded into the Rayleigh profile (same column), Mie.
  const BR = [5.802, 13.558, 33.1].map(b => b * 6.371), BO = [0.65, 1.881, 0.085].map(b => b * 11.95), BM = 4.4 * 6.371;
  const UI = 1; // layer for markers, stars and glare: drawn by the main camera, left out of light probes
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loader = new T.TextureLoader();
  const blank = v => { const t = new T.DataTexture(new Uint8Array(v), 1, 1); t.needsUpdate = true; return t; };
  const load = (url, v, setup) => {
    const u = {value: blank(v)};
    loader.load(base + url, t => { setup?.(t); t.anisotropy = aniso; u.value = t; });
    return u;
  };
  const red = t => { t.format = T.RedFormat; };
  const winter = [10, 11, 0, 1, 2, 3].includes(new Date().getMonth()); // northern snow cover
  // Aurora: NOAA SWPC's OVATION forecast for the next hour or so, the chance (0-100) of seeing it on a 1° grid.
  const auroraTex = new T.DataTexture(new Uint8Array(360 * 181), 360, 181, T.RedFormat);
  auroraTex.minFilter = auroraTex.magFilter = T.LinearFilter; auroraTex.wrapS = T.RepeatWrapping;
  const U = {
    tDay: load(`img/earth-day-${winter ? 'dec' : 'jul'}.jpg`, [1, 2, 6, 255], t => { t.colorSpace = T.SRGBColorSpace; }),
    tNight: load('img/earth-night.jpg', [0, 0, 0, 255], red),
    tClouds: {value: blank([0, 0, 0, 255])}, // live map, loaded below
    tTopo: load('img/earth-topo.jpg', [128, 128, 255, 255]),
    tAurora: {value: auroraTex}, uAurora: {value: 0},
    uCover: {value: new T.Vector2(0.07, 0.62)}, // cloud map values from clear to overcast
    uSun: {value: new T.Vector3(1, 0, 0)},
    uE2W: {value: new T.Matrix3()},
    // Real day and night exposures differ ~10^4 times, the auto exposure here only 100: light that is
    // only seen at night (cities, airglow, aurora, stars) is scaled by exposure / 50 on top, so it vanishes
    // from sunlit views like in real photographs.
    uNight: {value: 0},
  };

  // One pass draws ground, clouds and air: each pixel's ray is intersected with the real sphere, so the
  // horizon is exact at any zoom, and the depth written is that of the ground hit.
  const globe = new T.Mesh(new T.SphereGeometry(TOP + 0.012, 96, 48), new T.ShaderMaterial({
    uniforms: U, side: T.BackSide,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
    vertexShader: `varying vec3 vWorld;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform mat4 projectionMatrix;
      uniform sampler2D tDay, tNight, tClouds, tTopo, tAurora;
      uniform vec3 uSun; uniform mat3 uE2W; uniform float uNight, uAurora; uniform vec2 uCover;
      varying vec3 vWorld;
      #define PI 3.141592653589793
      #define KM (1.0 / 6371.0)
      const float TOP = 1.0 + 110.0 * KM, HR = 8.0 * KM, HM = 1.2 * KM, CLOUD = 6.0 * KM, GLOW = 1.0 + 92.0 * KM, GLOWW = 5.0 * KM;
      const vec3 BR = vec3(5.802, 13.558, 33.1) * 6.371, BO = vec3(0.650, 1.881, 0.085) * 11.95;
      const float BMS = 3.996 * 6.371, BME = 4.40 * 6.371;
      const float RELIEF = 5.0;            // terrain slope exaggeration (texels average 7 km)
      const float LIGHTS = 0.02;           // city lights, long-exposure brightness
      const float AIRGLOW = 0.0012;        // 557.7 nm oxygen line, seen edge-on
      const float AURORA = 0.004;          // the strongest forecast (100) seen straight down, green line
      vec2 sphere(vec3 o, vec3 d, float r) {
        float b = dot(o, d), h = b * b - dot(o, o) + r * r;
        if (h < 0.0) return vec2(-1.0);
        h = sqrt(h); return vec2(-b - h, -b + h);
      }
      // Air column (sea-level density x Earth radii) from radius r toward cos-zenith mu, for an exponential
      // profile with scale height H: the Chapman function, with erfcx fitted to 0.2%.
      float chUp(float x, float mu) { float t = mu * sqrt(0.5 * x), k = 1.0 + 0.522 * t; return sqrt(2.0 * x) / (t + sqrt(t * t + 2.0 - 0.7268 / (k * k))); }
      float column(float r, float mu, float H) {
        float up = H * exp(-(r - 1.0) / H) * chUp(r / H, abs(mu));
        if (mu >= 0.0) return up;
        float rp = r * sqrt(1.0 - mu * mu);   // below the horizon: whole chord through perigee minus the part behind
        return 2.0 * H * exp(min((1.0 - rp) / H, 60.0)) * sqrt(0.5 * PI * rp / H) - up;
      }
      vec3 sunT(float r, float mu) { return exp(-(BR + BO) * column(r, mu, HR) - BME * column(r, mu, HM)); }
      vec2 uvOf(vec3 q) { return vec2(fract(atan(q.z, -q.x) * (0.5 / PI)), 0.5 + asin(clamp(q.y, -1.0, 1.0)) / PI); }
      float cover(float c) { return smoothstep(uCover.x, uCover.y, c); }
      // Aurora over the forecast oval: oxygen's green line glows from about 100 to 150 km, its red line higher and
      // fainter. The layer is cut into altitude slices and the ray's exact length in each is summed, so it brightens
      // toward the limb and shows its red top there. ponytail: no curtains or rays, the forecast grid is 1° (110 km).
      vec3 aurora(vec3 ro, vec3 rd, bool hit) {
        float b = dot(ro, rd), p2 = dot(ro, ro) - b * b, top = 1.0 + 320.0 * KM;
        if (p2 > top * top || sqrt(top * top - p2) < b) return vec3(0.0);   // misses the layer, or it is behind
        vec3 sum = vec3(0.0);
        for (int s = 0; s < 2; s++) {                                        // the way down, then the way back up
          if (s == 1 && hit) break;
          float sg = s == 0 ? -1.0 : 1.0;
          for (int k = 0; k < 10; k++) {
            float h0 = 90.0 + 2.3 * float(k * k), h1 = 90.0 + 2.3 * float((k + 1) * (k + 1)), h = 0.5 * (h0 + h1);
            float t0 = max(-b + sg * sqrt(max(pow(1.0 + h0 * KM, 2.0) - p2, 0.0)), 0.0);
            float t1 = max(-b + sg * sqrt(max(pow(1.0 + h1 * KM, 2.0) - p2, 0.0)), 0.0);
            if (t0 == t1) continue;
            vec3 q = normalize(ro + rd * 0.5 * (t0 + t1)) * uE2W;
            float a = -0.1 + textureLod(tAurora, vec2(atan(-q.z, q.x) / (2.0 * PI) + 0.5 / 360.0, (asin(clamp(q.y, -1.0, 1.0)) * 180.0 / PI + 90.5) / 181.0), 0.0).r; // below 10% it is too faint to see
            sum += max(a, 0.0) * abs(t1 - t0) * (vec3(0.25, 1.0, 0.4) * exp(-pow((h - 115.0) / 18.0, 2.0)) + vec3(0.05, 0.005, 0.006) * exp(-pow((h - 240.0) / 60.0, 2.0)));
          }
        }
        return sum * AURORA / (32.0 * KM);                                   // 32 km: the green column's thickness
      }
      void main() {
        vec3 ro = cameraPosition, rd = normalize(vWorld - cameraPosition);
        vec2 tg = sphere(ro, rd, 1.0);
        bool hit = tg.x > 0.0;
        // Ground point, or the limb point for rays that miss, so texture derivatives stay continuous.
        vec3 n = normalize(hit ? ro + rd * tg.x : ro - rd * dot(ro, rd));
        vec3 q = n * uE2W;
        vec2 uv = uvOf(q), uvB = vec2(fract(uv.x + 0.5), uv.y);
        vec2 dx = dFdx(uv), dy = dFdy(uv), dxB = dFdx(uvB), dyB = dFdy(uvB);
        if (abs(dxB.x) + abs(dyB.x) < abs(dx.x) + abs(dy.x)) { dx = dxB; dy = dyB; } // no seam at 180°
        vec2 ta = sphere(ro, rd, TOP);
        if (ta.y <= 0.0) discard;
        float t0 = max(ta.x, 0.0), t1 = hit ? tg.x : ta.y;

        // Single scattering along the view ray, sunlight attenuated analytically at each sample.
        // ponytail: no multiple scattering, so deep twilight is a little dark; precomputed LUTs
        // (Bruneton) if that matters.
        float mu = dot(rd, uSun), dt = (t1 - t0) / 16.0;
        vec2 od = vec2(0.0); vec3 sR = vec3(0.0), sM = vec3(0.0);
        for (int i = 0; i < 16; i++) {
          vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt);
          float r = length(p), ms = dot(p, uSun) / r;
          vec2 d = exp(-(r - 1.0) / vec2(HR, HM)) * dt;
          od += 0.5 * d;
          vec3 tr = exp(-(BR + BO) * (od.x + column(r, ms, HR)) - BME * (od.y + column(r, ms, HM)));
          sR += tr * d.x; sM += tr * d.y;
          od += 0.5 * d;
        }
        vec3 Tv = exp(-(BR + BO) * od.x - BME * od.y);
        float g = 0.8, pR = 0.0596831 * (1.0 + mu * mu);
        float pM = 0.1193662 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
        vec3 col = vec3(0.0), air = PI * (BR * sR * pR + BMS * sM * pM);
        float alpha = 1.0 - dot(Tv, vec3(0.2126, 0.7152, 0.0722)); // stars and the Moon fade as they set into the air

        if (hit) {
          #define TEX(t, p) textureGrad(t, p, dx, dy)
          vec3 V = -rd, sq = uSun * uE2W;
          float muS = dot(n, uSun);
          vec3 Ts = sunT(1.0, muS), Tc = sunT(1.0 + CLOUD, muS);
          vec3 east = normalize(vec3(q.z, 0.0, -q.x) + vec3(0.0, 0.0, 1e-6)), north = cross(q, east);
          vec4 topo = TEX(tTopo, uv);
          vec2 sl = topo.rg * 2.0 - 1.0; sl = sign(sl) * sl * sl * 0.25;   // terrain slope east, north
          vec3 nr = uE2W * normalize(q - RELIEF * (sl.x * east + sl.y * north));
          vec3 albedo = TEX(tDay, uv).rgb;
          vec3 sky = vec3(0.05, 0.09, 0.17) * smoothstep(-0.12, 0.25, muS);  // skylight
          vec3 land = albedo * (Ts * max(dot(nr, uSun), 0.0) + sky);
          // Wind-roughened sea (GGX, Cox-Munk slopes), Fresnel sky reflection and dark water body.
          vec3 H = normalize(uSun + V);
          float nl = max(muS, 0.0), nv = max(dot(n, V), 1e-3), nh = max(dot(n, H), 0.0), vh = max(dot(V, H), 0.0);
          float a2 = 0.03, dd = nh * nh * (a2 - 1.0) + 1.0, k = 0.087;     // ~5 m/s wind
          float F = 0.02 + 0.98 * pow(1.0 - vh, 5.0), Fv = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
          vec3 sea = vec3(0.004, 0.012, 0.03) * (Ts * nl + sky)
            + PI * Ts * a2 / (PI * dd * dd) * F * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k))
            + Fv * vec3(0.1, 0.17, 0.32) * smoothstep(-0.12, 0.3, muS);
          vec3 ground = mix(land, sea, topo.b);
          // Clouds: coverage, cloud-top relief from the map's gradient, shadows cast along the sunlight.
          vec2 tx = vec2(2.0 / 8192.0, 2.0 / 4096.0);
          float c0 = TEX(tClouds, uv).r, cov = cover(c0);
          float ce = TEX(tClouds, uv + vec2(tx.x, 0.0)).r - TEX(tClouds, uv - vec2(tx.x, 0.0)).r;
          float cn = TEX(tClouds, uv + vec2(0.0, tx.y)).r - TEX(tClouds, uv - vec2(0.0, tx.y)).r;
          vec3 nc = uE2W * normalize(q - 0.4 * (ce / max(length(q.xz), 0.2) * east + cn * north));
          float shadow = cover(TEX(tClouds, uvOf(normalize(q + sq * (CLOUD / max(muS, 0.08))))).r);
          ground *= 1.0 - 0.8 * shadow * smoothstep(-0.05, 0.05, muS);
          vec3 cloud = vec3(0.9) * (Tc * max(mix(muS, dot(nc, uSun), 0.6), 0.0) + 1.3 * sky);
          vec3 lights = uNight * LIGHTS * pow(TEX(tNight, uv).r, 2.2) * vec3(1.0, 0.72, 0.42) * smoothstep(0.06, -0.1, muS);
          col = mix(ground, cloud, cov) + lights * (1.0 - 0.7 * cov);
          alpha = 1.0;
        }

        // Airglow: a thin emitting shell, bright where the ray grazes it above the night side.
        float tp = -dot(ro, rd); vec3 pp = ro + rd * tp; float rp = length(pp), z = (rp - GLOW) / GLOWW;
        float glow = (z > 0.0 ? exp(-z * z) : inversesqrt(1.0 - 2.0 * z)) * (hit ? 0.5 : 1.0) * step(0.0, tp);
        col = col * Tv + air + uNight * AIRGLOW * vec3(0.35, 1.0, 0.45) * glow * smoothstep(0.05, -0.2, dot(pp, uSun) / rp);
        if (uAurora * uNight > 0.0) col += uNight * aurora(ro, rd, hit);

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec4 clip = projectionMatrix * viewMatrix * vec4(ro + rd * max(tg.x, 0.0), 1.0);
        gl_FragDepth = hit ? 0.5 + 0.5 * clip.z / clip.w : 1.0;
      }`
  }));
  globe.renderOrder = -1;
  scene.add(globe);

  // ---------- sky: NASA SVS Milky Way (faint stars) behind the Yale Bright Star Catalogue ----------
  const sky = new T.Group();
  scene.add(sky);
  const mwMap = loader.load(base + 'img/sky-milkyway.jpg');
  mwMap.colorSpace = T.SRGBColorSpace; mwMap.repeat.x = -1; mwMap.offset.x = 1; // RA grows to the left
  const milky = new T.Mesh(new T.SphereGeometry(40, 64, 32), new T.MeshBasicMaterial({map: mwMap, color: new T.Color(0.0025, 0.0025, 0.0025), side: T.BackSide, depthWrite: false}));
  milky.renderOrder = -3; milky.layers.set(UI); sky.add(milky);
  const starU = {uPixSr: {value: 1e-7}, uExp: {value: 1}, uNight: U.uNight};
  const stars = new T.Points(new T.BufferGeometry(), new T.ShaderMaterial({
    uniforms: starU, vertexColors: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `uniform float uPixSr, uExp, uNight; attribute float aMag; varying vec3 vC; varying float vS;
      void main(){
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 38.0, 1.0);
        // Irradiance relative to the Sun's (PI), as a night exposure would record it, spread over a
        // Gaussian point spread (sigma 0.8 px); bright stars grow until they fade below visibility.
        float peak = uNight * 3.14159 * 2000.0 * pow(10.0, -0.4 * (aMag + 26.74)) / (4.0212 * uPixSr);
        vS = min(1.6 * sqrt(2.0 * log(max(peak * uExp / 0.004, 1.0))) + 2.0, 32.0);
        gl_PointSize = vS; vC = color * peak;
      }`,
    fragmentShader: `varying vec3 vC; varying float vS;
      void main(){ vec2 d = (gl_PointCoord - 0.5) * vS; gl_FragColor = vec4(vC * exp(-dot(d, d) / 1.28), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  stars.frustumCulled = false; stars.renderOrder = -2; stars.layers.set(UI); sky.add(stars);
  // Blackbody colours (sRGB) by temperature, normalised to equal luminance.
  const BB = [[2600, 255, 166, 82], [3300, 255, 191, 128], [3900, 255, 205, 157], [4500, 255, 219, 186], [5300, 255, 233, 216], [6000, 255, 243, 239], [6800, 247, 245, 255], [7600, 230, 236, 255], [9000, 214, 225, 255], [11000, 198, 215, 255], [15000, 181, 205, 255], [30000, 162, 192, 255], [45000, 155, 188, 255]];
  const CLASS = {O: [45000, 30000], B: [30000, 10500], A: [10000, 7500], F: [7400, 6050], G: [6000, 5300], K: [5250, 3900], M: [3850, 2600]};
  const c = new T.Color();
  function starColor(sp) {
    const k = CLASS[sp[0]], d = parseInt(sp[1]), K = k ? k[0] + (k[1] - k[0]) * (isNaN(d) ? 0.5 : d / 10) : 3300;
    let i = 1; while (i < BB.length - 1 && BB[i][0] < K) i++;
    const a = BB[i - 1], b = BB[i], f = Math.min(1, Math.max(0, (K - a[0]) / (b[0] - a[0])));
    c.setRGB(...[1, 2, 3].map(j => (a[j] + (b[j] - a[j]) * f) / 255), T.SRGBColorSpace);
    return c.multiplyScalar(1 / (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b));
  }
  fetch(base + 'data/bsc5.bin').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(buf => {
    // BSC5 binary (SAO/TDC): 28-byte header, 32-byte J2000 entries: RA, Dec (rad), spectral type, V mag x100.
    const dv = new DataView(buf), n = -dv.getInt32(8, true), pos = [], col = [], mag = [];
    for (let i = 0; i < n; i++) {
      const o = 28 + 32 * i, ra = dv.getFloat64(o + 4, true), de = dv.getFloat64(o + 12, true);
      if (!ra && !de) continue; // withdrawn entries
      const cd = Math.cos(de), sc = starColor(String.fromCharCode(dv.getUint8(o + 20), dv.getUint8(o + 21)));
      pos.push(cd * Math.cos(ra), Math.sin(de), -cd * Math.sin(ra)); col.push(sc.r, sc.g, sc.b); mag.push(dv.getInt16(o + 22, true) / 100);
    }
    const g = stars.geometry;
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setAttribute('aMag', new T.Float32BufferAttribute(mag, 1));
  }).catch(e => console.warn('Star catalogue unavailable', e));

  // ---------- the Moon and planets, J2000 like the stars ----------
  // Planets: JPL's approximate Keplerian elements (E. M. Standish, 1800-2050, arcminutes) and the Astronomical Almanac's
  // magnitudes, V = H + 5 log10(r Δ) + a phase term; the Moon: the Almanac's low-precision series (0.3°).
  // Each row: a (AU), e, inclination, mean longitude, longitude of perihelion, of the node (°), the same per Julian
  // century, then H, the phase term (phase angle in degrees) and a spectral class for the colour.
  const EMB = [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0];
  const PLANETS = [
    [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081, -0.42, i => 0.038 * i - 0.000273 * i * i + 2e-6 * i ** 3, 'K2'],
    [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255, 0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418, -4.40, i => 0.0009 * i + 0.000239 * i * i - 6.5e-7 * i ** 3, 'K0'],
    [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343, -1.52, i => 0.016 * i, 'M0'],
    [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106, -9.40, i => 0.005 * i, 'K0'],
    [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794, -8.88, i => 0.044 * i, 'K4'],
    [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503, -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589, -7.19, () => 0, 'A0'],
    [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664, -6.87, () => 0, 'B5'],
  ];
  const D = PI / 180, CE = Math.cos(23.43928 * D), SE = Math.sin(23.43928 * D);
  const RINGS = [Math.cos(83.537 * D) * Math.cos(40.589 * D), Math.cos(83.537 * D) * Math.sin(40.589 * D), Math.sin(83.537 * D)]; // Saturn's pole
  const eq = (x, y, z) => [x, CE * y - SE * z, SE * y + CE * z]; // ecliptic to equatorial
  function helio(p, T) { // heliocentric ecliptic position (AU)
    const [a, e, I, L, w, N] = [0, 1, 2, 3, 4, 5].map(k => p[k] + p[k + 6] * T);
    const M = (L - w) % 360 * D, o = (w - N) * D, n = N * D, i = I * D;
    let E = M + e * Math.sin(M);
    for (let k = 0; k < 5; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const co = Math.cos(o), so = Math.sin(o), cn = Math.cos(n), sn = Math.sin(n), ci = Math.cos(i);
    return [(co * cn - so * sn * ci) * x - (so * cn + co * sn * ci) * y, (co * sn + so * cn * ci) * x - (so * sn - co * cn * ci) * y, Math.sin(i) * (so * x + co * y)];
  }
  // Geocentric, equatorial: the Moon in Earth radii, each planet a unit vector and its visual magnitude.
  function ephemeris(jd) {
    const T = (jd - 2451545) / 36525, s = (a, b) => Math.sin((a + b * T) * D), c = (a, b) => Math.cos((a + b * T) * D);
    const l = (218.32 + 481266.486 * T + 6.29 * s(134.9, 477198.85) - 1.27 * s(259.2, -413335.38) + 0.66 * s(235.7, 890534.23) // rate less precession
      + 0.21 * s(269.9, 954397.70) - 0.19 * s(357.5, 35999.05) - 0.11 * s(186.6, 966404.05)) * D;
    const b = (5.13 * s(93.3, 483202.03) + 0.28 * s(228.2, 960400.87) - 0.28 * s(318.3, 6003.18) - 0.17 * s(217.6, -407332.20)) * D;
    const r = 1 / Math.sin((0.9508 + 0.0518 * c(134.9, 477198.85) + 0.0095 * c(259.2, -413335.38) + 0.0078 * c(235.7, 890534.23) + 0.0028 * c(269.9, 954397.70)) * D);
    const [ex, ey, ez] = helio(EMB, T), R = Math.hypot(ex, ey, ez);
    return {moon: eq(r * Math.cos(b) * Math.cos(l), r * Math.cos(b) * Math.sin(l), r * Math.sin(b)), planets: PLANETS.map((p, k) => {
      const h = helio(p, T), x = h[0] - ex, y = h[1] - ey, z = h[2] - ez, d = Math.hypot(x, y, z), hr = Math.hypot(...h), u = eq(x / d, y / d, z / d);
      let m = p[12] + 5 * Math.log10(hr * d) + p[13](Math.acos((hr * hr + d * d - R * R) / (2 * hr * d)) / D);
      if (k === 4) { const sb = Math.abs(u[0] * RINGS[0] + u[1] * RINGS[1] + u[2] * RINGS[2]); m += 1.25 * sb * sb - 2.6 * sb; } // rings
      return [...u, m];
    })};
  }
  // Planets are points like the stars, drawn by the same shader, but as the eye sees them (see EYE in update).
  const planetU = {uPixSr: starU.uPixSr, uExp: starU.uExp, uNight: {value: 1}};
  const planets = new T.Points(new T.BufferGeometry(), Object.assign(stars.material.clone(), {uniforms: planetU}));
  planets.geometry.setAttribute('position', new T.Float32BufferAttribute(PLANETS.length * 3, 3));
  planets.geometry.setAttribute('color', new T.Float32BufferAttribute(PLANETS.flatMap(p => starColor(p[14]).toArray()), 3));
  planets.geometry.setAttribute('aMag', new T.Float32BufferAttribute(PLANETS.length, 1));
  planets.frustumCulled = false; planets.renderOrder = -2; planets.layers.set(UI); sky.add(planets);
  // The Moon: a sphere at its true size, after the stars so it hides them and before the globe so Earth and air
  // cover it. Regolith scatters by the Lommel-Seeliger law, so a full Moon is evenly bright to its edge; uGain adds
  // the opposition surge (Allen's phase curve), the normal albedo, 0.12, and by day the eye's adaptation (EYE).
  // ponytail: no texture (it is 8 px across at 50°) and no eclipses.
  const moonU = {uSun: U.uSun, uGain: {value: 0.12}};
  const moon = new T.Mesh(new T.SphereGeometry(1, 32, 16), new T.ShaderMaterial({
    uniforms: moonU, depthWrite: false,
    vertexShader: `varying vec3 vN, vV;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = mat3(modelMatrix) * position; vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uSun; uniform float uGain; varying vec3 vN, vV;
      void main(){
        vec3 n = normalize(vN); float i = max(dot(n, uSun), 0.0), e = max(dot(n, normalize(vV)), 0.0);
        gl_FragColor = vec4(vec3(1.08, 1.0, 0.82) * uGain * 2.0 * i / max(i + e, 1e-4), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  moon.renderOrder = -1.5; moon.layers.set(UI); sky.add(moon);
  const mv = new T.Vector3();

  // ---------- live data ----------
  // Clouds: the global map made every 3 hours from EUMETSAT's infrared images by Matt Eason's Live Cloud Maps, or the
  // static map when it cannot be had. Infrared sees how cold things are, so cool ground looks like thin cloud on it:
  // only its coldest values count as cloud. That clears deserts at night and keeps storms and tropical cloud.
  // ponytail: snowy winter land (Siberia, Canada, Tibet, Antarctica) is as cold as cloud tops and still reads as cloud,
  // and warm low cloud (the stratocumulus decks off Peru or California) is missing; reloaded every 3 hours, not when
  // it changes.
  let cloudsFrom = '';
  const useClouds = (from, lo, hi) => t => { red(t); t.anisotropy = aniso; U.tClouds.value.dispose(); U.tClouds.value = t; U.uCover.value.set(lo, hi); cloudsFrom = from; };
  const loadClouds = () => loader.load('https://clouds.matteason.co.uk/images/8192x4096/clouds.jpg', useClouds('live', 0.85, 0.97), undefined,
    () => cloudsFrom || loader.load(base + 'img/earth-clouds.jpg', useClouds('static', 0.07, 0.62)));
  loadClouds(); setInterval(loadClouds, 3 * 3600e3);
  // Aurora, at most every 10 minutes and only while the page is visible (NOAA updates it every 5). Rows of 181
  // latitudes (-90 to 90) for each longitude (0 to 359 east).
  let auroraAt = -Infinity;
  async function loadAurora() {
    if (document.hidden || performance.now() - auroraAt < 600e3) return;
    auroraAt = performance.now();
    try {
      const {coordinates} = await (await fetch('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json')).json();
      const px = auroraTex.image.data; px.fill(0);
      for (const [lon, lat, v] of coordinates) px[(lat + 90) * 360 + lon] = Math.min(255, 2.55 * v);
      auroraTex.needsUpdate = true; U.uAurora.value = 1;
    } catch (e) { console.warn('Aurora forecast unavailable', e); }
  }
  loadAurora(); setInterval(loadAurora, 60e3);

  // ---------- the Sun: a lens glare, dimmed and reddened by the air it shines through ----------
  const glareMap = (() => {
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const x = cv.getContext('2d'), img = x.createImageData(N, N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N * 2 - 1, v = (j + 0.5) / N * 2 - 1, r = Math.hypot(u, v), a = Math.atan2(v, u);
      const disc = r < 0.022 ? 1 : 0, halo = 0.016 / (0.016 + r * r) * 0.35 + 0.05 * Math.exp(-r * 7);
      const spikes = 0.05 * Math.exp(-r * 4) * Math.pow(Math.abs(Math.cos(3 * a)), 400) * (r > 0.02);
      const L = Math.min(1, disc + (halo + spikes) * Math.max(0, 1 - r) ** 2);
      const s = 255 * (L <= 0.0031308 ? 12.92 * L : 1.055 * L ** (1 / 2.4) - 0.055); // stored as sRGB for dark precision
      img.data.set([s, s, s, 255], (j * N + i) * 4);
    }
    x.putImageData(img, 0, 0);
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; return t;
  })();
  const glare = new T.Sprite(new T.SpriteMaterial({map: glareMap, blending: T.AdditiveBlending, depthTest: false, depthWrite: false}));
  glare.layers.set(UI); glare.renderOrder = 9; glare.scale.setScalar(30 * 2 * Math.tan(12 * PI / 180)); // 24° across
  scene.add(glare);

  // Sunlight transmitted to point p (Earth radii) from direction s: 0 in Earth's shadow, red near it.
  const chUp = (x, mu) => { const t = mu * Math.sqrt(x / 2), k = 1 + 0.522 * t; return Math.sqrt(2 * x) / (t + Math.sqrt(t * t + 2 - 0.7268 / (k * k))); };
  function column(r, mu, H) {
    const up = H * Math.exp(-(r - 1) / H) * chUp(r / H, Math.abs(mu));
    if (mu >= 0) return up;
    const rp = r * Math.sqrt(1 - mu * mu);
    return 2 * H * Math.exp(Math.min((1 - rp) / H, 60)) * Math.sqrt(PI * rp / (2 * H)) - up;
  }
  function sunlight(p, s, out) {
    const r = p.length(), mu = p.dot(s) / r, cr = column(r, mu, HR), cm = column(r, mu, HM);
    return out.setRGB(...[0, 1, 2].map(i => Math.exp(-(BR[i] + BO[i]) * cr - BM * cm)), T.LinearSRGBColorSpace);
  }

  // ---------- auto exposure: meter the Earth and air in view, like a camera ignoring black sky ----------
  // RMS of the estimated radiance, so bright areas weigh more and a half-lit globe keeps its highlights.
  // ponytail: estimated from sun angles with a fixed albedo, not read back from the frame; a GPU
  // luminance reduction if scenes ever need it.
  const GRID = [], v = new T.Vector3(), p = new T.Vector3();
  for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) GRID.push([(i + 0.5) / 4.5 - 1, (j + 0.5) / 3.5 - 1]);
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function meter(camera, s) {
    const o = camera.position; let sum = 0, n = 0;
    // Spread the grid over the globe's box on screen (clipped to the screen) when the globe is smaller than the
    // view, so a distant globe is metered with every ray instead of the one or two that would land on it.
    let x0 = -1, x1 = 1, y0 = -1, y1 = 1;
    const t = Math.tan(camera.fov * PI / 360), a = Math.min(0.999, TOP / o.length()), k = 1.2 * a / Math.sqrt(1 - a * a) / t;
    v.set(0, 0, 0).applyMatrix4(camera.matrixWorldInverse);
    if (k < 1 && v.z < 0) {
      const cx = v.x / (-v.z * t * camera.aspect), cy = v.y / (-v.z * t);
      x0 = Math.max(-1, cx - k / camera.aspect); x1 = Math.min(1, cx + k / camera.aspect); y0 = Math.max(-1, cy - k); y1 = Math.min(1, cy + k);
    }
    if (x0 < x1 && y0 < y1) for (const [x, y] of GRID) {
      v.set(x0 + (x + 1) * (x1 - x0) / 2, y0 + (y + 1) * (y1 - y0) / 2, 0.5).unproject(camera).sub(o).normalize();
      const b = o.dot(v), h = b * b - o.lengthSq() + 1;
      if (h > 0 && -b - Math.sqrt(h) > 0) {
        const mu = p.copy(o).addScaledVector(v, -b - Math.sqrt(h)).dot(s);
        sum += (0.3 * Math.max(mu, 0) + 0.03 * smooth(-0.15, 0.25, mu) + 3e-4) ** 2; n++;
      } else if (b < 0 && p.copy(o).addScaledVector(v, -b).length() < TOP) {
        sum += (0.12 * smooth(-0.3, 0.2, p.normalize().dot(s)) + 3e-4) ** 2; n++;
      }
    }
    // The Sun in frame counts as six samples far brighter than any sunlit ground, as it dominates a real meter;
    // without it a night-side view next to the Sun would open all the way up and burn the glare into a white disc.
    p.copy(o).addScaledVector(s, 30).project(camera);
    if (p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) {
      const g = glare.material.color, w = 6 * (0.2126 * g.r + 0.7152 * g.g + 0.0722 * g.b) / 40; // fades out as Earth hides the Sun
      sum += w; n += w;
    }
    return n ? Math.sqrt(sum / n) : null;
  }
  let ev = 1;
  // jd: Julian date (UT). foreground: optional {lum, weight} for objects drawn over the orbital view (the astronaut).
  function update(camera, sun, jd, dt, foreground) {
    U.uSun.value.copy(sun);
    globe.rotation.y = SAT.gstime(jd); globe.updateMatrixWorld(); U.uE2W.value.setFromMatrix4(globe.matrixWorld);
    sky.position.copy(camera.position);
    const eph = ephemeris(jd), pa = planets.geometry.attributes;
    eph.planets.forEach(([x, y, z, m], k) => { pa.position.setXYZ(k, x, z, -y); pa.aMag.setX(k, m); });
    pa.position.needsUpdate = pa.aMag.needsUpdate = true;
    // The Moon from the camera: up to 1° of parallax from low orbit, and its true size.
    mv.set(eph.moon[0], eph.moon[2], -eph.moon[1]).sub(camera.position);
    const md = mv.length(), a = Math.max(1e-4, Math.min(3.1, Math.acos(Math.max(-1, Math.min(1, -mv.dot(sun) / md))))), A = a / D;
    moon.position.copy(mv).multiplyScalar(36 / md); moon.scale.setScalar(36 * 0.2727 / md);
    moonU.uGain.value = 0.12 * Math.pow(10, -0.4 * (0.026 * A + 4e-9 * A ** 4)) / (1 - Math.sin(a / 2) * Math.tan(a / 2) * Math.log(1 / Math.tan(a / 4)));
    sunlight(camera.position, sun, glare.material.color).multiplyScalar(40);
    glare.position.copy(camera.position).addScaledVector(sun, 30);
    const px = 2 * Math.tan(camera.fov * PI / 360) / ((renderer.domElement.height || 1) * camera.zoom);
    starU.uPixSr.value = px * px;
    camera.updateMatrixWorld();
    let L = meter(camera, sun);
    if (foreground) L = Math.sqrt((L ?? foreground.lum) ** 2 * (1 - foreground.weight) + foreground.lum ** 2 * foreground.weight);
    if (L !== null) ev *= Math.pow(Math.min(50, Math.max(0.5, 0.26 / L)) / ev, 1 - Math.exp(-Math.min(dt, 0.5) / 0.7));
    renderer.toneMappingExposure = starU.uExp.value = ev;
    U.uNight.value = Math.min(1, ev / 50);
    // EYE: the Moon reflects a tenth of what clouds do, so a camera exposed for the sunlit Earth shows it near black
    // and loses the planets, but the eye adapts to each and still sees a bright disc and bright dots against black
    // space. ponytail: a floor on their exposure, not a model of the eye.
    const EYE = 15;
    planetU.uNight.value = Math.max(U.uNight.value, EYE / ev);
    moonU.uGain.value *= Math.max(1, EYE / ev);
    milky.material.color.setScalar(0.0025 * U.uNight.value);
  }

  // ---------- light probe: the orbital view around a point, as image-based lighting ----------
  const cubeCam = new T.CubeCamera(1e-4, 100, new T.WebGLCubeRenderTarget(256, {type: T.HalfFloatType}));
  const pmrem = new T.PMREMGenerator(renderer);
  let envRT = null;
  function capture(pos, quaternion) {
    cubeCam.position.copy(pos); cubeCam.quaternion.copy(quaternion); cubeCam.updateMatrixWorld(true);
    cubeCam.update(renderer, scene);
    envRT = pmrem.fromCubemap(cubeCam.renderTarget.texture, envRT);
    return envRT.texture;
  }

  return {earth: globe, update, capture, sunlight, ephemeris, UI,
    planetNames: ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']};
}
