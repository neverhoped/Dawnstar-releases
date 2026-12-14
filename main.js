// Dawnstar site. Hero: the logo's six crystals fly in, then on scroll/tap they spread, spin and
// fly into the nav while the page glides to the first section. All motion is transform/opacity
// via the Web Animations API, so it runs at the screen's own refresh rate.
(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DUR_GO = reduce ? 500 : 2300, DUR_BACK = reduce ? 400 : 1300;
  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);
  const star = $('star'), flash = $('flash'), glow = $('glow'), ringCut = $('ringCut'), ringFull = $('ringFull'), hit = $('hit');
  const page = $('page'), hero = $('hero'), title = $('title'), hint = $('hint');
  const navlogo = $('navlogo'), navname = $('navname');

  // ---------- 1. Cut the transparent logo into its six crystals ----------
  // Each crystal is its own connected shape and is lifted out whole. Specks left over from
  // background removal are dropped. Each crystal is cropped to its own box.
  async function makePieces(src) {
    const img = new Image(); img.src = src; await img.decode();    const w = img.width, h = img.height;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h).data;
    const N = w * h;

    const lab = new Int32Array(N).fill(-1), comps = [], stack = new Int32Array(N);
    for (let j = 0; j < N; j++) {
      if (d[j * 4 + 3] < 24 || lab[j] >= 0) continue;
      const id = comps.length; let n = 0, sx = 0, sy = 0, top = 0;
      stack[top++] = j; lab[j] = id;
      while (top) {
        const p = stack[--top], x = p % w, y = (p / w) | 0; n++; sx += x; sy += y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (lab[q] < 0 && d[q * 4 + 3] >= 24) { lab[q] = id; stack[top++] = q; }
        }
      }
      comps.push({ id, n, cx: sx / n, cy: sy / n });
    }
    const big = comps.slice().sort((a, b) => b.n - a.n).slice(0, 6);
    if (big.length < 6) throw new Error('logo: expected 6 crystals');
    const owner = new Int8Array(comps.length).fill(-1);
    big.forEach((b, k) => { owner[b.id] = k; });

    // Soft edge pixels (alpha < 24) join a crystal within 2 px; everything else is dropped.
    const who = new Int8Array(N).fill(-1);
    for (let j = 0; j < N; j++) {
      if (!d[j * 4 + 3]) continue;
      if (lab[j] >= 0) { who[j] = owner[lab[j]]; continue; }
      const x = j % w, y = (j / w) | 0;
      search: for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (lab[q] >= 0 && owner[lab[q]] >= 0) { who[j] = owner[lab[q]]; break search; }
      }
    }

    const cx = big.reduce((s, b) => s + b.cx, 0) / 6, cy = big.reduce((s, b) => s + b.cy, 0) / 6;
    const box = big.map(() => ({ x0: w, y0: h, x1: 0, y1: 0 }));
    for (let j = 0; j < N; j++) {
      const k = who[j]; if (k < 0) continue;
      const x = j % w, y = (j / w) | 0, b = box[k];
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
    }

    // The art is ~90% opaque; make the solid part fully opaque so it reads crisp.
    const alphaOut = (a) => Math.min(255, Math.round(a * 255 / 224));
    const toURL = (cv) => new Promise((res) => cv.toBlob((b) => res(URL.createObjectURL(b)), 'image/png'));
    const out = [];
    for (let k = 0; k < 6; k++) {
      const b = box[k], bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
      const cv = document.createElement('canvas'); cv.width = bw; cv.height = bh;
      const cg = cv.getContext('2d'), im = cg.createImageData(bw, bh), o = im.data;
      for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
        const j = y * w + x; if (who[j] !== k) continue;
        const i = ((y - b.y0) * bw + (x - b.x0)) * 4, s = j * 4;
        o[i] = d[s]; o[i + 1] = d[s + 1]; o[i + 2] = d[s + 2]; o[i + 3] = alphaOut(d[s + 3]);
      }
      cg.putImageData(im, 0, 0);
      const vx = big[k].cx - cx, vy = big[k].cy - cy, len = Math.hypot(vx, vy);
      out.push({ url: await toURL(cv), bx: b.x0 - cx, by: b.y0 - cy, bw, bh, ux: vx / len, uy: vy / len });
    }
    return { w, shards: out };
  }

  // ---------- 2. Layout ----------
  let SRCW = 1254, pieces = [], W, H, S, C, N;
  const GLOW = 1.8, RING = 0.572, FLASH = 1.5;   // sizes relative to the star (ring measured from the logo art)
  function layout() {
    W = innerWidth; H = innerHeight;
    const tall = W < H;
    const fit = tall ? Math.min(W * 0.8, H * 0.44) : Math.min(H * 0.612, W * 0.5);
    // Never draw the star bigger than the source has real pixels for (no upscaling blur).
    S = Math.min(fit, 684, SRCW / (devicePixelRatio || 1));
    const k = S / SRCW;
    C = { x: W / 2, y: H * (tall ? 0.4 : 0.45) };
    // On a phone the title sits right under the star instead of at the bottom of the screen.
    if (tall) Object.assign(title.style, { top: C.y + S * 0.52 + 20 + 'px', bottom: 'auto' });
    else Object.assign(title.style, { top: '', bottom: '' });
    const r = navlogo.getBoundingClientRect();
    N = { x: r.left + r.width / 2, y: r.top + r.height / 2, s: r.width / S };
    for (const p of pieces) {
      p.ox = -p.bx * k; p.oy = -p.by * k;
      Object.assign(p.el.style, { width: p.bw * k + 'px', height: p.bh * k + 'px', transformOrigin: `${p.ox}px ${p.oy}px` });
    }
    for (const [el, f] of [[glow, GLOW], [ringCut, RING], [ringFull, RING], [flash, FLASH]])
      Object.assign(el.style, { width: S * f + 'px', height: S * f + 'px' });
    // A 1.1 px line at rest, whatever the ring's size (viewBox is 200 units wide).
    star.style.setProperty('--ring-w', (1.1 * 200 / (S * RING)).toFixed(3));
    const hs = S * 0.78;
    Object.assign(hit.style, { width: hs + 'px', height: hs + 'px', left: C.x - hs / 2 + 'px', top: C.y - hs / 2 + 'px' });
    star.style.transformOrigin = `${C.x}px ${C.y}px`;
  }

  // Ring: a thin line with the same three arcs as the logo art (measured from it; degrees, 0 = up,
  // clockwise). A full circle is used while the star moves.
  const ARCS = [[26, 70], [110, 250], [290, 334]];
  let arcEls = [];
  function buildRings() {
    const R = 99, pt = (a) => `${(R * Math.sin(a * Math.PI / 180)).toFixed(2)} ${(-R * Math.cos(a * Math.PI / 180)).toFixed(2)}`;
    const svg = (inner) => `<svg viewBox="-100 -100 200 200" aria-hidden="true">${inner}</svg>`;
    // Dashes use each arc's real length in viewBox units (pathLength is unreliable in Chrome).
    const len = ([a, b]) => (R * (b - a) * Math.PI / 180).toFixed(2);
    ringCut.innerHTML = svg(ARCS.map((arc) => `<path d="M ${pt(arc[0])} A ${R} ${R} 0 ${arc[1] - arc[0] > 180 ? 1 : 0} 1 ${pt(arc[1])}" style="stroke-dasharray:${len(arc)} ${len(arc)}"/>`).join(''));
    ringFull.innerHTML = svg(`<circle r="${R}"/>`);
    arcEls = [...ringCut.querySelectorAll('path')].map((el, i) => Object.assign(el, { len: len(ARCS[i]) }));
  }
  // The arcs draw themselves in, each from its start, while the ring turns into place.
  function drawArcs(delay) {
    arcEls.forEach((el, i) => play(el, [{ strokeDashoffset: el.len }, { strokeDashoffset: 0 }],
      { duration: reduce ? 1 : 1100, delay: reduce ? 0 : delay + i * 110, easing: EASE_OUT }));
  }

  // Whole star centred at p, rotated rot, scaled sc; each crystal pushed out by d along its axis.
  const T = (s, p, rot, sc, d) =>
    `translate(${p.x - s.ox}px, ${p.y - s.oy}px) rotate(${rot}deg) scale(${sc}) translate(${s.ux * d}px, ${s.uy * d}px)`;
  const TF = (f, p, sc, rot = 0) => { const z = S * f; return `translate(${p.x - z / 2}px, ${p.y - z / 2}px) scale(${sc}) rotate(${rot}deg)`; };

  const EASE_OUT = 'cubic-bezier(.16, 1, .3, 1)';
  const EASE_IO = 'cubic-bezier(.65, 0, .35, 1)';
  const anims = new Map();
  // Start an animation without the element ever falling back to an unanimated state: the base
  // style is set to the end state, and the old animation is dropped only once the new one is live.
  function play(el, frames, opts) {
    const old = anims.get(el);
    const last = frames[frames.length - 1];
    if (el !== page) {
      if ('transform' in last) el.style.transform = last.transform;
      if ('opacity' in last) el.style.opacity = last.opacity;
    }
    const a = el.animate(frames, { fill: 'both', ...opts });
    if (old) a.ready.then(() => old.cancel());
    anims.set(el, a);
    return a;
  }
  const still = (el, frame) => play(el, [frame, frame], { duration: 1 });

  // ---------- 3. Hover tilt and idle sway (whole star turns left/right a little) ----------
  let tiltOn = false, ptr = null, hovering = false, ry = 0, rx = 0, sc = 1, lastT = 0;
  function tiltTick(now) {
    const dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now;
    const live = state === 'hero' || state === 'intro';
    let tY = 0, tX = 0, tS = 1;
    if (live && !reduce) {
      const t = now / 1000;
      tY = 7 * Math.sin(t * 2 * Math.PI / 7);            // slow sway, left and right
      tX = 1.5 * Math.sin(t * 2 * Math.PI / 9);
      if (hovering && ptr) {
        const nx = Math.max(-1, Math.min(1, (ptr.x - C.x) / (S * 0.5)));
        const ny = Math.max(-1, Math.min(1, (ptr.y - C.y) / (S * 0.5)));
        tY = 18 * nx; tX = -8 * ny; tS = 1.035;
      }
    }
    const k = 1 - Math.exp(-dt * (hovering ? 9 : 5));
    ry += (tY - ry) * k; rx += (tX - rx) * k; sc += (tS - sc) * k;
    if (!live && Math.abs(ry) < 0.02 && Math.abs(rx) < 0.02 && Math.abs(sc - 1) < 0.001) {
      star.style.transform = ''; tiltOn = false; lastT = 0; return;
    }
    star.style.transform = `perspective(${Math.round(S * 3.2)}px) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) scale(${sc.toFixed(4)})`;
    requestAnimationFrame(tiltTick);
  }
  function startTilt() { if (!tiltOn && !reduce) { tiltOn = true; requestAnimationFrame(tiltTick); } }
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    ptr = { x: e.clientX, y: e.clientY };
    hovering = state === 'hero' && Math.hypot(ptr.x - C.x, ptr.y - C.y) < S * 0.5;
  }, { passive: true });

  // ---------- 4. States: loading -> intro -> hero -> (go) -> docked -> (back) -> hero ----------
  let state = 'loading', pendingGo = false, pendingTarget = null;

  function restAll() {
    for (const s of pieces) still(s.el, { transform: T(s, C, 0, 1, 0), opacity: 1 });
    still(glow, { transform: TF(GLOW, C, 1), opacity: 1 });
    still(ringCut, { transform: TF(RING, C, 1), opacity: 1 });
    still(ringFull, { transform: TF(RING, C, 1), opacity: 0 });
  }

  async function intro() {
    state = 'intro'; startTilt();
    if (reduce) {
      restAll(); for (const s of pieces) s.el.style.visibility = 'visible';
    } else {
      const far = Math.max(W, H) * 0.9;
      const all = pieces.map((s, i) => play(s.el, [
        { transform: T(s, C, -120, 1, far), opacity: 0 },
        { transform: T(s, C, 0, 1, 0), opacity: 1 },
      ], { duration: 1500, delay: i * 70, easing: EASE_OUT }).finished);
      for (const s of pieces) s.el.style.visibility = 'visible';
      play(glow, [{ transform: TF(GLOW, C, .6), opacity: 0 }, { transform: TF(GLOW, C, 1), opacity: 1 }], { duration: 1800, delay: 500, easing: EASE_OUT });
      play(ringCut, [{ transform: TF(RING, C, .92, -50), opacity: 0 }, { offset: .25, opacity: 1 }, { transform: TF(RING, C, 1, 0), opacity: 1 }], { duration: 1500, delay: 850, easing: EASE_OUT });
      drawArcs(850);
      still(ringFull, { transform: TF(RING, C, 1), opacity: 0 });
      await Promise.all(all);
    }
    state = 'hero';
    setScrollLock(true);
    if (pendingGo) { pendingGo = false; go(); }
  }

  async function go() {
    if (state === 'intro' || state === 'loading') { pendingGo = true; return; }
    if (state !== 'hero') return;
    state = 'busy'; hovering = false;
    layout();
    const D = S * 0.22, heroH = hero.offsetHeight;
    const done = reduce
      ? pieces.map((s) => play(s.el, [{ transform: T(s, C, 0, 1, 0), opacity: 1 }, { transform: T(s, N, 0, N.s, 0), opacity: 1 }], { duration: DUR_GO, easing: EASE_IO }).finished)
      : pieces.map((s) => play(s.el, [
        { offset: 0,   transform: T(s, C, 0, 1, 0),   opacity: 1, easing: EASE_OUT },
        { offset: .22, transform: T(s, C, 0, 1, D),   opacity: 1, easing: EASE_IO },
        { offset: .52, transform: T(s, C, 180, 1, D), opacity: 1, easing: EASE_IO },
        { offset: .68, transform: T(s, C, 180, 1, 0), opacity: 1, easing: EASE_IO },
        { offset: 1,   transform: T(s, N, 180, N.s, 0), opacity: 1 },
      ], { duration: DUR_GO }).finished);
    // The cut ring closes into a full circle that swells and fades as the crystals fly out.
    play(ringCut, [{ transform: TF(RING, C, 1), opacity: 1 }, { offset: .1, opacity: 0 }, { transform: TF(RING, C, 1), opacity: 0 }], { duration: DUR_GO });
    play(ringFull, [
      { offset: 0,   transform: TF(RING, C, 1), opacity: 0, easing: 'ease-out' },
      { offset: .1,  transform: TF(RING, C, 1.04), opacity: 1, easing: 'ease-in' },
      { offset: .42, transform: TF(RING, C, 1.45), opacity: 0 },
      { offset: 1,   transform: TF(RING, C, 1.45), opacity: 0 },
    ], { duration: DUR_GO });
    play(glow, [
      { offset: 0, transform: TF(GLOW, C, 1), opacity: 1 },
      { offset: .68, transform: TF(GLOW, C, 1), opacity: 1, easing: EASE_IO },
      { offset: 1, transform: TF(GLOW, N, N.s), opacity: 0 },
    ], { duration: DUR_GO });
    if (!reduce) play(flash, [
      { offset: 0, transform: TF(FLASH, C, .3), opacity: 0 },
      { offset: .36, transform: TF(FLASH, C, .3), opacity: 0, easing: 'ease-out' },
      { offset: .44, transform: TF(FLASH, C, 1), opacity: .9, easing: 'ease-in' },
      { offset: .62, transform: TF(FLASH, C, 1.3), opacity: 0 },
      { offset: 1, transform: TF(FLASH, C, 1.3), opacity: 0 },
    ], { duration: DUR_GO });
    play(title, [{ opacity: 1 }, { opacity: 0, offset: .28 }, { opacity: 0 }], { duration: DUR_GO, easing: 'ease-out' });
    play(hint, [{ opacity: 1 }, { opacity: 0, offset: .1 }, { opacity: 0 }], { duration: DUR_GO });
    play(navname, [{ opacity: 0 }, { opacity: 0, offset: .8 }, { opacity: 1 }], { duration: DUR_GO });
    // Move the page with a transform (compositor-driven), then swap to a real scroll position.
    const pageAnim = play(page, [
      { offset: 0, transform: 'translateY(0)' },
      { offset: reduce ? 0 : .6, transform: 'translateY(0)', easing: EASE_IO },
      { offset: 1, transform: `translateY(${-heroH}px)` },
    ], { duration: DUR_GO });
    await Promise.all([...done, pageAnim.finished]);
    dock(heroH);
  }

  function dock(heroH) {
    setScrollLock(false);
    scrollTo(0, heroH);
    page.style.transform = '';
    const pa = anims.get(page); if (pa) { pa.cancel(); anims.delete(page); }
    navlogo.style.opacity = 1; navname.style.opacity = 1;
    for (const s of pieces) s.el.style.visibility = 'hidden';
    for (const el of [glow, ringCut, ringFull, flash]) still(el, { opacity: 0 });
    hit.style.display = 'none';
    state = 'docked';
    if (pendingTarget) { const t = pendingTarget; pendingTarget = null; t.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); }
  }

  async function back() {
    if (state !== 'docked') return;
    state = 'busy';
    layout();
    const y = scrollY;
    setScrollLock(true);
    scrollTo(0, 0);
    const pageAnim = play(page, [{ transform: `translateY(${-y}px)` }, { transform: 'translateY(0)' }], { duration: DUR_BACK, easing: EASE_IO });
    const D = S * 0.08;
    const done = pieces.map((s) => play(s.el, reduce
      ? [{ transform: T(s, N, 0, N.s, 0), opacity: 1 }, { transform: T(s, C, 0, 1, 0), opacity: 1 }]
      : [
        { offset: 0, transform: T(s, N, 180, N.s, 0), opacity: 1, easing: EASE_IO },
        { offset: .75, transform: T(s, C, 360, 1, D), opacity: 1, easing: EASE_IO },
        { offset: 1, transform: T(s, C, 360, 1, 0), opacity: 1 },
      ], { duration: DUR_BACK, easing: reduce ? EASE_IO : 'linear' }).finished);
    // A full circle flies in with the star, then hands over to the cut ring once it is in place.
    play(ringFull, [
      { offset: 0,   transform: TF(RING, N, N.s), opacity: 0, easing: EASE_IO },
      { offset: .2,  opacity: 1 },
      { offset: .62, transform: TF(RING, C, 1.1), opacity: 1, easing: EASE_IO },
      { offset: .78, transform: TF(RING, C, 1), opacity: 1, easing: 'ease-in-out' },
      { offset: 1,   transform: TF(RING, C, 1), opacity: 0 },
    ], { duration: DUR_BACK });
    // The cut ring is fully on under the full one before that fades, so only the gaps open up.
    play(ringCut, [{ transform: TF(RING, C, 1), opacity: 0 }, { offset: .72, opacity: 0 }, { offset: .78, opacity: 1 }, { transform: TF(RING, C, 1), opacity: 1 }], { duration: DUR_BACK });
    play(glow, [{ transform: TF(GLOW, N, N.s), opacity: 0 }, { transform: TF(GLOW, C, 1), opacity: 1 }], { duration: DUR_BACK, easing: EASE_IO });
    // Swap the nav logo for the crystals only once their animations are live, in one frame.
    await Promise.all(pieces.map((s) => anims.get(s.el).ready));
    navlogo.style.opacity = 0;
    for (const s of pieces) s.el.style.visibility = 'visible';
    hit.style.display = '';
    play(title, [{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1 }], { duration: DUR_BACK });
    play(hint, [{ opacity: 0 }, { opacity: 0, offset: .6 }, { opacity: 1 }], { duration: DUR_BACK });
    play(navname, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 });
    await Promise.all([...done, pageAnim.finished]);
    page.style.transform = '';
    pageAnim.cancel(); anims.delete(page);
    restAll();
    state = 'hero'; startTilt();
  }

  // ---------- 5. Input ----------
  // Non-passive wheel/touch listeners only while the hero holds the page, so normal scrolling
  // afterwards never waits on script.
  let ty = null;
  const onWheel = (e) => { e.preventDefault(); if (e.deltaY > 0) go(); };
  const onTouchMove = (e) => { e.preventDefault(); if (ty !== null && ty - e.touches[0].clientY > 30) { ty = null; go(); } };
  let locked = false;
  function setScrollLock(on) {
    if (on === locked) return; locked = on;
    root.classList.toggle('locked', on);
    if (on) { addEventListener('wheel', onWheel, { passive: false }); addEventListener('touchmove', onTouchMove, { passive: false }); }
    else { removeEventListener('wheel', onWheel); removeEventListener('touchmove', onTouchMove); }
  }
  addEventListener('touchstart', (e) => { ty = e.touches[0].clientY; }, { passive: true });
  addEventListener('keydown', (e) => {
    if (state === 'docked' || state === 'busy') return;
    if ([' ', 'PageDown', 'ArrowDown', 'Enter'].includes(e.key) && !(e.target instanceof HTMLAnchorElement)) { e.preventDefault(); go(); }
  });
  hit.addEventListener('click', go);
  hint.addEventListener('click', go);
  navlogo.addEventListener('click', () => { if (state === 'docked') back(); });
  addEventListener('scroll', () => { if (state === 'docked' && scrollY < hero.offsetHeight * 0.5) back(); }, { passive: true });
  addEventListener('resize', () => { layout(); if (state === 'hero') restAll(); });
  for (const a of document.querySelectorAll('nav a[href^="#"]')) {
    a.addEventListener('click', (e) => {
      const t = document.querySelector(a.getAttribute('href')); if (!t) return;
      e.preventDefault();
      if (state === 'docked') t.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
      else { pendingTarget = t; go(); }
    });
  }

  // ---------- 6. Boot ----------
  // Opening a link to a section (#ranks) skips the hero.
  // The browser must not restore an old scroll position under the hero after a reload.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const deep = location.hash && document.querySelector(location.hash);
  setScrollLock(!deep);
  if (!deep) {
    scrollTo(0, 0);
    addEventListener('load', () => { if (state !== 'docked' && state !== 'busy') scrollTo(0, 0); }, { once: true });
  }
  // If the logo can't be cut (opened from a file:// path, where pixels can't be read), the whole
  // logo animates as one piece: no spread, but the spin and the flight to the nav still play.
  const whole = async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    return { w: img.width, whole: true, shards: [{ url: src, bx: -img.width / 2, by: -img.height / 2, bw: img.width, bh: img.height, ux: 0, uy: 0 }] };
  };
  // The crystals are normally cut ahead of time (assets/crystals.js); cutting in the page is the backup.
  const preCut = async () => {
    const data = window.DAWNSTAR_CRYSTALS;
    if (!data) throw new Error('no pre-cut crystals');
    await Promise.all(data.shards.map((p) => { const im = new Image(); im.src = p.url; return im.decode(); }));
    return data;
  };
  preCut().catch(() => makePieces('assets/logo.webp')).catch(() => whole('assets/logo.webp')).then(({ w, shards }) => {
    SRCW = w;
    pieces = shards.map((p) => {
      const el = document.createElement('div');
      el.className = 'shard';
      el.style.backgroundImage = `url(${p.url})`;
      star.insertBefore(el, flash);
      return { ...p, el };
    });
    buildRings();
    layout();
    if (deep) { restAll(); state = 'hero'; pendingTarget = deep; dock(hero.offsetHeight); return; }
    intro();
  }).catch(() => {
    // If the logo can't be cut, show the page normally with the static nav logo.
    setScrollLock(false); navlogo.style.opacity = 1; navname.style.opacity = 1; hit.style.display = 'none'; state = 'docked';
  });

  // ---------- 7. Ranks: hover or tap plays the rank-up ----------
  const sheets = new Map();
  const loadSheet = (name) => {
    if (!sheets.has(name)) { const im = new Image(); im.src = `assets/ranks/${name}-rankup.png`; sheets.set(name, im.decode().then(() => im)); }
    return sheets.get(name);
  };
  async function playRank(btn) {
    if (btn.dataset.busy) return; btn.dataset.busy = '1';
    try {
      const im = await loadSheet(btn.dataset.rank);
      const cv = btn.querySelector('canvas'), r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
      const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
      const FPS = 30, LAST = 35, t0 = performance.now();
      btn.classList.add('playing');
      await new Promise((res) => {
        const step = (now) => {
          const f = Math.min(LAST, Math.floor((now - t0) / 1000 * FPS));
          g.clearRect(0, 0, cv.width, cv.height);
          g.drawImage(im, (f % 6) * 256, Math.floor(f / 6) * 256, 256, 256, 0, 0, cv.width, cv.height);
          if (f < LAST) requestAnimationFrame(step); else res();
        };
        requestAnimationFrame(step);
      });
      await new Promise((r2) => setTimeout(r2, 350));
    } catch { /* keep the static icon */ }
    btn.classList.remove('playing'); delete btn.dataset.busy;
  }
  const ranks = document.querySelectorAll('.rank');
  for (const b of ranks) {
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') playRank(b); });
    b.addEventListener('click', () => playRank(b));
  }
  // Fetch the rank-up sheets once the section is close, so the first hover is instant.
  const rankRow = $('rankRow');
  if (rankRow && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { io.disconnect(); ranks.forEach((b) => loadSheet(b.dataset.rank)); }
    }, { rootMargin: '600px 0px' });
    io.observe(rankRow);
  }

  // ---------- 8. Reveal sections as they scroll in ----------
  const reveals = document.querySelectorAll('.reveal');
  if (reduce || !('IntersectionObserver' in window)) reveals.forEach((el) => el.classList.add('in'));
  else {
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    reveals.forEach((el) => {
      const sib = [...el.closest('.wrap, section').querySelectorAll('.reveal')];
      el.style.transitionDelay = Math.min(sib.indexOf(el), 5) * 70 + 'ms';
      io.observe(el);
    });
  }
})();
