/* Watch movement showcase.
   Plays pre-rendered pictures only: there is no 3D model or CAD data on this site. */
(function () {
    'use strict';
    var D = window.MOVEMENT, root = document.getElementById('movement');
    if (!D || !root) return;

    var stage = root.querySelector('.mv-stage'), canvas = root.querySelector('canvas'), ctx = canvas.getContext('2d');
    var tip = root.querySelector('.mv-tip'), slider = root.querySelector('input'), openBtn = root.querySelector('.mv-open');
    var note = root.querySelector('.mv-note'), chips = [].slice.call(root.querySelectorAll('.mv-chips button'));
    var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

    var FW = 1376, FH = 720;            // all positions are in these units
    var BACK = '#171728', DIR = 'images/movement/', LAST = D.frames - 1;
    var HINT = note.textContent;
    var u = 0, goal = null;             // 0 = assembled, 1 = apart
    var group = null, hover = 0;
    var view = { x: FW / 2, y: FH / 2, z: 1 }, dim = 0, dimLayer = null, dimKey = '';
    var W = 0, H = 0, dpr = 1, visible = false, raf = 0, last = 0, t0 = 0;

    /* ---- pictures ---- */
    var pics = {};
    function load(name, done) {
        if (pics[name]) return;
        var i = pics[name] = new Image();
        i.decoding = 'async';
        i.onload = function () { i.ok = true; if (done) done(); wake(); };
        i.onerror = function () { delete pics[name]; if (done) done(); };
        i.src = DIR + name + '.webp';
    }
    function ready(name) { return pics[name] && pics[name].ok ? pics[name] : null; }
    function frameName(k) { return 'f' + (k < 10 ? '0' : '') + k; }
    var started = false;
    function loadAll() {
        if (started) return;
        started = true;
        load('open1');
        if (!calm) load('beat');
        var order = [], seen = {};      // coarse steps first, so dragging works early
        [16, 8, 4, 2, 1].forEach(function (s) {
            for (var k = 0; k <= LAST; k += s) if (!seen[k]) { seen[k] = 1; order.push(k); }
        });
        (function next() { if (order.length) load(frameName(order.shift()), next); })();
        (function next() { if (order.length) load(frameName(order.shift()), next); })();
    }
    function picture() {
        if (u <= 0 && ready('open0')) return ready('open0');
        if (u >= 1 && ready('open1')) return ready('open1');
        var k = Math.round(u * LAST), d, p;
        for (d = 0; d <= LAST; d++) {
            if ((p = ready(frameName(k - d)) || ready(frameName(k + d)))) return p;
        }
        return ready('open0');
    }

    /* ---- part map ---- */
    var MW = 0, MH = 0, ids = null, boxes = {};
    var mapImg = new Image();
    mapImg.onload = function () {
        var c = document.createElement('canvas'), x, i, px, py, g, b;
        MW = c.width = mapImg.width; MH = c.height = mapImg.height;
        x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(mapImg, 0, 0);
        var d = x.getImageData(0, 0, MW, MH).data;
        ids = new Uint8Array(MW * MH);
        for (i = 0; i < ids.length; i++) {
            if (!(ids[i] = Math.round(d[i * 4] / 8))) continue;
            g = groupOf(ids[i]); px = i % MW; py = (i / MW) | 0;
            b = boxes[g] || (boxes[g] = [px, py, px, py]);
            if (px < b[0]) b[0] = px; if (px > b[2]) b[2] = px;
            if (py < b[1]) b[1] = py; if (py > b[3]) b[3] = py;
        }
        wake();
    };
    mapImg.src = D.map;
    function part(id) { return D.parts[id - 1]; }
    // screws and the plate can be pointed at, but do not belong to a button
    function groupOf(id) { var p = part(id); return /screw|plate/i.test(p[0]) ? '-' : p[1]; }
    function pick(x, y) {               // nearest part within a few pixels, so screws are easy to hit
        if (!ids) return 0;
        var s = scale(), mx = ((x - W / 2) / s + view.x) * MW / FW, my = ((y - H / 2) / s + view.y) * MH / FH;
        var r = Math.max(2, 5 / s * MW / FW), best = 0, bd = 1e9, a, b, d, id;
        for (b = Math.floor(my - r); b <= my + r; b++) for (a = Math.floor(mx - r); a <= mx + r; a++) {
            if (a < 0 || b < 0 || a >= MW || b >= MH || !(id = ids[b * MW + a])) continue;
            d = (a - mx) * (a - mx) + (b - my) * (b - my);
            if (d < bd) { bd = d; best = id; }
        }
        return best;
    }
    function shade() {                  // darkens everything except the chosen parts
        var key = hover ? 'p' + hover : group ? 'g' + group : '';
        if (!key || key === dimKey || !ids) return;
        dimKey = key;
        dimLayer = dimLayer || document.createElement('canvas');
        dimLayer.width = MW; dimLayer.height = MH;
        var x = dimLayer.getContext('2d'), im = x.createImageData(MW, MH), d = im.data, on = [], i;
        for (i = 1; i <= D.parts.length; i++) on[i] = hover ? i === hover : groupOf(i) === group;
        var lit = function (k) { return on[ids[k]] ? 1 : 0; };
        for (i = 0; i < ids.length; i++) {      // 3x3 average gives a soft edge
            var n = lit(i) * 4 + (lit(i - 1) + lit(i + 1) + lit(i - MW) + lit(i + MW)) * 2 +
                lit(i - MW - 1) + lit(i - MW + 1) + lit(i + MW - 1) + lit(i + MW + 1);
            d[i * 4] = 23; d[i * 4 + 1] = 23; d[i * 4 + 2] = 40; d[i * 4 + 3] = 205 * (1 - n / 16);
        }
        x.putImageData(im, 0, 0);
    }

    /* ---- drawing ---- */
    function fit() {                    // narrow screens: fill when assembled, show the full width when apart
        var a = Math.max(W / FW, H / FH), b = Math.min(W / FW, H / FH);
        return a + (b - a) * u * u * (3 - 2 * u);
    }
    function scale() { return fit() * view.z; }
    function target() {
        var b = group && u >= 1 && boxes[group];
        if (!b) return { x: FW / 2, y: FH / 2, z: 1 };
        var kx = FW / MW, ky = FH / MH, w = (b[2] - b[0]) * kx, h = (b[3] - b[1]) * ky, f = fit();
        var z = Math.max(1, Math.min(W / (w * f * 1.18), H / (h * f * 1.25), W < 520 ? 3.2 : 2.2));
        var hw = W / (2 * f * z), hh = H / (2 * f * z);
        var clamp = function (v, half, full) { return half * 2 >= full ? full / 2 : Math.max(half, Math.min(full - half, v)); };
        return { x: clamp((b[0] + b[2]) / 2 * kx, hw, FW), y: clamp((b[1] + b[3]) / 2 * ky, hh, FH), z: z };
    }
    function draw(now) {
        var p = picture(), s = scale();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = BACK; ctx.fillRect(0, 0, W, H);
        if (!p) return;
        ctx.imageSmoothingQuality = 'high';
        ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-view.x, -view.y);
        ctx.drawImage(p, 0, 0, FW, FH);
        if (beating() && p === ready('open0')) {
            var b = D.beat, q = FW / p.naturalWidth, k = Math.floor((now - t0) / 40) % b.n;
            ctx.drawImage(ready('beat'), (k % b.cols) * b.w, Math.floor(k / b.cols) * b.h, b.w, b.h, b.x * q, b.y * q, b.w * q, b.h * q);
        }
        if (dim > 0.01 && dimLayer) { ctx.globalAlpha = dim; ctx.drawImage(dimLayer, 0, 0, FW, FH); ctx.globalAlpha = 1; }
    }
    function beating() { return !calm && u <= 0 && ready('beat'); }

    function step(now) {
        raf = 0;
        var dt = Math.min(50, now - last || 16), busy = false, k, v, on;
        last = now;
        if (goal !== null) {
            u = calm ? goal : goal > u ? Math.min(goal, u + dt / 2600) : Math.max(goal, u - dt / 2000);
            if (u === goal) { goal = null; if (u === 0) t0 = now; }
            busy = true; sync();
        }
        shade();
        on = u >= 1 && (hover || group) && ids ? 1 : 0;
        k = calm ? 1 : 1 - Math.exp(-dt / 90);
        dim += (on - dim) * k;
        if (Math.abs(on - dim) > 0.01) busy = true; else dim = on;
        v = target();
        ['x', 'y', 'z'].forEach(function (a) {
            var e = v[a] - view[a];
            if (Math.abs(e) > (a === 'z' ? 0.002 : 0.3)) { view[a] += e * k; busy = true; } else view[a] = v[a];
        });
        draw(now);
        if (busy || (visible && beating())) wake();
    }
    function wake() { if (!raf) raf = requestAnimationFrame(step); }

    /* ---- controls ---- */
    var TEXT = {
        b: 'Bridges: the frame that holds every wheel in line.',
        w: 'Barrels and winding: two mainsprings store the energy.',
        t: 'Gear train: carries that energy to the escapement.',
        e: 'Escapement and balance: this is what ticks.',
        r: 'Power reserve: keeps track of how much energy is left.',
        d: 'Dial side: drives the hands, second time zone and weekday.'
    };
    function sync() {
        slider.value = Math.round(u * 1000);
        slider.setAttribute('aria-valuetext', u <= 0 ? 'Assembled' : u >= 1 ? 'Taken apart' : Math.round(u * 100) + '% apart');
        var closing = (goal === null ? u : goal) > 0.5;
        openBtn.textContent = closing ? 'Put it back together' : 'Take it apart';
        chips.forEach(function (c) { c.setAttribute('aria-pressed', c.getAttribute('data-g') === group ? 'true' : 'false'); });
        note.textContent = group ? TEXT[group] : HINT;
        stage.classList.toggle('mv-apart', u >= 1);
    }
    function go(to) { loadAll(); setHover(0); goal = to; if (to < 1) group = null; sync(); wake(); }
    function setHover(id, x, y) {
        if (id && u < 1) id = 0;
        if (id !== hover) { hover = id; wake(); }
        tip.hidden = !id;
        if (!id) return;
        tip.textContent = part(id)[0];
        var w = tip.offsetWidth;
        tip.style.left = Math.max(6, Math.min(W - w - 6, x - w / 2)) + 'px';
        tip.style.top = (y > 52 ? y - 42 : y + 22) + 'px';
    }

    openBtn.addEventListener('click', function () { go((goal === null ? u : goal) > 0.5 ? 0 : 1); });
    slider.addEventListener('input', function () {
        loadAll(); goal = null; group = null; setHover(0); u = slider.value / 1000; if (u === 0) t0 = performance.now(); sync(); wake();
    });
    chips.forEach(function (c) {
        c.addEventListener('click', function () {
            var g = c.getAttribute('data-g');
            group = group === g ? null : g;
            setHover(0);
            if (group && u < 1) { loadAll(); goal = 1; }
            sync(); wake();
        });
    });

    var down = null;
    function at(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    canvas.addEventListener('pointerdown', function (e) {
        if (e.button) return;
        down = { x: e.clientX, u: u, moved: false };
        loadAll();
    });
    canvas.addEventListener('pointermove', function (e) {
        var p = at(e);
        if (down) {
            var dx = e.clientX - down.x;
            if (!down.moved && Math.abs(dx) > 5) {
                down.moved = true; down.x = e.clientX; down.u = u; dx = 0; goal = null; group = null; setHover(0);
                canvas.setPointerCapture(e.pointerId); stage.classList.add('mv-drag');
            }
            if (down.moved) { u = Math.max(0, Math.min(1, down.u + dx / (W * 0.8))); sync(); wake(); }
        } else if (e.pointerType === 'mouse') setHover(pick(p[0], p[1]), p[0], p[1]);
    });
    function up(e) {
        if (!down) return;
        var tap = !down.moved && e.type === 'pointerup', p = at(e);
        down = null; stage.classList.remove('mv-drag');
        if (tap) {
            if (u >= 1) setHover(pick(p[0], p[1]), p[0], p[1]);
            else if (goal === null) go(1);
        }
    }
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', function (e) { if (!down && e.pointerType === 'mouse') setHover(0); });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    /* ---- size and visibility ---- */
    function size() {
        var w = stage.clientWidth, h = stage.clientHeight;
        if (!w || !h) return;
        W = w; H = h; dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        wake();
    }
    if ('ResizeObserver' in window) new ResizeObserver(size).observe(stage); else window.addEventListener('resize', size);
    size(); sync(); load('open0');
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (en) {
            visible = en[en.length - 1].isIntersecting;
            if (visible) { wake(); if (document.readyState === 'complete') loadAll(); else window.addEventListener('load', loadAll); }
        }, { rootMargin: '150px' }).observe(stage);
    } else { visible = true; loadAll(); }
})();
