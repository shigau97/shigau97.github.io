/* Seasonal effects. For now: snowfall that collects on the page and the ground,
   pine trees in the margins, and a snowball that the mouse rolls up.
   Turned on and off with the snowflake button (#season) in the top bar. */
(() => {
  /* ---- Settings you can change ---- */
  const snowColor = {
    dark: 'rgb(255 255 255 / 0.8)',   // last number: 1 = solid, 0.8 = 20% see-through
    light: 'rgb(150 175 200 / 0.8)',  // blue-gray, because white vanishes on a cream page
  };
  const groundColor = {
    dark: snowColor.dark,
    light: 'rgb(214 226 237 / 0.9)',  // paler, so a wide area looks like snow and not water
  };
  const maxFlakes = 110;    // on a large screen; phones get fewer
  const landingChance = 0.3; // how often a flake settles on a ledge instead of drifting past it

  const buildUp = 2.2;       // how quickly the snow piles up

  const groundDepth = 30;    // how deep the snow at the bottom of the window gets
  const maxBall = 28;        // largest snowball radius
  const ballRest = 1.6;      // seconds without moving before the snowball drops
  const treeColor = { dark: '#2b4a3d', light: '#a9c4b5' };
  const treeSnow = { dark: '#cfd6d8', light: '#e9f0f6' };

  // Where snow collects, and how deep it can get (in pixels). inset keeps it off rounded ends
  const ledgeTypes = [
    { selector: '.side img', depth: 11, round: true },
    { selector: '#to-top', depth: 6, round: true },
    { selector: '.item', depth: 6 },
    { selector: '.item .button', depth: 4, inset: 10 },
  ];

  const root = document.documentElement;
  const darkSystem = matchMedia('(prefers-color-scheme: dark)');
  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const themeName = () => root.dataset.theme || (darkSystem.matches ? 'dark' : 'light');
  const random = (min, max) => min + Math.random() * (max - min);

  /* ---- Snowfall ---- */
  function createSnow() {
    const canvas = document.createElement('canvas'); // the "sheet of glass"
    canvas.id = 'season-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    const column = 4;              // each ledge is split into columns this wide
    const piles = new WeakMap();   // element -> snow height of every column
    const back = document.createElement('canvas');   // a second sheet, behind the text, for the trees
    back.id = 'season-back';
    back.setAttribute('aria-hidden', 'true');
    const backCtx = back.getContext('2d');
    const groundKey = {};          // stands in for an element, so the ground works like any ledge
    let trees = [], treesDrawn = '';
    const mouse = { x: 0, y: 0, lastX: 0, lastY: 0, inside: false, still: 0 };
    let ball = null;               // { x, y, area, angle, falling, speed }
    let ledges = [], flakes = [], width = 0, height = 0;
    let frame = 0, lastTime = 0, lastSearch = 0, theme = '', sprites = {};

    /* Draw each flake shape once, then stamp copies of it */
    function sprite(draw) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const s = c.getContext('2d');
      s.translate(32, 32);
      s.fillStyle = s.strokeStyle = snowColor[theme];
      draw(s);
      return c;
    }
    function makeSprites() {
      theme = themeName();
      sprites = {
        dot: sprite(s => {
          // A solid middle with a fainter ring around it looks soft
          s.beginPath(); s.arc(0, 0, 21, 0, Math.PI * 2); s.fill();
          s.globalAlpha = 0.35;
          s.beginPath(); s.arc(0, 0, 31, 0, Math.PI * 2); s.fill();
        }),
        crystal: sprite(s => {
          s.lineWidth = 5; s.lineCap = 'round';
          s.beginPath();
          for (let arm = 0; arm < 6; arm++) {
            s.moveTo(0, 0); s.lineTo(0, -28);
            s.moveTo(-8, -25); s.lineTo(0, -16); s.lineTo(8, -25);
            s.rotate(Math.PI / 3);
          }
          s.stroke();
        }),
      };
    }

    function newFlake(anywhere) {
      const crystal = Math.random() < 0.14;
      const near = Math.random();  // 0 = far away, 1 = close
      const size = crystal ? random(5, 7.5) : 1 + near * 2.2;
      return {
        crystal, size,
        x: random(-20, width + 20),
        y: anywhere ? random(0, height) : -10,
        speed: crystal ? random(38, 58) : 24 + near * 40, // pixels per second
        opacity: crystal ? 1 : 0.5 + near * 0.5,          // far flakes are fainter
        sway: random(6, 18), phase: random(0, 6.28), spin: random(-0.7, 0.7), angle: random(0, 6.28),
        passed: new Set(),         // ledges this flake has already drifted past
      };
    }

    function resize() {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      width = root.clientWidth; height = innerHeight;
      for (const [c, context] of [[canvas, ctx], [back, backCtx]]) {
        c.width = width * ratio; c.height = height * ratio;
        c.style.width = width + 'px'; c.style.height = height + 'px';
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      plantTrees();
      const count = Math.min(maxFlakes, Math.round(width * height / 10000));
      while (flakes.length < count) flakes.push(newFlake(true));
      flakes.length = count;
    }

    /* Posts load after the page does, so look for new ledges now and then */
    function findLedges() {
      ledges = ledgeTypes.flatMap(type => [...document.querySelectorAll(type.selector)].map(element => ({ element, ...type })));
    }

    /* Ask the browser where each ledge is right now; keep the visible ones */
    function visibleLedges() {
      const visible = [];
      for (const ledge of ledges) {
        const box = ledge.element.getBoundingClientRect();
        if (!box.width || box.top > height + 20 || box.bottom < 0) continue;
        const count = Math.ceil(box.width / column);
        let snow = piles.get(ledge.element);
        if (!snow || snow.length !== count) piles.set(ledge.element, snow = new Float32Array(count));
        visible.push({ ...ledge, box, snow });
      }
      visible.push(ground());
      return visible;
    }

    /* The ground is one long ledge along the bottom of the window */
    function ground() {
      const count = Math.ceil(width / column);
      const depth = width < 700 ? groundDepth * 0.55 : groundDepth;
      const ledge = { element: groundKey, ground: true, depth, box: { left: 0, right: width, top: height, width } };
      let snow = piles.get(groundKey);
      if (!snow || snow.length !== count) {
        piles.set(groundKey, snow = new Float32Array(count));
        ledge.snow = snow;
        for (let i = 0; i < count; i++) snow[i] = limit(ledge, i) * 0.3; // a light first layer
      }
      ledge.snow = snow;
      return ledge;
    }

    /* ---- Trees: planted in the empty margins beside the text ---- */
    function plantTrees() {
      const margin = document.querySelector('#about').getBoundingClientRect().left;
      const roomy = margin >= 70;
      const each = roomy ? Math.min(7, Math.max(2, Math.floor(margin / 40))) : 2;
      const wobble = n => (Math.sin(n * 127.1) * 43758.5453) % 1; // the same "random" forest every time
      trees = [];
      for (const side of [0, 1]) {
        for (let k = 0; k < each; k++) {
          const vary = Math.abs(wobble(k + side * 9 + 1));
          const place = (k + 0.35) / each;   // 0 = window edge, 1 = beside the text
          const tall = roomy ? (150 + vary * 80) * (1.1 - place * 0.55) : 74 - k * 22;
          const half = tall * 0.24;
          const x = roomy ? Math.min(margin * place, margin - half - 8) : 6 + k * 18;
          trees.push({ x: side ? width - x : x, tall, half, snow: 0.3, faint: !roomy });
        }
      }
      trees.sort((a, b) => b.tall - a.tall);  // tall trees at the back
      treesDrawn = '';
    }

    function drawTrees() {
      const now = theme + trees.map(t => Math.round(t.snow * 20)).join();
      if (now === treesDrawn) return;         // only redraw when something changed
      treesDrawn = now;
      const c = backCtx, tiers = 4;
      c.clearRect(0, 0, width, height);
      for (const t of trees) {
        const base = height - 4, trunk = t.tall * 0.1;
        c.globalAlpha = t.faint ? 0.55 : 1;
        c.fillStyle = theme === 'dark' ? '#4a3b30' : '#b7a596';
        c.fillRect(t.x - t.tall * 0.025, base - trunk - 2, t.tall * 0.05, trunk + 4);
        for (let k = tiers - 1; k >= 0; k--) { // bottom branches first
          const top = base - t.tall + k * t.tall * 0.2;
          const deep = t.tall * 0.3, wide = t.half * (0.42 + 0.58 * k / (tiers - 1));
          c.fillStyle = treeColor[theme];
          c.beginPath();
          c.moveTo(t.x, top);
          c.quadraticCurveTo(t.x + wide * 0.35, top + deep * 0.7, t.x + wide, top + deep);
          c.quadraticCurveTo(t.x, top + deep * 1.16, t.x - wide, top + deep);
          c.quadraticCurveTo(t.x - wide * 0.35, top + deep * 0.7, t.x, top);
          c.fill();
          // Snow on the branch: a smaller copy of the shape with a scalloped edge
          const part = 0.25 + t.snow * 0.45, w = wide * part * 0.8, d = deep * part;
          c.fillStyle = treeSnow[theme];
          c.beginPath();
          c.moveTo(t.x, top);
          c.quadraticCurveTo(t.x + w * 0.3, top + d * 0.7, t.x + w, top + d);
          c.quadraticCurveTo(t.x + w * 0.6, top + d * 1.35, t.x + w * 0.3, top + d);
          c.quadraticCurveTo(t.x, top + d * 1.5, t.x - w * 0.3, top + d);
          c.quadraticCurveTo(t.x - w * 0.6, top + d * 1.35, t.x - w, top + d);
          c.quadraticCurveTo(t.x - w * 0.3, top + d * 0.7, t.x, top);
          c.fill();
        }
      }
      c.globalAlpha = 1;
    }

    /* ---- Snowball: the mouse scoops up any snow it touches ---- */
    const ballRadius = () => ball ? Math.sqrt(ball.area / Math.PI) : 0;
    function grow(area) {
      if (area <= 0) return;
      if (!ball) ball = { x: mouse.x + 8, y: mouse.y + 10, area: 0, angle: 0, falling: false, speed: 0 };
      ball.area = Math.min(Math.PI * maxBall * maxBall, ball.area + area);
    }
    function scoop(visible) {
      if (!mouse.inside || (ball && (ball.falling || ballRadius() >= maxBall - 0.1))) return;
      const dx = mouse.x - mouse.lastX, dy = mouse.y - mouse.lastY;
      if (!dx && !dy) return;
      const steps = Math.min(40, Math.ceil(Math.hypot(dx, dy) / 8)); // check the whole path, even on fast moves
      const reach = 9 + ballRadius() * 0.5;
      for (let step = 1; step <= steps; step++) {
        const x = mouse.lastX + dx * step / steps, y = mouse.lastY + dy * step / steps;
        for (const ledge of visible) {
          const from = Math.max(0, Math.floor((x - reach - ledge.box.left) / column));
          const to = Math.min(ledge.snow.length - 1, Math.floor((x + reach - ledge.box.left) / column));
          for (let i = from; i <= to; i++) {
            const bottom = edge(ledge, i);
            if (ledge.snow[i] < 0.2 || y < bottom - ledge.snow[i] - 8 || y > bottom + 8) continue;
            const taken = ledge.snow[i] * 0.45;
            ledge.snow[i] -= taken;
            grow(taken * column);
          }
        }
      }
    }
    function drop() {
      if (ball && !ball.falling) { ball.falling = true; ball.speed = 0; }
    }
    function moveBall(seconds, visible) {
      scoop(visible);
      mouse.still = mouse.x === mouse.lastX && mouse.y === mouse.lastY ? mouse.still + seconds : 0;
      mouse.lastX = mouse.x; mouse.lastY = mouse.y;
      if (!ball) return;
      const r = ballRadius();
      if (!ball.falling) {
        if (mouse.still > ballRest || !mouse.inside) return drop();
        // Roll along just below and beside the pointer, so it never hides what you point at
        const pull = 1 - Math.exp(-14 * seconds);
        const stepX = (mouse.x + r * 0.7 + 8 - ball.x) * pull;
        ball.x += stepX;
        ball.y += (mouse.y + r * 0.7 + 10 - ball.y) * pull;
        ball.angle += stepX / Math.max(4, r);
        return;
      }
      ball.speed += 1100 * seconds;
      ball.y += ball.speed * seconds;
      const floor = visible[visible.length - 1];
      const at = Math.max(0, Math.min(floor.snow.length - 1, Math.floor(ball.x / column)));
      if (ball.y + r * 0.5 < height - floor.snow[at]) return;
      // Splat: spread the ball's snow back over the ground
      const spread = Math.max(2, Math.round(r * 1.6 / column));
      for (let k = -spread; k <= spread; k++) {
        const i = at + k;
        if (i < 0 || i >= floor.snow.length) continue;
        const share = (1 - (k / (spread + 1)) ** 2) * 0.75 / spread;
        floor.snow[i] = Math.min(limit(floor, i) * 1.25, floor.snow[i] + ball.area / column * share);
      }
      ball = null;
    }
    function drawBall() {
      if (!ball) return;
      const r = ballRadius(), dark = theme === 'dark';
      const shade = ctx.createRadialGradient(ball.x - r * 0.35, ball.y - r * 0.4, r * 0.1, ball.x, ball.y, r);
      shade.addColorStop(0, dark ? '#ffffff' : '#fbfdff');
      shade.addColorStop(1, dark ? '#b9c4cc' : '#a9c0d6');
      ctx.fillStyle = shade;
      ctx.beginPath(); ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2); ctx.fill();
      if (r < 6) return;
      ctx.fillStyle = dark ? 'rgb(120 135 148 / 0.35)' : 'rgb(110 140 170 / 0.35)';
      for (const [turn, out] of [[0, 0.55], [1.9, 0.35], [3.3, 0.62], [4.8, 0.45]]) { // specks show it rolling
        ctx.beginPath();
        ctx.arc(ball.x + Math.cos(ball.angle + turn) * r * out, ball.y + Math.sin(ball.angle + turn) * r * out, r * 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const onMouse = e => {
      if (e.pointerType === 'touch') return;  // a finger scrolls the page instead
      if (!mouse.inside) { mouse.lastX = e.clientX; mouse.lastY = e.clientY; }
      mouse.inside = true; mouse.x = e.clientX; mouse.y = e.clientY;
    };
    const onLeave = () => { mouse.inside = false; };

    /* Height of the bare ledge at a column: flat, or following a circle */
    function edge(ledge, i) {
      const { box } = ledge;
      if (!ledge.round) return box.top;
      const r = box.width / 2, dx = (i + 0.5) * column - r;
      return box.top + r - Math.sqrt(Math.max(0, r * r - dx * dx));
    }
    /* Deepest snow allowed at a column: thinner toward the ends */
    function limit(ledge, i) {
      const n = ledge.snow.length, half = n / 2, fromEnd = Math.min(i + 0.5, n - i - 0.5) - (ledge.inset || 0) / column;
      if (ledge.round) return ledge.depth * Math.max(0, 1 - ((half - fromEnd) / (half * 0.78)) ** 2);
      if (ledge.ground) { // gentle hills, higher under the trees
        const side = Math.abs(i / n - 0.5) * 2;
        return ledge.depth * (0.68 + 0.4 * side ** 4 + 0.13 * Math.sin(i * 0.055) + 0.09 * Math.sin(i * 0.021 + 2));
      }
      const ripple = 0.8 + 0.2 * Math.sin(i * 0.23 + n) * Math.sin(i * 0.071);
      return ledge.depth * ripple * Math.max(0, Math.min(1, fromEnd / 5));
    }

    function addSnow(ledge, at, amount) {
      const { snow } = ledge;
      [0.1, 0.22, 0.36, 0.22, 0.1].forEach((share, k) => {
        const i = at + k - 2;
        if (i >= 0 && i < snow.length) snow[i] = Math.min(limit(ledge, i), snow[i] + amount * share);
      });
      // Steep snow slides to its lower neighbor
      for (let i = Math.max(1, at - 4); i < Math.min(snow.length, at + 5); i++) {
        const slope = snow[i] - snow[i - 1];
        if (Math.abs(slope) > 1) { snow[i] -= slope * 0.25; snow[i - 1] += slope * 0.25; }
      }
    }

    function move(flake, seconds, visible) {
      const before = flake.y;
      flake.phase += seconds;
      flake.angle += flake.spin * seconds;
      flake.y += flake.speed * seconds;
      flake.x += Math.cos(flake.phase) * flake.sway * seconds;
      // Close to the snowball (or a moving pointer)? It sticks
      const r = ballRadius();
      if (mouse.inside && mouse.still < 0.2 && !(ball && ball.falling) && r < maxBall - 0.1
        && Math.hypot(flake.x - (ball ? ball.x : mouse.x), flake.y - (ball ? ball.y : mouse.y)) < r + 9) {
        grow(flake.size * 10);
        return false;
      }
      for (const t of trees) {
        if (t.snow < 1 && Math.abs(flake.x - t.x) < t.half && before < height - t.tall / 2 && flake.y >= height - t.tall / 2) t.snow += 0.02;
      }
      for (const ledge of visible) {
        const i = Math.floor((flake.x - ledge.box.left) / column);
        if (i < 0 || i >= ledge.snow.length || flake.passed.has(ledge.element)) continue;
        const surface = edge(ledge, i) - ledge.snow[i];
        if (ledge.ground) {
          if (flake.y < surface) continue;
          addSnow(ledge, i, flake.size * buildUp * 2);
          return false;
        }
        if (before > surface || flake.y < surface) continue;
        const room = limit(ledge, i) - ledge.snow[i];
        if (room > 0.2 && Math.random() < (ledge.round ? 0.9 : landingChance)) {
          addSnow(ledge, i, flake.size * (flake.crystal ? 0.6 : 1) * buildUp);
          return false; // landed
        }
        flake.passed.add(ledge.element);
      }
      return flake.y < height + 12;
    }

    function drawPile(ledge) {
      const { box, snow } = ledge;
      if (!snow.some(h => h > 0.15)) return;
      const x = i => Math.min(box.right, box.left + (i + 0.5) * column);
      ctx.fillStyle = (ledge.ground ? groundColor : snowColor)[theme];
      ctx.beginPath();
      ctx.moveTo(x(0), edge(ledge, 0));
      for (let i = 0; i < snow.length; i++) {
        // Average with the neighbors for a soft outline
        const h = (snow[Math.max(0, i - 1)] + 2 * snow[i] + snow[Math.min(snow.length - 1, i + 1)]) / 4;
        ctx.lineTo(x(i), edge(ledge, i) - h);
      }
      for (let i = snow.length - 1; i >= 0; i--) ctx.lineTo(x(i), edge(ledge, i) + (ledge.round ? 1 : 0));
      ctx.closePath();
      ctx.fill();
    }

    function draw(visible) {
      if (theme !== themeName()) makeSprites();
      drawTrees();
      ctx.clearRect(0, 0, width, height);
      visible.forEach(drawPile);
      for (const f of flakes) {
        ctx.save();
        ctx.globalAlpha = f.opacity;
        ctx.translate(f.x, f.y);
        ctx.rotate(f.angle);
        ctx.drawImage(f.crystal ? sprites.crystal : sprites.dot, -f.size, -f.size, f.size * 2, f.size * 2);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      drawBall();
    }

    /* The flipbook: runs about 60 times a second, and rests when the tab is hidden */
    function tick(time) {
      const seconds = Math.min(0.05, (time - lastTime) / 1000 || 0);
      lastTime = time;
      if (time - lastSearch > 1000) { findLedges(); lastSearch = time; }
      const visible = visibleLedges();
      moveBall(seconds, visible);
      flakes = flakes.map(f => move(f, seconds, visible) ? f : newFlake(false));
      draw(visible);
      frame = requestAnimationFrame(tick);
    }

    /* For people who prefer less motion: settled snow, nothing falling */
    function still() {
      findLedges();
      const visible = visibleLedges();
      trees.forEach(t => { t.snow = 0.7; });
      for (const ledge of visible) ledge.snow.forEach((_, i) => { ledge.snow[i] = limit(ledge, i) * 0.7; });
      draw(visible);
    }
    const watcher = new MutationObserver(still);

    const onResize = () => { resize(); if (lessMotion.matches) still(); };
    function start() {
      document.body.append(back, canvas);
      makeSprites(); findLedges(); resize();
      addEventListener('resize', onResize);
      if (lessMotion.matches) {
        still();
        addEventListener('scroll', still, { passive: true });
        darkSystem.addEventListener('change', still);
        watcher.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
      } else {
        addEventListener('pointermove', onMouse, { passive: true });
        addEventListener('pointerdown', drop, { passive: true });
        root.addEventListener('pointerleave', onLeave);
        lastTime = 0;
        frame = requestAnimationFrame(tick);
      }
    }
    function stop() {
      cancelAnimationFrame(frame);
      removeEventListener('resize', onResize);
      removeEventListener('scroll', still);
      removeEventListener('pointermove', onMouse);
      removeEventListener('pointerdown', drop);
      root.removeEventListener('pointerleave', onLeave);
      piles.delete(groundKey);
      ball = null; mouse.inside = false;
      darkSystem.removeEventListener('change', still);
      watcher.disconnect();
      ledges.forEach(l => piles.delete(l.element));
      flakes = [];
      canvas.remove(); back.remove();
    }
    return { start, stop };
  }

  /* ---- Which effect fits today? Add new seasons and holidays here ---- */
  const effects = {
    winter: { name: 'Snowfall', create: createSnow },
  };
  const month = new Date().getMonth(); // 0 = January
  const season = month === 11 || month <= 1 ? 'winter' : '';
  const effect = effects[season];

  /* ---- The button ---- */
  const button = document.querySelector('#season');
  if (!effect || !button) return; // no effect this season: the button stays hidden
  const running = effect.create();
  let on = false;
  const set = value => {
    if (value === on) return;
    on = value;
    on ? running.start() : running.stop();
    button.setAttribute('aria-pressed', on);
  };
  button.hidden = false;
  button.setAttribute('aria-label', effect.name);
  button.onclick = () => {
    set(!on);
    try { localStorage.setItem('season', on ? 'on' : 'off'); } catch {}
  };
  try { if (localStorage.getItem('season') === 'on') set(true); } catch {}
})();
