// 前橋ゆかりの地散歩（2Dツアー／MapLibre）
(async () => {
  const COL = { bu: '#a2412c', ma: '#0f6e67', it: '#b0841c', sh: '#3c58a3' };
  const GN = { bu: '武士と藩', ma: 'まちと国', it: '糸と土', sh: '詩と言葉' };
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const km = m => m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m / 10) * 10 + 'm';
  const tmin = m => { const x = Math.max(1, Math.round(m / 75)); return x >= 60 ? Math.floor(x / 60) + '時間' + (x % 60 ? x % 60 + '分' : '') : x + '分'; };
  const face = id => '../img/' + id + '.webp';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [T, PEOPLE, NAR] = await Promise.all(['tour.json?v=2', 'people.json?v=1', 'nar.json?v=1'].map(u => fetch(u).then(r => r.json())));
  const P = Object.fromEntries(PEOPLE.map(p => [p.id, p]));
  const S = T.spots, N = S.length;

  // ===== 距離と向きの計算 =====
  const R = 6371008.8, rad = Math.PI / 180;
  const dist = (a, b) => { const x = (b[0] - a[0]) * rad * Math.cos((a[1] + b[1]) / 2 * rad), y = (b[1] - a[1]) * rad; return Math.hypot(x, y) * R; };
  const bear = (a, b) => { const x = (b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * rad), y = b[1] - a[1]; return Math.atan2(x, y) / rad; };
  const LEGS = T.legs.map(l => {
    const c = l.pts.map(p => [p[1], p[0]]); const cum = [0];
    for (let k = 1; k < c.length; k++) cum.push(cum[k - 1] + dist(c[k - 1], c[k]));
    return { ...l, c, cum, L: cum[cum.length - 1] };
  });
  function along(g, d) {
    d = Math.max(0, Math.min(g.L, d)); let k = 1;
    while (k < g.cum.length - 1 && g.cum[k] < d) k++;
    const a = g.c[k - 1], b = g.c[k], s = (d - g.cum[k - 1]) / ((g.cum[k] - g.cum[k - 1]) || 1);
    return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
  }
  const angDiff = (a, b) => ((a - b + 540) % 360) - 180;

  // ===== 地図 =====
  const proto = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', proto.tile);
  const abs = u => new URL(u, location.href).href;
  const map = new maplibregl.Map({
    container: 'map', maxPitch: 75, minZoom: 10.5, maxZoom: 19.5,
    style: MZ_STYLE({ mz: abs('map/mz.pmtiles?v=2'), photo: { S: 36.376, W: 139.038, N: 36.424, E: 139.11, pw: 5200, ph: 4307, url: abs('../walk/data/') }, glyphs: abs('map/glyphs/') + '{fontstack}/{range}.pbf', gsi: !/[?&]nogsi/.test(location.search) }),
    center: [T.start.lon, T.start.lat], zoom: 13.4, attributionControl: { compact: true },
    canvasContextAttributes: { antialias: true, preserveDrawingBuffer: /[?&]shot/.test(location.search) }
  });
  window.__map = map;
  if (innerWidth > 820) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showZoom: true }), 'bottom-right');
  const loaded = new Promise(r => map.on('load', r));
  map.on('error', e => console.warn('map', e.error && e.error.message));
  const allC = LEGS.flatMap(g => g.c);
  const allB = allC.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(allC[0], allC[0]));
  const coreB = LEGS.slice(0, 10).flatMap(g => g.c).reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(allC[0], allC[0]));

  let flat = true; // 2D（真上から）が基本。3Dボタンで立体に
  const PITCH = () => flat ? 0 : 60;
  map.on('zoom', () => $('#map').classList.toggle('zoomed', map.getZoom() >= 15.3));

  // ===== マーカー =====
  // 傾けたとき、地平線より向こうの地点は画面の下に映りこむので隠す
  const allMarks = [];
  function hideFar() {
    const pitch = map.getPitch();
    if (pitch < 20) { for (const m of allMarks) { const el = m.getElement(); if (el._ok !== true) { el._ok = true; el.style.visibility = ''; } } return; }
    const cam = map.getCenter(), b = map.getBearing() * rad, dx = Math.sin(b), dy = Math.cos(b);
    const depth = ll => { const x = (ll.lng - cam.lng) * rad * Math.cos(cam.lat * rad) * R, y = (ll.lat - cam.lat) * rad * R; return x * dx + y * dy; };
    const c = map.getCanvas(), maxD = depth(map.unproject([c.clientWidth / 2, 8])) + 80, minD = depth(map.unproject([c.clientWidth / 2, c.clientHeight - 2])) - 150;
    for (const m of allMarks) {
      const d = depth(m.getLngLat()), ok = d > minD && d < maxD;
      const el = m.getElement(); if (el._ok !== ok) { el._ok = ok; el.style.visibility = ok ? '' : 'hidden'; }
    }
  }
  map.on('move', hideFar); map.on('resize', hideFar);
  const marks = S.map((s, i) => {
    const p = P[s.who[0]], el = document.createElement('div');
    el.className = 'mk'; el.style.setProperty('--c', COL[p.g]);
    el.innerHTML = `<div class="dot"></div><div class="stem"></div><div class="face"><img src="${face(p.id)}" alt=""></div><i>${i + 1}</i><div class="nm">${esc(s.n.replace(/（.*?）/, ''))}</div>`;
    el.onclick = e => { e.stopPropagation(); go(i); };
    return new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 4] }).setLngLat([s.lon, s.lat]).addTo(map);
  });
  T.far.forEach(f => {
    const p = P[f.who[0]], el = document.createElement('div');
    el.className = 'mk far'; el.style.setProperty('--c', COL[p.g]);
    el.innerHTML = `<div class="dot"></div><div class="stem"></div><div class="face"><img src="${face(p.id)}" alt=""></div>`;
    allMarks.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([f.lon, f.lat])
      .setPopup(new maplibregl.Popup({ offset: 60, closeButton: false }).setHTML(`<b>${esc(f.n)}</b><br>${f.who.map(w => esc(P[w].name)).join('・')}<br><small>${esc(f.note)}</small>`)).addTo(map));
  });
  const stEl = document.createElement('div'); stEl.className = 'st'; stEl.textContent = '出発 前橋駅';
  allMarks.push(...marks, new maplibregl.Marker({ element: stEl }).setLngLat([T.start.lon, T.start.lat]).addTo(map));

  await loaded; hideFar();
  const foldAttr = () => document.querySelectorAll('.maplibregl-ctrl-attrib').forEach(a => { a.classList.remove('maplibregl-compact-show'); a.removeAttribute('open'); });
  foldAttr(); setTimeout(foldAttr, 800);
  const fc = f => ({ type: 'FeatureCollection', features: f });
  const line = c => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } });
  map.getSource('route-all').setData(fc(LEGS.map(g => line(g.c))));
  map.addSource('halo', { type: 'geojson', data: fc([]) });
  const mpx = r => ['interpolate', ['exponential', 2], ['zoom'], 12, r * 4096 / 63000, 20, r * 1048576 / 63000];
  map.addLayer({ id: 'halo-fill', type: 'circle', source: 'halo', paint: { 'circle-radius': mpx(70), 'circle-color': '#e8c97a', 'circle-opacity': .28, 'circle-blur': .5, 'circle-pitch-alignment': 'map' } }, 'bld');
  map.addLayer({ id: 'halo-ring', type: 'circle', source: 'halo', paint: { 'circle-radius': mpx(70), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#c89b3c', 'circle-stroke-width': 2.5, 'circle-stroke-opacity': .8, 'circle-pitch-alignment': 'map' } }, 'bld');
  const setHalo = i => map.getSource('halo').setData(fc(i >= 0 && i < N ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [S[i].lon, S[i].lat] } }] : []));
  map.addSource('walker', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'walker-glow', type: 'circle', source: 'walker', paint: { 'circle-radius': 18, 'circle-color': '#ffe9a8', 'circle-opacity': .55, 'circle-blur': .9, 'circle-pitch-alignment': 'map' } });
  map.addLayer({ id: 'walker', type: 'circle', source: 'walker', paint: { 'circle-radius': 6.5, 'circle-color': '#c89b3c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'map' } });
  const setWalker = p => map.getSource('walker').setData(fc(p ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }] : []));
  function setProgress(p) {
    const g = c => p <= 0 ? ['step', ['line-progress'], 'rgba(0,0,0,0)', 0, 'rgba(0,0,0,0)'] : p >= 1 ? ['interpolate', ['linear'], ['line-progress'], 0, c, 1, c] : ['step', ['line-progress'], c, p, 'rgba(0,0,0,0)'];
    map.setPaintProperty('route', 'line-gradient', g('#c89b3c'));
    map.setPaintProperty('route-glow', 'line-gradient', g('#ffe9a8'));
  }
  function setRoute(gs) { map.getSource('route').setData(fc(gs.map(g => line(g.c)))); }

  // ===== スマホ：下のパネルの高さ =====
  const side = $('#side'), small = () => innerWidth <= 820;
  function layout() {
    const h = small() ? side.getBoundingClientRect().height : 0;
    $('#mapwrap').style.setProperty('--sheet', h + 'px');
    map.setPadding({ top: small() ? 50 : 60, bottom: h + (small() ? 20 : 40), left: 20, right: small() ? 50 : 70 });
  }
  new ResizeObserver(layout).observe(side); addEventListener('resize', layout); layout();
  $('#more').onclick = () => { side.classList.toggle('min'); $('#more').textContent = side.classList.contains('min') ? 'くわしく ▲' : 'とじる ▼'; };

  // ===== 案内（音声・字幕） =====
  let mode = 'voice', cc = false, narKey = null, narT0 = 0, narOff = 0, narEnd = null, narRaf = 0;
  const player = new Audio(); player.preload = 'auto';
  const cap = $('#cap'), capS = cap.querySelector('span');
  const narTime = () => mode === 'voice' ? player.currentTime : narOff + (performance.now() - narT0) / 1000;
  function showCap(t) {
    if (!cc || !t) { cap.classList.remove('on'); return; }
    if (capS.textContent !== t) capS.textContent = t;
    cap.classList.add('on');
  }
  function narTick() {
    if (!narKey) return;
    const n = NAR[narKey], t = narTime(), ln = n.lines.find(l => t >= l.s - .05 && t < l.e + .5);
    showCap(ln && ln.t);
    if (mode === 'cap' && t > n.dur + .8) return narDone();
    narRaf = requestAnimationFrame(narTick);
  }
  function narDone() { const f = narEnd; stopNar(); f && f(); }
  function stopNar() { cancelAnimationFrame(narRaf); narKey = null; narEnd = null; player.pause(); showCap(null); }
  function playNar(key, onEnd) {
    stopNar(); if (!NAR[key]) { onEnd && onEnd(); return; }
    narKey = key; narEnd = onEnd;
    if (mode === 'voice') { player.src = NAR[key].src; player.currentTime = 0; player.play().catch(() => switchMode('cap')); }
    else { narOff = 0; narT0 = performance.now(); }
    narTick();
  }
  player.onended = () => { if (narKey && mode === 'voice') narDone(); };
  function switchMode(m) {
    if (m === mode) return;
    const t = narKey ? narTime() : 0; mode = m;
    if (narKey) {
      if (m === 'voice') { player.src = NAR[narKey].src; player.currentTime = t; player.play().catch(() => { }); }
      else { player.pause(); narOff = t; narT0 = performance.now(); }
    }
    if (m === 'cap') cc = true;
    paintTools();
  }
  function paintTools() {
    $('#b-snd').textContent = mode === 'voice' ? '🔊' : '🔇'; $('#b-snd').classList.toggle('on', mode === 'voice');
    $('#b-cc').classList.toggle('on', cc); $('#b-3d').classList.toggle('on', !flat);
  }
  $('#b-snd').onclick = () => switchMode(mode === 'voice' ? 'cap' : 'voice');
  $('#b-cc').onclick = () => { cc = !cc; paintTools(); if (!cc) showCap(null); };
  function applyFlat() {
    const v = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    v('bld', !flat); v('bld-sh', flat); v('bld-sh-hi', flat); v('canopy-sh', flat);
  }
  $('#b-3d').onclick = () => { flat = !flat; paintTools(); applyFlat(); stopAnim(); map.easeTo({ pitch: PITCH(), bearing: flat ? 0 : -20, duration: 900 }); };
  let photo = false;
  $('#b-ph').onclick = () => {
    photo = !photo; $('#b-ph').classList.toggle('on', photo);
    for (const l of map.getStyle().layers) if (/^ph/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', photo ? 'visible' : 'none');
  };

  // ===== 人物の声（図鑑の音声） =====
  let pAudio = null, pBtn = null;
  function stopP() { if (pAudio) { pAudio.pause(); pAudio = null; } if (pBtn) { pBtn.textContent = '▶ 声で聞く'; pBtn = null; } }
  function playP(btn, id) {
    if (pBtn === btn) { stopP(); return; }
    stopP(); stopNar(); pAudio = new Audio('../audio/p_' + id + '.mp3?v=2'); pAudio.play().catch(() => { });
    pBtn = btn; btn.textContent = '■ とめる'; pAudio.onended = stopP;
  }

  // ===== カード =====
  let cur = -1;
  const visited = new Set((() => { try { return JSON.parse(localStorage.getItem('mz-tour-v') || '[]'); } catch (e) { return []; } })());
  const saveV = () => { try { localStorage.setItem('mz-tour-v', JSON.stringify([...visited])); } catch (e) { } };
  $('#dots').innerHTML = S.map((s, i) => `<button data-i="${i}" title="${esc(s.n)}">${i + 1}</button>`).join('');
  $('#dots').onclick = e => { const b = e.target.closest('button'); if (b) go(+b.dataset.i); };
  const pad = i => String(i + 1).padStart(2, '0');
  function render(i) {
    const s = S[i], leg = LEGS[i], from = i === 0 ? '前橋駅（出発）' : S[i - 1].n;
    const who = s.who.map(id => {
      const p = P[id];
      return `<div class="who" style="--c:${COL[p.g]}"><img src="${face(id)}" alt="${esc(p.name)}" loading="lazy">
      <div><small>${GN[p.g]}｜${esc(p.yr)}</small><h3 class="mincho">${esc(p.name)}</h3><em>${esc(p.catch.replace(/\|/g, ''))}</em>
      <p>${esc(p.body)}</p><div class="bt"><button data-a="${id}">▶ 声で聞く</button><a href="../#${id}">図鑑で見る</a></div></div></div>`;
    }).join('');
    $('#card').innerHTML = `
      <div class="leg">🚶 ${esc(from)} から <b>${km(leg.m)}</b>・徒歩 <b>${tmin(leg.m)}</b>${leg.m > 2000 ? '<span class="far">バス・車がおすすめ</span>' : ''}</div>
      <div class="sp-no">ゆかりの地 ${i + 1} / ${N}</div>
      <h2 class="sp-name mincho">${esc(s.n)}</h2>
      <div class="sp-addr">📍 ${esc(s.addr)}</div>
      <p class="sp-t">${esc(s.t)}</p>
      <div class="acts"><button data-r="1">↻ 案内をもう一度</button><a href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}&travelmode=walking" target="_blank" rel="noopener">Googleマップで道案内</a>${visited.has(i) ? '<button disabled>✓ 行きました</button>' : `<button data-v="1">ここに来た！</button>`}</div>
      ${who}${i === N - 1 ? endCard() : ''}`;
    $('#card').scrollTop = 0;
    $('#card').querySelectorAll('[data-a]').forEach(b => b.onclick = () => playP(b, b.dataset.a));
    $('#card').querySelector('[data-r]').onclick = () => { stopP(); playNar('s' + pad(i), narDoneSpot); };
    const v = $('#card').querySelector('[data-v]');
    if (v) v.onclick = () => { visited.add(i); saveV(); render(i); paint(); };
    $('#hd-sub').textContent = `${i + 1}/${N}　${s.n}`;
    $('#prev').disabled = i === 0; $('#prev').style.opacity = i === 0 ? .4 : 1;
    $('#next').textContent = i === N - 1 ? 'おわりのあいさつ ›' : '次のゆかりの地へ ›';
  }
  function endCard() {
    return `<div style="margin-top:14px;padding:14px;border-radius:14px;background:#f1ead9;font-size:13.5px;line-height:1.8">
      <b class="mincho" style="font-size:16px">おつかれさまでした！</b><br>行ったゆかりの地：<b>${visited.size}</b> / ${N}<br>
      もっと足をのばすなら：${T.far.map(f => `<b>${esc(f.n)}</b>（${f.who.map(w => esc(P[w].name)).join('・')}）`).join('、')}</div>`;
  }
  function paint() {
    marks.forEach((m, j) => { const el = m.getElement(); el.classList.toggle('cur', j === cur); el.classList.toggle('done', visited.has(j) && j !== cur); });
    $('#dots').querySelectorAll('button').forEach((b, j) => { b.className = j === cur ? 'cur' : visited.has(j) ? 'done' : ''; });
  }
  function plate(no, k, n) { $('#pl-no').textContent = no; $('#pl-k').textContent = k; $('#pl-n').textContent = n; $('#plate').classList.remove('hide'); }

  // ===== カメラ演出 =====
  let anim = 0, orbiting = false, token = 0, gps = null;
  const stopAnim = () => { cancelAnimationFrame(anim); anim = 0; orbiting = false; };
  ['dragstart', 'wheel', 'touchstart', 'pitchstart'].forEach(ev => map.on(ev, e => { if (e.originalEvent) orbiting = false; }));
  function orbit() {
    if (reduced || flat) return;
    orbiting = true; let last = performance.now();
    const step = t => {
      if (!orbiting) return;
      const dt = Math.min(.05, (t - last) / 1000); last = t;
      if (!map.isMoving()) map.setBearing(map.getBearing() + 2.4 * dt);
      anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  const ease = x => x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  const walkZoom = m => (m < 400 ? 17.1 : m < 900 ? 16.5 : m < 1500 ? 16 : m < 3000 ? 15.2 : 14.1) + (flat ? .2 : 0);

  function go(i, opt = {}) {
    if (i < 0 || i >= N) return;
    const my = ++token; stopAnim(); stopNar(); stopP();
    cur = i; render(i); paint(); setHalo(i); $('#next').classList.remove('ready');
    try { history.replaceState(null, '', '#' + S[i].id); } catch (e) { }
    const g = LEGS[i]; setRoute([g]); setProgress(0);
    if (opt.instant || reduced || gps) {
      setProgress(1); setWalker(null);
      const b = g.c.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(g.c[0], g.c[0]));
      map.fitBounds(b, { pitch: flat ? 0 : 45, maxZoom: 17, duration: reduced ? 0 : 1200 });
      return arrive(i, my, true);
    }
    plate(i + 1, '向かっています', S[i].n);
    $('#walkinfo').textContent = `🚶 ${km(g.m)}・徒歩${tmin(g.m)}`; $('#walkinfo').style.display = 'block'; $('#skip').style.display = 'block';
    const Z = walkZoom(g.L), D = Math.min(11, Math.max(4.5, 2.5 + g.L / 230)) * 1000;
    const b0 = flat ? 0 : bear(g.c[0], along(g, Math.min(g.L, 160)));
    let bS = b0, t0 = 0, started = false;
    $('#skip').onclick = () => { if (my === token) { stopAnim(); arrive(i, my); } };
    const startWalk = () => {
      if (my !== token || started) return; started = true;
      const step = now => {
        if (my !== token) return;
        if (!t0) t0 = now;
        const u = Math.min(1, (now - t0) / D), p = ease(u), d = p * g.L;
        const head = along(g, d), look = along(g, d + Math.min(260, g.L * .25));
        setProgress(p); setWalker(head);
        if (!flat && dist(head, look) > 5) bS += angDiff(bear(head, look), bS) * .035;
        map.jumpTo({ center: along(g, d + Math.min(90, g.L * .08)), bearing: flat ? 0 : bS, pitch: PITCH(), zoom: Z });
        if (u < 1) anim = requestAnimationFrame(step); else arrive(i, my);
      };
      anim = requestAnimationFrame(step);
    };
    map.easeTo({ center: g.c[0], zoom: Z, pitch: PITCH(), bearing: b0, duration: 1600, essential: true });
    map.once('moveend', () => setTimeout(startWalk, 250));
    setTimeout(startWalk, 2600);
  }
  function arrive(i, my, quiet) {
    if (my !== token) return;
    stopAnim(); setProgress(1); setWalker(null);
    $('#skip').style.display = 'none'; $('#walkinfo').style.display = 'none';
    plate(i + 1, `ゆかりの地 ${i + 1} / ${N}`, S[i].n);
    let begun = false;
    const startNar = () => { if (my !== token || begun) return; begun = true; if (!quiet && !gps) orbit(); playNar('s' + pad(i), narDoneSpot); };
    if (quiet) return startNar();
    map.easeTo({ center: [S[i].lon, S[i].lat], zoom: flat ? 17.6 : 17.4, pitch: flat ? 0 : 62, bearing: flat ? 0 : map.getBearing() + 25, duration: 2200, essential: true });
    map.once('moveend', startNar); setTimeout(startNar, 2600);
  }
  function narDoneSpot() {
    $('#next').classList.add('ready');
    if ($('#auto').checked) setTimeout(() => { if (!narKey && $('#next').classList.contains('ready')) $('#next').click(); }, 1800);
  }
  function finale() {
    const my = ++token; stopAnim(); stopNar(); cur = N; paint(); setHalo(-1);
    plate('終', 'おつかれさまでした', 'ゆかりの地散歩'); $('#next').classList.remove('ready');
    setRoute(LEGS); setProgress(1);
    map.fitBounds(allB, { pitch: flat ? 0 : 40, bearing: flat ? 0 : -15, duration: 3000, essential: true });
    let begun = false; const f = () => { if (my !== token || begun) return; begun = true; orbit(); playNar('end'); };
    map.once('moveend', f); setTimeout(f, 3400);
  }
  $('#prev').onclick = () => go(Math.max(0, cur - 1));
  $('#next').onclick = () => cur >= N - 1 ? finale() : go(cur + 1);
  $('#b-all').onclick = () => { stopAnim(); map.fitBounds(cur >= 0 && cur < 10 ? coreB : allB, { pitch: 0, bearing: 0, duration: 1400 }); };

  // ===== 現在地 =====
  let me = null;
  const msg = (t, ms = 4000) => { const m = $('#gpsmsg'); m.textContent = t; m.style.display = 'block'; clearTimeout(msg.t); if (ms) msg.t = setTimeout(() => m.style.display = 'none', ms); };
  const notified = new Set();
  $('#b-gps').onclick = () => {
    if (gps !== null) { navigator.geolocation.clearWatch(gps); gps = null; $('#b-gps').classList.remove('on'); if (me) { me.remove(); me = null; } msg('現在地の表示をやめました', 2000); return; }
    if (!navigator.geolocation) { msg('この端末では現在地が使えません'); return; }
    $('#b-gps').classList.add('on'); msg('現在地をさがしています…', 0); stopAnim();
    let first = true;
    gps = navigator.geolocation.watchPosition(pos => {
      const ll = [pos.coords.longitude, pos.coords.latitude];
      if (!me) { const el = document.createElement('div'); el.className = 'me'; me = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map); } else me.setLngLat(ll);
      if (first) { first = false; if (dist(ll, [T.start.lon, T.start.lat]) < 12000) map.easeTo({ center: ll, zoom: 17, pitch: flat ? 0 : 45, duration: 1200 }); else msg('いまは前橋の外にいるようです'); }
      const t = Math.max(0, Math.min(N - 1, cur)), d = dist(ll, [S[t].lon, S[t].lat]);
      if (d < 40 && !notified.has(t)) {
        notified.add(t); visited.add(t); saveV(); paint(); msg(`「${S[t].n}」に着きました！`, 6000);
        if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
        if (cur !== t) go(t); else playNar('s' + pad(t), narDoneSpot);
      } else if (!first) msg(`${S[t].n}まで あと${km(d)}`, 0);
    }, err => { msg(err.code === 1 ? '位置情報の許可が必要です（ブラウザの設定から）' : '現在地がわかりませんでした'); $('#b-gps').classList.remove('on'); gps = null; },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  };

  // ===== はじめの画面 =====
  const ids = [...new Set(S.flatMap(s => s.who).concat(T.far.flatMap(f => f.who)))];
  $('#faces').innerHTML = ids.map(id => `<img src="${face(id)}" alt="" style="background:${COL[P[id].g]}">`).join('');
  [...$('#faces').children].forEach((im, k) => setTimeout(() => im.classList.add('on'), 200 + k * 80));
  const core = T.legs.slice(0, 10).reduce((a, l) => a + l.m, 0);
  $('#stats').innerHTML = `<div><b>${N}か所</b>ゆかりの地</div><div><b>${ids.length}人</b>の先人</div><div><b>${km(core)}</b>まちなか</div><div><b>${km(T.total_m)}</b>ぜんぶ</div>`;
  setRoute(LEGS); setProgress(1);
  map.jumpTo({ center: coreB.getCenter(), zoom: 14.6, pitch: 0, bearing: 0 });
  let introSpin = !reduced; (function spin() { if (!introSpin) return; map.setZoom(Math.min(15.4, map.getZoom() + .0004)); requestAnimationFrame(spin); })();
  const startI = S.findIndex(s => '#' + s.id === location.hash);
  function start(m) {
    mode = m; cc = m === 'cap'; paintTools(); introSpin = false;
    $('#intro').classList.add('hide'); setTimeout(() => $('#intro').remove(), 800);
    if (startI >= 0) return go(startI);
    const my = ++token;
    plate('序', 'はじまり', '前橋駅から');
    map.flyTo({ center: [T.start.lon, T.start.lat], zoom: 17, pitch: PITCH() ? 58 : 0, bearing: flat ? 0 : -28, duration: reduced ? 0 : 9000, curve: 1.1, essential: true });
    playNar('intro', () => { if (my === token) go(0); });
  }
  $('#m-voice').onclick = () => start('voice');
  $('#m-cap').onclick = () => start('cap');
  paintTools(); applyFlat();
  window.__tour = { go, finale, map, LEGS, get cur() { return cur; }, playNar, NAR, setFlat: v => { flat = v; paintTools(); applyFlat(); } };
})();
