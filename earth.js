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
    loader.load(base + url, async t => { await t.image.decode?.().catch(() => {}); setup?.(t); t.anisotropy = aniso; u.value = t; }); // unpacked beside the page, not when first drawn
    return u;
  };
  const red = t => { t.format = T.RedFormat; };
  const winter = [10, 11, 0, 1, 2, 3].includes(new Date().getMonth()); // northern snow cover
  // Aurora: NOAA SWPC's OVATION forecast for the next hour or so, the chance (0-100) of seeing it on a 1° grid.
  const auroraTex = new T.DataTexture(new Uint8Array(360 * 181), 360, 181, T.RedFormat);
  auroraTex.minFilter = auroraTex.magFilter = T.LinearFilter; auroraTex.wrapS = T.RepeatWrapping;
  const U = {
    uMolten: {value: false}, uFlow: {value: 0},
    uVents: {value: Array.from({length: 5}, () => new T.Vector4(0,0,0,0))},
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
      uniform bool uMolten;
      uniform float uFlow;
      uniform vec4 uVents[5];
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
      // Detail finer than the maps' 5-7 km texels: value noise on the globe, in octaves from cells of c0 km down to 20 m,
      // each faded out before it is smaller than two pixels (px: km per pixel). Invented, not observed; from far away
      // it is gone and only the maps show.
      float hash(ivec3 p) { uvec3 v = uvec3(p) * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; return float(v.x >> 8u) / 16777216.0; }
      float noise(vec3 p) {
        vec3 f = floor(p), w = p - f; ivec3 i = ivec3(f); ivec2 o = ivec2(0, 1); w = w * w * (3.0 - 2.0 * w);
        return mix(mix(mix(hash(i), hash(i + o.yxx), w.x), mix(hash(i + o.xyx), hash(i + o.yyx), w.x), w.y),
          mix(mix(hash(i + o.xxy), hash(i + o.yxy), w.x), mix(hash(i + o.xyy), hash(i + o.yyy), w.x), w.y), w.z) * 2.0 - 1.0;
      }
      // Earth-fixed, warped ridges. Broad rivers feed fine, brighter cracks in cooling basalt.
      vec3 magma(vec3 q, float px, float ocean, float lit) {
        vec3 p = q * 34.0;
        vec3 warp = vec3(noise(p), noise(p + 13.2), noise(p - 7.7));
        vec3 w = p + .54 * warp;
        // Advect the incandescent material faster than the surrounding plates.
        float channel = noise(w * 1.65) + .26 * noise(w * 4.8);
        vec3 drift = vec3(.64,-.42,.31) * uFlow;
        float current = noise(w*6. + drift + warp);
        float ripple = noise(w*12. + 2.1*drift + .45*current);
        float grit = noise(w * 29.0) + .58 * noise(w * 68.0);
        channel += .07 * current + .047 * ripple + .046 * grit;
        float r = abs(channel);
        float heat = clamp(.48 + .39 * warp.z + .18 * ocean + .16 * noise(p * .48 + .04*uFlow), .06, 1.);
        float width = .008 + (.23 + .09*current) * heat * heat;
        float aa = min(.16, .012 + .009 * px);
        float flow = 1. - smoothstep(width-aa, width+aa, r);
        float vein = abs(noise(w * 7.7) + .16 * grit);
        float cracks = (1. - smoothstep(.006,.048+aa,vein)) * .024/(.024+aa);
        float plates = smoothstep(.12,.55,noise(w*17.+drift+.36*current)+.24*grit);
        float core = clamp(flow*(.69 + .32*heat + .22*ripple + .16*grit - .48*plates) + cracks*.73, 0., 1.);
        vec3 crust = vec3(.036,.024,.029) * (.52 + lit) * max(.12, 1.+.7*grit+.54*ripple);
        vec3 halo = vec3(.48,.023,.002) * exp(-7.*r) * (.22+heat);
        return crust + halo + vec3(1.95,.15,.002)*core*core + vec3(1.6,1.45,.056)*pow(core,7.);
      }
      float detail(vec3 q, float c0, float px) {
        float sum = 0.0, amp = 0.5;
        for (float c = c0; c > max(0.02, 2.0 * px); c *= 0.42) { sum += amp * smoothstep(2.0, 5.0, c / px) * noise(q * (6371.0 / c)); amp *= 0.72; }
        return sum;
      }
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
        // Clouds are a layer 6 km up, so they stand clear of the ground and of the haze below them.
        float tc = sphere(ro, rd, 1.0 + CLOUD).x;
        vec3 nc = tc > 0.0 ? normalize(ro + rd * tc) : n, qc = nc * uE2W;
        vec2 uc = uvOf(qc), ucB = vec2(fract(uc.x + 0.5), uc.y);
        vec2 cx = dFdx(uc), cy = dFdy(uc), cxB = dFdx(ucB), cyB = dFdy(ucB);
        if (abs(cxB.x) + abs(cyB.x) < abs(cx.x) + abs(cy.x)) { cx = cxB; cy = cyB; }
        float px = max(length(dFdx(n)), length(dFdy(n))) * 6371.0, pxc = max(length(dFdx(nc)), length(dFdy(nc))) * 6371.0;
        vec2 ta = sphere(ro, rd, TOP);
        if (ta.y <= 0.0) discard;
        float t0 = max(ta.x, 0.0), t1 = hit ? tg.x : ta.y;

        // Single scattering along the view ray, sunlight attenuated analytically at each sample.
        // ponytail: no multiple scattering, so deep twilight is a little dark; precomputed LUTs
        // (Bruneton) if that matters.
        // Samples crowd toward the dense air: the ground a ray ends on.
        // odC, sRC, sMC: the same sums only as far as the cloud layer, so clouds are not dimmed by the air behind them.
        float mu = dot(rd, uSun), L = t1 - t0; 
        vec2 od = vec2(0.0), odC = vec2(0.0); vec3 sR = vec3(0.0), sM = vec3(0.0), sRC = vec3(0.0), sMC = vec3(0.0);
        for (int i = 0; i < 16; i++) {
          float u0 = float(i) / 16.0, u1 = u0 + 0.0625;
          if (hit) { u0 = 1.0 - (1.0 - u0) * (1.0 - u0); u1 = 1.0 - (1.0 - u1) * (1.0 - u1); }
          float ts = t0 + u0 * L, dt = (u1 - u0) * L, w = clamp((tc - ts) / dt, 0.0, 1.0);
          vec3 p = ro + rd * (ts + 0.5 * dt);
          float r = length(p), ms = dot(p, uSun) / r;
          vec2 d = exp(-(r - 1.0) / vec2(HR, HM)) * dt;
          od += 0.5 * d;
          vec3 tr = exp(-(BR + BO) * (od.x + column(r, ms, HR)) - BME * (od.y + column(r, ms, HM)));
          sR += tr * d.x; sM += tr * d.y; sRC += w * tr * d.x; sMC += w * tr * d.y; odC += w * d;
          od += 0.5 * d;
        }
        vec3 Tv = exp(-(BR + BO) * od.x - BME * od.y);
        float g = 0.8, pR = 0.0596831 * (1.0 + mu * mu);
        float pM = 0.1193662 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
        vec3 col = vec3(0.0), air = PI * (BR * sR * pR + BMS * sM * pM);
        float alpha = 1.0 - dot(Tv, vec3(0.2126, 0.7152, 0.0722)); // stars and the Moon fade as they set into the air

        if (uMolten) {
          float ash = cover(textureGrad(tClouds, uc, cx, cy).r);
          float ocean = textureGrad(tTopo, uv, dx, dy).b;
          float rim = 1. - smoothstep(0., .42, abs(dot(n,rd)));
          if (hit) {
            col = magma(q,px,ocean,max(0.,dot(n,uSun))) * mix(.36,1.,Tv.r);
            float pulse=0.;
            for(int i=0;i<5;i++){
              vec3 d=n-uVents[i].xyz;
              pulse+=uVents[i].w*exp(-dot(d,d)*850.);
            }
            col += vec3(2.8,.62,.033)*pulse;
            float billow = noise(qc*96.+vec3(.12,0.,-.1)*uFlow);
            ash *= smoothstep(-.82,.75,billow+.32*noise(qc*245.-.18*uFlow));
            col = mix(col,vec3(.054,.035,.042)+vec3(.64,.13,.018)*(pulse+.18*col.r),.75*ash);
            alpha = 1.;
          }
          float haze = hit ? .26 * rim + .64 * (1.-Tv.r) : alpha;
          col += vec3(1.05,.096,.012)*haze + air*vec3(.46,.055,.018);
        } else {
        if (hit) {
          #define TEX(t, p) textureGrad(t, p, dx, dy)
          vec3 V = -rd, sq = uSun * uE2W;
          float muS = dot(n, uSun);
          vec3 Ts = sunT(1.0, muS);
          vec3 east = normalize(vec3(q.z, 0.0, -q.x) + vec3(0.0, 0.0, 1e-6)), north = cross(q, east);
          vec4 topo = TEX(tTopo, uv);
          vec2 sl = topo.rg * 2.0 - 1.0; sl = sign(sl) * sl * sl * 0.25;   // terrain slope east, north
          vec3 nr = uE2W * normalize(q - RELIEF * (sl.x * east + sl.y * north));
          vec3 albedo = TEX(tDay, uv).rgb * (1.0 + 0.5 * detail(q, 5.0, px));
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
          // Cloud shadows, cast along the sunlight.
          float shadow = cover(TEX(tClouds, uvOf(normalize(q + sq * (CLOUD / max(muS, 0.08))))).r);
          ground *= 1.0 - 0.8 * shadow * smoothstep(-0.05, 0.05, muS);
          vec3 lights = uNight * LIGHTS * pow(TEX(tNight, uv).r, 2.2) * vec3(1.0, 0.72, 0.42) * smoothstep(0.06, -0.1, muS);
          col = ground + lights;
          alpha = 1.0;
        }
        col = col * Tv + air;

        // Clouds: coverage with finer billows at its edges, cloud-top relief from the map's gradient.
        // ponytail: a flat layer at one height, not volumes.
        float hc = dot(nc, uSun); vec3 Tc = sunT(1.0 + CLOUD, hc), skyC = vec3(0.05, 0.09, 0.17) * smoothstep(-0.12, 0.25, hc);
        if (tc > 0.0) {
          #define CLD(p) textureGrad(tClouds, p, cx, cy).r
          float x = (CLD(uc) - uCover.x) / (uCover.y - uCover.x);
          if (x > 0.0) {
            vec2 tx = vec2(2.0 / 8192.0, 2.0 / 4096.0);
            float ce = CLD(uc + vec2(tx.x, 0.0)) - CLD(uc - vec2(tx.x, 0.0)), cn = CLD(uc + vec2(0.0, tx.y)) - CLD(uc - vec2(0.0, tx.y));
            vec3 ec = normalize(vec3(qc.z, 0.0, -qc.x) + vec3(0.0, 0.0, 1e-6)), nt = uE2W * normalize(qc - 0.4 * (ce / max(length(qc.xz), 0.2) * ec + cn * cross(qc, ec)));
            float bl = detail(qc, 14.0, pxc), cov = smoothstep(0.0, 1.0, x + 0.55 * bl * smoothstep(0.0, 0.25, x));
            float lit = max(mix(hc, dot(nt, uSun), 0.6), 0.0) * (1.0 + 0.22 * bl);
            vec3 TvC = exp(-(BR + BO) * odC.x - BME * odC.y);
            col = mix(col, vec3(0.9) * (Tc * lit + 1.3 * skyC) * TvC + PI * (BR * sRC * pR + BMS * sMC * pM), cov);
            alpha = mix(alpha, 1.0, cov);
          }
        }
        // Airglow: a thin emitting shell, bright where the ray grazes it above the night side.
        float tp = -dot(ro, rd); vec3 pp = ro + rd * tp; float rp = length(pp), z = (rp - GLOW) / GLOWW;
        float glow = (z > 0.0 ? exp(-z * z) : inversesqrt(1.0 - 2.0 * z)) * (hit ? 0.5 : 1.0) * step(0.0, tp);
        col += uNight * AIRGLOW * vec3(0.35, 1.0, 0.45) * glow * smoothstep(0.05, -0.2, dot(pp, uSun) / rp);
        if (uAurora * uNight > 0.0) col += uNight * aurora(ro, rd, hit);
        }

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec4 clip = projectionMatrix * viewMatrix * vec4(ro + rd * max(tg.x, 0.0), 1.0);
        gl_FragDepth = hit ? 0.5 + 0.5 * clip.z / clip.w : 1.0;
      }`
  }));
  globe.renderOrder = -1;
  scene.add(globe);
  let vents = null;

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
      const g = sunC, w = 6 * (0.2126 * g.r + 0.7152 * g.g + 0.0722 * g.b) / 40; // fades out as Earth hides the Sun
      sum += w; n += w;
    }
    return n ? Math.sqrt(sum / n) : null;
  }
  let ev = 1; const sunC = new T.Color();
  // jd: Julian date (UT). foreground: optional {lum, weight} for objects drawn over the orbital view (the astronaut).
  function update(camera, sun, jd, dt, foreground) {
    U.uSun.value.copy(sun);
    globe.rotation.y = SAT.gstime(jd); globe.updateMatrixWorld(); U.uE2W.value.setFromMatrix4(globe.matrixWorld);
    if (U.uMolten.value) {
      vents ??= createVolcanism(scene, renderer, U.uVents.value, UI);
      vents.update(camera, globe.rotation.y, U.uFlow.value, !!foreground);
    }
    sky.position.copy(camera.position);
    const eph = ephemeris(jd), pa = planets.geometry.attributes;
    eph.planets.forEach(([x, y, z, m], k) => { pa.position.setXYZ(k, x, z, -y); pa.aMag.setX(k, m); });
    pa.position.needsUpdate = pa.aMag.needsUpdate = true;
    // The Moon from the camera: up to 1° of parallax from low orbit, and its true size.
    mv.set(eph.moon[0], eph.moon[2], -eph.moon[1]).sub(camera.position);
    const md = mv.length(), a = Math.max(1e-4, Math.min(3.1, Math.acos(Math.max(-1, Math.min(1, -mv.dot(sun) / md))))), A = a / D;
    moon.position.copy(mv).multiplyScalar(36 / md); moon.scale.setScalar(36 * 0.2727 / md);
    moonU.uGain.value = 0.12 * Math.pow(10, -0.4 * (0.026 * A + 4e-9 * A ** 4)) / (1 - Math.sin(a / 2) * Math.tan(a / 2) * Math.log(1 / Math.tan(a / 4)));
    glare.material.color.copy(sunlight(camera.position, sun, sunC).multiplyScalar(40)).multiplyScalar(unexposed.on ? 0.09 / Math.sqrt(ev) : 1); // where the lens spreads the light itself (createPost), less of it is painted on
    glare.position.copy(camera.position).addScaledVector(sun, 30);
    const px = 2 * Math.tan(camera.fov * PI / 360) / ((renderer.domElement.height || 1) * camera.zoom);
    starU.uPixSr.value = px * px;
    camera.updateMatrixWorld();
    let L = U.uMolten.value ? .28 : meter(camera, sun);
    if (foreground) L = Math.sqrt((L ?? foreground.lum) ** 2 * (1 - foreground.weight) + foreground.lum ** 2 * foreground.weight);
    // Like the eye, it gets used to bright light faster than to the dark: in a time-lapse the Sun comes up in an instant.
    if (L !== null) { const to = Math.min(50, Math.max(0.5, 0.26 / L)); ev *= Math.pow(to / ev, 1 - Math.exp(-Math.min(dt, 0.5) / (to < ev ? 0.15 : 0.7))); }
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

  return {earth: globe, update, capture, sunlight, ephemeris, UI, glare: sunC, // glare: the Sun's light as it reaches the camera
    get eruptions() { return U.uMolten.value ? vents : null; },
    setMolten(on, dt) {
      if (!on && U.uMolten.value) vents?.reset();
      U.uMolten.value = on;
      U.uFlow.value = on ? U.uFlow.value + dt : 0;
    },
    planetNames: ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']};
}

// Fixed on the rotating Earth. Each box contains a turbulent column of lava
// and entrained ash. Render in local units of 1000 km, on the playback clock.
function createVolcanism(scene, renderer, vents, layer) {
  const T=THREE,V=T.Vector3,pole=new V(0,1,0),events=[],up=new V(),right=new V(),ahead=new V();
  let next=0, serial=0, rotation=0, seed=4841;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const data=new Uint8Array(64**3*4);
  for(let i=0;i<data.length;i++) data[i]=rand()*256;
  const field=new T.Data3DTexture(data,64,64,64);
  field.format=T.RGBAFormat;
  field.wrapS=field.wrapT=field.wrapR=T.RepeatWrapping;
  field.magFilter=field.minFilter=T.LinearFilter;
  field.needsUpdate=true;
  const bounds=new T.BoxGeometry(1.28,1.12,1.28).translate(0,.54,0);
  const volumes=Array.from({length:3},()=>{
    const material=new T.ShaderMaterial({
      defines:{MARCH_STEPS: renderer.domElement.height>600 ? 76 : 44},
      uniforms:{field:{value:field},age:{value:0},power:{value:1},phase:{value:0}},
      transparent:true,depthWrite:false,depthTest:false,side:T.BackSide,
      vertexShader:`varying vec3 eye,exitPoint;
        void main(){
          exitPoint=position;
          eye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`precision highp sampler3D;
        uniform sampler3D field;
        uniform float age,power,phase;
        varying vec3 eye,exitPoint;
        vec3 noise3(vec3 p){return texture(field,p/64.).rgb-.5;}
        void main(){
          vec3 ray=normalize(exitPoint-eye);
          vec3 a=(vec3(-.64,-.02,-.64)-eye)/ray;
          vec3 b=(vec3(.64,1.1,.64)-eye)/ray;
          vec3 nearSide=min(a,b);
          float start=max(0.,max(nearSide.x,max(nearSide.y,nearSide.z)));
          float stop=length(exitPoint-eye);
          // Stop the integration at the surface, including for vents just over the limb.
          vec3 centre=eye+vec3(0.,6.371,0.);
          float proj=dot(centre,ray),disc=proj*proj-dot(centre,centre)+6.371*6.371;
          if(disc>0. && proj<0.)stop=min(stop,-proj-sqrt(disc));
          if(stop<=start)discard;
          float rise=1.-exp(-age*.42);
          float top=.58*power*rise*(1.-.87*smoothstep(7.,13.,age));
          float tail=smoothstep(0.,.8,age)*(1.-smoothstep(10.,16.,age));
          float stepSize=(stop-start)/float(MARCH_STEPS);
          float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
          vec3 light=vec3(0.);
          float trans=1.;
          for(int i=0;i<MARCH_STEPS;i++){
            vec3 p=eye+ray*(start+(float(i)+jitter)*stepSize);
            float h=max(0.,p.y);
            if(h>1.08 || length(p.xz)>.61 || trans<.015) continue;
            vec3 uv=p*vec3(12.,7.,12.)+vec3(phase,-age*.77,phase*.4);
            vec3 eddy=noise3(uv);
            vec3 fold=noise3(uv*2.26+eddy*1.5+age*.07);
            vec3 fine=noise3(uv*5.63+fold*1.7);
            vec3 f=eddy+.68*fold+.39*fine+.19*noise3(uv*14.+fine);
            // Broader, wind-sheared ash head with a hot, incandescent underside.
            vec2 centreline=vec2(.29*h*h+.056*sin(h*11.-age*.65)*smoothstep(0.,.25,h),.09*h);
            vec2 d=p.xz-centreline;
            float z=h/(.045+top);
            float cap=min(.61,.045+age*.085)*power;
            float billow=length(vec3(d.x-.11*h,(h-cap)*1.36,d.y));
            float density=max(.11+.11*h-length(d),.13+.21*cap-billow)+.27*f.x;
            float smoke=smoothstep(-.022,.085,density)*tail*(1.-smoothstep(.46,.61,length(p.xz)));
            smoke*=1.-smoothstep(cap+.095,cap+.27,h);
            // Hot material rises in thick folded sheets and splits into thinner strands.
            vec2 core=d+(.09+.19*h)*f.yz;
            float w=.078*(1.-.8*min(z,1.))+.071*exp(-h*24.);
            float strands=min(length(core),length(core+vec2(.06+.34*h,.035))+.034);
            float filament=strands-w+.12*f.x;
            float melt=(1.-smoothstep(-.018,.018,filament))*(1.-smoothstep(.58,1.08,z+.41*f.z));
            melt*=1.-smoothstep(.12,.235,length(d));
            melt*=1.-smoothstep(8.,12.,age);
            float heat=clamp(.68-.39*z+1.35*f.y-.34*f.x,0.,1.);
            vec3 lava=vec3(2.2,.11,.004)*heat+vec3(3.,1.54,.065)*pow(heat,4.);
            float backlight=exp(-max(filament,0.)*19.-h*4.)*(.46+heat)*(1.-smoothstep(8.,13.,age));
            vec3 ash=vec3(.079,.068,.067)*max(.045,.39+1.6*f.z)+vec3(.99,.125,.008)*backlight;
            float soot=smoke*(12.+22.*h), fire=melt*59.;
            float absorb=1.-exp(-(soot+fire)*stepSize);
            light+=trans*absorb*mix(ash,lava,fire/(.001+fire+soot));
            trans*=1.-absorb;
          }
          if(trans>.998)discard;
          gl_FragColor=vec4(light/(1.-trans),1.-trans);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    const box=new T.Mesh(bounds,material);
    box.layers.set(layer); box.visible=false; box.scale.setScalar(1/6.371);
    scene.add(box);
    return box;
  });
  const basis=new T.Matrix4();
  function spawn(camera,t,ride) {
    const i=serial++,sign=i%2?1:-1;
    up.copy(camera.position).normalize();
    camera.getWorldDirection(ahead);
    right.crossVectors(ahead,up);
    if(right.lengthSq()<.001) right.set(1,0,0).applyQuaternion(camera.quaternion);
    right.normalize(); ahead.crossVectors(up,right);
    const horizon=Math.acos(1/Math.max(1.001,camera.position.length()));
    const angle=ride?horizon*(.76+.14*rand()):.65;
    const bearing=sign*(.29+.115*rand())*Math.min(1,camera.aspect);
    const normal=up.clone().multiplyScalar(Math.cos(angle))
      .addScaledVector(ahead,Math.cos(bearing)*Math.sin(angle))
      .addScaledVector(right,Math.sin(bearing)*Math.sin(angle));
    const side=right.clone().addScaledVector(normal,-normal.dot(right)).normalize();
    events.push({normal,side,wind:new V().crossVectors(side,normal),start:t,sign,
      power:i===0?1:.68+.32*rand(),phase:rand()*57,age:0,burst:0,box:volumes[i%3]});
    next=t+7+2*rand();
  }
  function update(camera,yaw,t,ride){
    for(const e of events) for(const axis of [e.normal,e.side,e.wind]) axis.applyAxisAngle(pole,yaw-rotation);
    rotation=yaw;
    while(events.length && t-events[0].start>16) events.shift().box.visible=false;
    if(t>=next && t>0) spawn(camera,t,ride);
    for(const v of vents) v.w=0;
    events.forEach((e,i)=>{
      const age=e.age=t-e.start;
      e.burst=e.power*(1-Math.exp(-age*1.6))*Math.exp(-age*.19)*(.94+.13*Math.sin(2.4*age));
      vents[i].set(e.normal.x,e.normal.y,e.normal.z,e.burst);
      const box=e.box, u=box.material.uniforms;
      box.position.copy(e.normal);
      box.quaternion.setFromRotationMatrix(basis.makeBasis(e.side,e.normal,e.wind));
      u.age.value=age; u.power.value=e.power; u.phase.value=e.phase;
      box.visible=true;
    });
  }
  return {events,update,reset(){
    events.length=0; next=serial=0;
    for(const box of volumes) box.visible=false;
    for(const v of vents) v.w=0;
  }};
}

// ---------- the camera ----------
// What a real camera adds between the scene and the screen. The scene is drawn into a buffer of linear light, not
// straight to the 8-bit screen, so bright things keep their brightness and then: smear along their motion while the
// shutter is open, spill light over their surroundings in the lens (bloom), and make ghosts of the Sun between its
// elements; last come tone mapping, the darker corners of a lens and grain, which also hides banding in the dark sky.
// Needs WebGL's EXT_color_buffer_float; without it the page draws the scene to the screen as it is.
function createPost(renderer) {
  const T = THREE;
  const SHUTTER = 1 / 90, LEVELS = 6; // exposure time of a frame, s; bloom reaches 2^LEVELS pixels at a time
  const target = opt => new T.WebGLRenderTarget(1, 1, {type: T.HalfFloatType, depthBuffer: false, ...opt});
  const main = target({samples: 4, depthBuffer: true, depthTexture: new T.DepthTexture(1, 1)});
  const small = Array.from({length: LEVELS}, () => target());
  const quad = new T.Mesh(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
  quad.frustumCulled = false;
  const stage = new T.Scene().add(quad), flat = new T.Camera(), size = new T.Vector2();
  const pass = (uniforms, fragmentShader, more) => new T.ShaderMaterial({uniforms, fragmentShader, depthTest: false, depthWrite: false, blending: T.NoBlending,
    vertexShader: 'varying vec2 uv0; void main(){ uv0 = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', ...more});
  const run = (material, to) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(stage, flat); };

  // Halve: 13 samples in five overlapping boxes, so small bright things do not flicker as they move. uMax: what the lens
  // spills light from at most, or a pixel of glinting metal would flood the view.
  const downU = {t: {value: null}, px: {value: new T.Vector2()}, uMax: {value: 1}};
  const down = pass(downU, `uniform sampler2D t; uniform vec2 px; uniform float uMax; varying vec2 uv0;
    vec3 s(float x, float y){ return clamp(textureLod(t, uv0 + vec2(x, y) * px, 0.0).rgb, 0.0, uMax); }
    void main(){
      vec3 c = (s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.) + s(0., 0.)) * 0.125;
      c += (s(0., -2.) + s(-2., 0.) + s(2., 0.) + s(0., 2.)) * 0.0625;
      c += (s(-2., -2.) + s(2., -2.) + s(-2., 2.) + s(2., 2.)) * 0.03125;
      gl_FragColor = vec4(c, 1.0); }`);
  const upU = {t: {value: null}, px: {value: new T.Vector2()}};
  const up = pass(upU, `uniform sampler2D t; uniform vec2 px; varying vec2 uv0;
    void main(){ vec3 c = vec3(0.0);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += textureLod(t, uv0 + vec2(x, y) * px, 0.0).rgb * float((2 - abs(x)) * (2 - abs(y)));
      gl_FragColor = vec4(c / 16.0, 0.6); }`, {blending: T.NormalBlending, transparent: true}); // each level mixes in 0.6 of the wider one

  // uLens, uLens0: the projection now and a frame ago, (x and y scale, x and y offset). uTurn: from the camera now to the
  // camera a frame ago. uPos: where it is, Earth radii; uStep: how far it came. uNear: near and far plane of the
  // metre-scale scene in front (far 0: none).
  const U = {tC: {value: main.texture}, tB: {value: small[0].texture}, tD: {value: main.depthTexture}, uRes: {value: size}, uLens: {value: new T.Vector4()}, uLens0: {value: new T.Vector4()},
    uCam: {value: new T.Matrix3()}, uTurn: {value: new T.Matrix3()}, uPos: {value: new T.Vector3()}, uStep: {value: new T.Vector3()}, uNear: {value: new T.Vector2()},
    uShutter: {value: 0}, uFade: {value: 0}, uSeed: {value: 0}, uSun: {value: new T.Vector3()}, uSunC: {value: new T.Color()}};
  const finish = pass(U, `uniform sampler2D tC, tB, tD; uniform vec2 uRes, uNear; uniform vec4 uLens, uLens0; uniform mat3 uCam, uTurn; uniform vec3 uPos, uStep, uSun, uSunC;
    uniform float uShutter, uFade, uSeed; varying vec2 uv0; varying float vSun;
    float away(vec2 p){ float d = textureLod(tD, p, 0.0).r; return uNear.y > 0.0 ? uNear.x * uNear.y / (uNear.y - d * (uNear.y - uNear.x)) : 1e3; } // metres
    float ghost(vec2 at, float r, float soft){ return smoothstep(r, r * soft, length((uv0 - at) * vec2(uRes.x / uRes.y, 1.0))); }
    void main(){
      vec2 ndc = uv0 * 2.0 - 1.0, v = vec2(0.0); float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 c = textureLod(tC, uv0, 0.0).rgb;
      if (uShutter > 0.0) { // how far this pixel moved: exact for the ground, which streams past, and for the sky, which only turns
        float z = away(uv0), far = smoothstep(8.0, 25.0, z); // what is close moves with you, so it stays sharp
        vec3 ray = vec3((ndc + uLens.zw) / uLens.xy, -1.0);
        if (z > 79.0) {
          vec3 rd = normalize(uCam * ray); float b = dot(uPos, rd), h = b * b - dot(uPos, uPos) + 1.0;
          if (h > 0.0 && b < 0.0) { float t = -b - sqrt(h); ray = normalize(ray) * t + uStep; }
        }
        vec3 q = uTurn * ray;
        if (q.z < 0.0) { v = (ndc - (uLens0.xy * q.xy / -q.z - uLens0.zw)) * 0.5 * uShutter * far; v *= min(1.0, 0.05 / max(length(v), 1e-6)); }
        if (length(v * uRes) > 0.7) {
          vec3 sum = c; float n = 1.0;
          for (int i = 0; i < 12; i++) { vec2 p = uv0 + v * ((float(i) + noise) / 12.0 - 0.5); float w = smoothstep(8.0, 25.0, away(p)); sum += textureLod(tC, p, 0.0).rgb * w; n += w; }
          c = sum / n;
        }
      }
      c = mix(max(c, 0.0), textureLod(tB, uv0, 0.0).rgb, 0.07);
      if (vSun > 0.0) { vec2 s = uSun.xy, ax = vec2(0.5) - s; // reflections between the lenses, on the line through the middle
        c += uSunC * vSun * (vec3(0.3, 0.6, 1.0) * ghost(s + ax * 0.55, 0.03, 0.3) + vec3(0.4, 1.0, 0.7) * ghost(s + ax * 1.4, 0.06, 0.5) * 0.5 + vec3(1.0, 0.6, 0.35) * ghost(s + ax * 1.8, 0.13, 0.4) * 0.3) * 2.5e-4; }
      vec2 e = ndc * vec2(uRes.x / uRes.y, 1.0) / length(vec2(uRes.x / uRes.y, 1.0)); c *= 1.0 - 0.32 * smoothstep(0.35, 1.0, length(e));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      float g = fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      gl_FragColor.rgb = (gl_FragColor.rgb + g * (0.006 + 0.02 * sqrt(max(gl_FragColor.g, 0.0)) * (1.0 - gl_FragColor.g))) * uFade;
    }`, {vertexShader: `uniform sampler2D tD; uniform vec3 uSun; uniform vec2 uRes; varying vec2 uv0; varying float vSun;
    void main(){ uv0 = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); vSun = 0.0;
      if (uSun.z > 0.0) for (int i = 0; i < 16; i++) { float a = float(i) * 2.4, r = 0.012 * sqrt(float(i) / 16.0); // how much of the Sun shows past what is in front
        vSun += step(1.0, textureLod(tD, uSun.xy + r * vec2(cos(a) * uRes.y / uRes.x, sin(a)), 0.0).r) / 16.0; } }`});

  const was = {q: new T.Quaternion(), p: new T.Vector3(), lens: new T.Vector4(), ok: false}, qi = new T.Quaternion(), m4 = new T.Matrix4(), v = new T.Vector3();
  let fade = 0, w = 0, h = 0;
  return {
    main,
    begin() {
      renderer.getDrawingBufferSize(size);
      if (size.x !== w || size.y !== h) { w = size.x; h = size.y; main.setSize(w, h); small.forEach((t, i) => t.setSize(Math.max(1, w >> i + 1), Math.max(1, h >> i + 1))); }
      renderer.setRenderTarget(main);
    },
    // camera: the orbital one, that saw the Earth. front: the one of the metre-scale scene drawn over it, or null.
    // sun: its direction, light: what of it reaches the camera. blur: whether to smear motion.
    end(camera, front, sun, light, dt, blur) {
      const e = camera.projectionMatrix.elements, ex = renderer.toneMappingExposure, clear = renderer.autoClear;
      U.uLens.value.set(e[0], e[5], e[8], e[9]);
      qi.copy(was.q).invert().multiply(camera.quaternion); v.copy(camera.position).sub(was.p);
      const cut = !was.ok || !blur || 2 * Math.acos(Math.min(1, Math.abs(qi.w))) > 0.4 || v.length() > 0.3 * camera.position.length(); // a new shot, not a move
      U.uShutter.value = cut ? 0 : Math.min(2, SHUTTER / Math.max(dt, 1e-3));
      U.uCam.value.setFromMatrix4(m4.makeRotationFromQuaternion(camera.quaternion)); U.uTurn.value.setFromMatrix4(m4.makeRotationFromQuaternion(qi));
      U.uStep.value.copy(v).applyQuaternion(was.q.copy(camera.quaternion).invert()); // in the camera's own axes, as the ray is
      U.uPos.value.copy(camera.position); U.uLens0.value.copy(was.ok ? was.lens : U.uLens.value);
      was.q.copy(camera.quaternion); was.p.copy(camera.position); was.lens.copy(U.uLens.value); was.ok = true;
      U.uNear.value.set(front ? front.near : 0, front ? front.far : 0);
      v.copy(sun).applyQuaternion(qi.copy(camera.quaternion).invert());
      U.uSun.value.set((e[0] * v.x / -v.z - e[8]) * 0.5 + 0.5, (e[5] * v.y / -v.z - e[9]) * 0.5 + 0.5, v.z < 0 ? 1 : 0); U.uSunC.value.copy(light);
      if (Math.abs(U.uSun.value.x - 0.5) > 0.6 || Math.abs(U.uSun.value.y - 0.5) > 0.6) U.uSun.value.z = 0;
      fade = Math.min(1, fade + dt / 0.5); U.uFade.value = fade * fade * (3 - 2 * fade); U.uSeed.value = Math.random() * 100;
      downU.uMax.value = 12 / ex;
      small.forEach((to, i) => { const from = i ? small[i - 1] : main; downU.t.value = from.texture; downU.px.value.set(1 / from.width, 1 / from.height); run(down, to); });
      renderer.autoClear = false;
      for (let i = LEVELS - 1; i > 0; i--) { upU.t.value = small[i].texture; upU.px.value.set(1 / small[i].width, 1 / small[i].height); run(up, small[i - 1]); }
      run(finish, null); renderer.autoClear = clear;
    },
    cut() { fade = 0; was.ok = false; } // a new shot fades in from black
  };
}
// Markers, neon and exhaust are meant to look the same by day and night, so undo the exposure the finished picture gets.
const unexposed = {on: false, uniform: {get value() { return unexposed.on ? 1 / unexposed.renderer.toneMappingExposure : 1; }}};
function display(material, gain = 1) {
  material.toneMapped = false;
  material.onBeforeCompile = s => { s.uniforms.uShown = unexposed.uniform; s.fragmentShader = 'uniform float uShown;\n' + s.fragmentShader.replace('#include <tonemapping_fragment>', `gl_FragColor.rgb *= uShown * float(${gain});`); };
  material.customProgramCacheKey = () => 'shown' + gain;
  return material;
}
// Fewer pixels when frames come too slowly. Pure bookkeeping: feed it frame times, ms; it returns the new scale or null.
function createPacer() {
  const times = []; let scale = 1, before = 0, last = 1, done = false;
  return ms => {
    if (done || ms > 200 || times.push(ms) < 90) return null;
    const mid = times.sort((a, b) => a - b)[45]; times.length = 0;
    if (before && mid > before * 0.92) { done = true; return scale = last; } // that did not help, so the pixels are not what is slow (or the screen is)
    before = 0; if (mid < 21 || scale < 0.55) return null;
    before = mid; last = scale; return scale *= 0.8;
  };
}
