// 前橋ゆかりの地散歩（案内人まゆ吉・本物そっくりの2D地図）
(async () => {
  const COL = { bu: '#a2412c', ma: '#0f6e67', it: '#b0841c', sh: '#3c58a3' };
  const GN = { bu: '武士と藩', ma: 'まちと国', it: '糸と土', sh: '詩と言葉' };
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const km = m => m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m / 10) * 10 + 'm';
  const tmin = m => { const x = Math.max(1, Math.round(m / 75)); return x >= 60 ? Math.floor(x / 60) + '時間' + (x % 60 ? x % 60 + '分' : '') : x + '分'; };
  const face = id => '../img/' + id + '.webp';
  const ic = (id, cls = 'ic') => `<svg class="${cls}"><use href="#${id}"/></svg>`;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三'];
  const [T, PEOPLE, NAR, GSVG] = await Promise.all([
    fetch('tour.json?v=2').then(r => r.json()), fetch('people.json?v=1').then(r => r.json()),
    fetch('nar.json?v=2').then(r => r.json()), fetch('guide.svg?v=1').then(r => r.text())]);
  const P = Object.fromEntries(PEOPLE.map(p => [p.id, p]));
  const S = T.spots, N = S.length;

  // ===== 案内人まゆ吉 =====
  $('#medal').innerHTML = GSVG; $('#medal2').innerHTML = GSVG;
  const G = $('#medal svg'), mouthC = G.querySelector('.g-mouth-c'), mouthO = G.querySelector('.g-mouth-o'), eyes = G.querySelector('.g-eyes');
  eyes.style.transformOrigin = '120px 119px'; eyes.style.transition = 'transform .08s';
  (function blink() { eyes.style.transform = 'scaleY(.1)'; setTimeout(() => eyes.style.transform = '', 120); setTimeout(blink, 2600 + Math.random() * 3200); })();
  let talking = false, mouthT = 0;
  function setTalk(on) {
    talking = on; $('#medal').classList.toggle('talk', on); $('#g-state').classList.toggle('on', on);
    if (!on) { mouthC.setAttribute('opacity', 1); mouthO.setAttribute('opacity', 0); }
  }
  function mouthTick(now) {
    if (talking && now > mouthT) {
      const open = mouthO.getAttribute('opacity') !== '1' && Math.random() > .18;
      mouthO.setAttribute('opacity', open ? 1 : 0); mouthC.setAttribute('opacity', open ? 0 : 1);
      mouthT = now + 70 + Math.random() * 110;
    }
    requestAnimationFrame(mouthTick);
  }
  requestAnimationFrame(mouthTick);
  const say = $('#say');
  function speak(html, state) {
    if (say.innerHTML === html) return;
    say.classList.add('dim');
    setTimeout(() => { say.innerHTML = html; say.classList.remove('dim'); }, 140);
    if (state) $('#g-st').textContent = state;
  }

  // ===== 距離と向き =====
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
    center: [T.start.lon, T.start.lat], zoom: 14.6, attributionControl: { compact: true },
    canvasContextAttributes: { antialias: true, preserveDrawingBuffer: /[?&]shot/.test(location.search) }
  });
  window.__map = map;
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');
  const loaded = new Promise(r => map.on('load', r));
  map.on('error', e => console.warn('map', e.error && e.error.message));
  const allC = LEGS.flatMap(g => g.c);
  const allB = allC.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(allC[0], allC[0]));
  const coreB = LEGS.slice(0, 10).flatMap(g => g.c).reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(allC[0], allC[0]));
  let flat = true;
  const PITCH = () => flat ? 0 : 60;
  map.on('zoom', () => $('#map').classList.toggle('zoomed', map.getZoom() >= 15.3));
  map.on('rotate', () => { $('#compass').style.transform = `rotate(${-map.getBearing()}deg)`; });
  $('#z-in').onclick = () => map.zoomIn(); $('#z-out').onclick = () => map.zoomOut();
  const small = () => innerWidth <= 640;
  const pad = () => small() ? { top: 54, bottom: 40, left: 24, right: 52 } : { top: 70, bottom: 60, left: 40, right: 70 };

  // ===== マーカー =====
  const style = document.createElement('style');
  style.textContent = `.mk{width:54px;height:76px;cursor:pointer}
  .mk .face{position:absolute;left:3px;top:0;width:48px;height:48px;border-radius:50%;border:3px solid #fff;background:var(--c);box-shadow:0 6px 16px rgba(20,48,43,.35);transition:transform .35s}
  .mk .face img{width:100%;height:100%;object-fit:cover;display:block;border-radius:50%}
  .mk .stem{position:absolute;left:26px;top:47px;width:2px;height:22px;background:linear-gradient(#fff,rgba(255,255,255,.4))}
  .mk .dot{position:absolute;left:21px;top:66px;width:12px;height:8px;border-radius:50%;background:rgba(20,48,43,.35);filter:blur(1px)}
  .mk i{position:absolute;right:-2px;top:-4px;min-width:21px;height:21px;border-radius:11px;background:#14302b;color:#fff;font-style:normal;font-size:11px;font-weight:800;display:grid;place-items:center;border:2px solid #fff}
  .mk .nm{position:absolute;left:50%;top:76px;transform:translateX(-50%);white-space:nowrap;font-size:12px;font-weight:700;background:rgba(251,247,238,.95);padding:3px 9px;border-radius:999px;box-shadow:0 2px 8px rgba(0,0,0,.15);display:none;font-family:var(--mincho)}
  .zoomed .mk .nm,.mk.cur .nm{display:block}
  .mk.cur{z-index:3}
  .mk.cur .face{transform:scale(1.32) translateY(-6px);border-color:#e8c97a;box-shadow:0 0 0 5px rgba(200,155,60,.45),0 10px 26px rgba(20,48,43,.45)}
  .mk.cur .face::after{content:"";position:absolute;inset:-3px;border-radius:50%;border:3px solid #e8c97a;animation:pulse 2s ease-out infinite}
  .mk.cur i{background:#c89b3c}
  .mk.cur .nm{top:84px;background:#14302b;color:#fff}
  .mk.done .face{filter:saturate(.75)}
  @keyframes pulse{from{opacity:.9;transform:scale(1)}to{opacity:0;transform:scale(1.7)}}
  .mk.far .face{width:38px;height:38px;left:8px;top:10px}
  .st{background:#a2412c;color:#fff;font-weight:800;font-size:12px;border-radius:999px;padding:6px 11px;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.3);white-space:nowrap;font-family:var(--mincho)}
  .me{width:18px;height:18px;border-radius:50%;background:#2f7de1;border:3px solid #fff;box-shadow:0 0 0 6px rgba(47,125,225,.25)}`;
  document.head.appendChild(style);
  const allMarks = [];
  function hideFar() {
    if (map.getPitch() < 20) { for (const m of allMarks) { const el = m.getElement(); if (el._ok !== true) { el._ok = true; el.style.visibility = ''; } } return; }
    const cam = map.getCenter(), b = map.getBearing() * rad, dx = Math.sin(b), dy = Math.cos(b);
    const depth = ll => ((ll.lng - cam.lng) * rad * Math.cos(cam.lat * rad) * R) * dx + ((ll.lat - cam.lat) * rad * R) * dy;
    const c = map.getCanvas(), maxD = depth(map.unproject([c.clientWidth / 2, 8])) + 80, minD = depth(map.unproject([c.clientWidth / 2, c.clientHeight - 2])) - 150;
    for (const m of allMarks) { const d = depth(m.getLngLat()), ok = d > minD && d < maxD, el = m.getElement(); if (el._ok !== ok) { el._ok = ok; el.style.visibility = ok ? '' : 'hidden'; } }
  }
  map.on('move', hideFar);
  const marks = S.map((s, i) => {
    const p = P[s.who[0]], el = document.createElement('div');
    el.className = 'mk'; el.style.setProperty('--c', COL[p.g]);
    el.innerHTML = `<div class="dot"></div><div class="stem"></div><div class="face"><img src="${face(p.id)}" alt=""></div><i>${i + 1}</i><div class="nm">${esc(s.n.replace(/（.*?）/, ''))}</div>`;
    el.onclick = e => { e.stopPropagation(); go(i); };
    return new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 4] }).setLngLat([s.lon, s.lat]).addTo(map);
  });
  allMarks.push(...marks);
  T.far.forEach(f => {
    const p = P[f.who[0]], el = document.createElement('div');
    el.className = 'mk far'; el.style.setProperty('--c', COL[p.g]);
    el.innerHTML = `<div class="dot"></div><div class="stem"></div><div class="face"><img src="${face(p.id)}" alt=""></div>`;
    allMarks.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([f.lon, f.lat])
      .setPopup(new maplibregl.Popup({ offset: 60, closeButton: false }).setHTML(`<b>${esc(f.n)}</b><br>${f.who.map(w => esc(P[w].name)).join('・')}<br><small>${esc(f.note)}</small>`)).addTo(map));
  });
  const stEl = document.createElement('div'); stEl.className = 'st'; stEl.textContent = '出発 前橋駅';
  allMarks.push(new maplibregl.Marker({ element: stEl }).setLngLat([T.start.lon, T.start.lat]).addTo(map));

  await loaded; hideFar();
  const foldAttr = () => document.querySelectorAll('.maplibregl-ctrl-attrib').forEach(a => { a.classList.remove('maplibregl-compact-show'); a.removeAttribute('open'); });
  foldAttr(); setTimeout(foldAttr, 800);
  map.setPadding(pad()); addEventListener('resize', () => map.setPadding(pad()));
  const fc = f => ({ type: 'FeatureCollection', features: f });
  const line = c => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } });
  map.getSource('route-all').setData(fc(LEGS.map(g => line(g.c))));
  map.addSource('halo', { type: 'geojson', data: fc([]) });
  const mpx = r => ['interpolate', ['exponential', 2], ['zoom'], 12, r * 4096 / 63000, 20, r * 1048576 / 63000];
  map.addLayer({ id: 'halo-fill', type: 'circle', source: 'halo', paint: { 'circle-radius': mpx(70), 'circle-color': '#e8c97a', 'circle-opacity': .22, 'circle-blur': .5, 'circle-pitch-alignment': 'map' } }, 'route-all-glow');
  map.addLayer({ id: 'halo-ring', type: 'circle', source: 'halo', paint: { 'circle-radius': mpx(70), 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#c89b3c', 'circle-stroke-width': 2.5, 'circle-stroke-opacity': .85, 'circle-pitch-alignment': 'map' } }, 'route-all-glow');
  const setHalo = i => map.getSource('halo').setData(fc(i >= 0 && i < N ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [S[i].lon, S[i].lat] } }] : []));
  map.addSource('walker', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'walker-glow', type: 'circle', source: 'walker', paint: { 'circle-radius': 18, 'circle-color': '#ffe9a8', 'circle-opacity': .6, 'circle-blur': .9, 'circle-pitch-alignment': 'map' } });
  map.addLayer({ id: 'walker', type: 'circle', source: 'walker', paint: { 'circle-radius': 6.5, 'circle-color': '#c89b3c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'map' } });
  const setWalker = p => map.getSource('walker').setData(fc(p ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }] : []));
  function setProgress(p) {
    const g = c => p <= 0 ? ['step', ['line-progress'], 'rgba(0,0,0,0)', 0, 'rgba(0,0,0,0)'] : p >= 1 ? ['interpolate', ['linear'], ['line-progress'], 0, c, 1, c] : ['step', ['line-progress'], c, p, 'rgba(0,0,0,0)'];
    map.setPaintProperty('route', 'line-gradient', g('#c89b3c')); map.setPaintProperty('route-glow', 'line-gradient', g('#fff3c8'));
  }
  const setRoute = gs => map.getSource('route').setData(fc(gs.map(g => line(g.c))));

  // ===== 音（案内の声・BGM） =====
  let mode = 'voice', cc = true, bgmOn = false, narKey = null, narT0 = 0, narOff = 0, narEnd = null, narRaf = 0, paused = false;
  const player = new Audio(); player.preload = 'auto';
  const bgm = new Audio('audio/bgm.mp3?v=1'); bgm.loop = true; bgm.preload = 'none';
  let actx = null, bgmGain = null;
  function audioInit() {
    if (actx) { actx.resume && actx.resume(); return; }
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      const src = actx.createMediaElementSource(bgm); bgmGain = actx.createGain(); bgmGain.gain.value = 0;
      src.connect(bgmGain).connect(actx.destination);
    } catch (e) { actx = null; }
  }
  function bgmLevel() {
    const target = !bgmOn ? 0 : (narKey && !paused && mode === 'voice') ? .07 : .26;
    if (bgmGain) bgmGain.gain.setTargetAtTime(target, actx.currentTime, .35); else bgm.volume = target;
    if (bgmOn && bgm.paused) bgm.play().catch(() => { });
    if (!bgmOn && !bgm.paused) setTimeout(() => { if (!bgmOn) bgm.pause(); }, 900);
  }
  const narTime = () => mode === 'voice' ? player.currentTime : narOff + (paused ? 0 : (performance.now() - narT0) / 1000);
  function narTick() {
    if (!narKey) return;
    const n = NAR[narKey], t = narTime(), ln = n.lines.find(l => t >= l.s - .05 && t < l.e + .45);
    setTalk(!!ln && !paused && t < (ln ? ln.e : 0));
    if (ln) speak(cc ? esc(ln.t) : '<span class="hint">（字幕はオフです。「字幕」で表示できます）</span>');
    $('#prog').style.width = Math.min(100, t / n.dur * 100) + '%';
    if (mode === 'cap' && !paused && t > n.dur + .8) return narDone();
    narRaf = requestAnimationFrame(narTick);
  }
  function narDone() { const f = narEnd; stopNar(); f && f(); }
  function stopNar() { cancelAnimationFrame(narRaf); narKey = null; narEnd = null; paused = false; player.pause(); setTalk(false); playIcon(); bgmLevel(); }
  function playNar(key, onEnd, state) {
    stopNar(); if (!NAR[key]) { onEnd && onEnd(); return; }
    narKey = key; narEnd = onEnd; paused = false; $('#prog').style.width = '0';
    if (mode === 'voice') { player.src = NAR[key].src; player.currentTime = 0; player.play().catch(() => switchMode('cap')); }
    else { narOff = 0; narT0 = performance.now(); }
    if (state) $('#g-st').textContent = state;
    playIcon(); bgmLevel(); narTick();
  }
  player.onended = () => { if (narKey && mode === 'voice') narDone(); };
  function pauseNar(p) {
    if (!narKey) return;
    if (p) { if (mode === 'voice') player.pause(); else narOff = narTime(); paused = true; }
    else { if (mode === 'voice') player.play().catch(() => { }); else narT0 = performance.now(); paused = false; }
    playIcon(); bgmLevel();
  }
  function playIcon() {
    const playing = narKey && !paused;
    $('#c-play').innerHTML = ic(playing ? 'i-pause' : 'i-play');
    $('#c-play-l').textContent = playing ? '一時停止' : (narKey ? '続きから' : '案内');
  }
  function switchMode(m) {
    if (m === mode) return;
    const t = narKey ? narTime() : 0; mode = m;
    if (narKey) {
      if (m === 'voice') { player.src = NAR[narKey].src; player.currentTime = t; if (!paused) player.play().catch(() => { }); }
      else { player.pause(); narOff = t; narT0 = performance.now(); }
    }
    if (m === 'cap') cc = true;
    paintTools(); bgmLevel();
  }
  function paintTools() {
    const tv = $('#t-voice'); tv.classList.toggle('on', mode === 'voice'); tv.querySelector('use').setAttribute('href', mode === 'voice' ? '#i-voice' : '#i-mute');
    $('#t-cc').classList.toggle('on', cc); $('#t-bgm').classList.toggle('on', bgmOn);
    $('#t-3d').classList.toggle('on', !flat); $('#t-photo').classList.toggle('on', photo); $('#t-gps').classList.toggle('on', gps !== null);
  }
  $('#t-voice').onclick = () => { audioInit(); switchMode(mode === 'voice' ? 'cap' : 'voice'); };
  $('#t-cc').onclick = () => { cc = !cc; paintTools(); };
  $('#t-bgm').onclick = () => { audioInit(); bgmOn = !bgmOn; try { localStorage.setItem('mz-bgm', bgmOn ? '1' : '0'); } catch (e) { } paintTools(); bgmLevel(); };
  $('#c-play').onclick = () => {
    audioInit();
    if (narKey) return pauseNar(!paused);
    if (cur >= 0 && cur < N) playNar('s' + pad2(cur), narDoneSpot, 'ご案内中'); else if (cur < 0) startTour(); else playNar('end', null, 'おわりのあいさつ');
  };

  // ===== 見た目の切り替え =====
  let photo = false, gps = null;
  function applyFlat() {
    const v = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    v('bld', !flat); v('bld-sh', flat); v('bld-sh-hi', flat); v('canopy-sh', flat);
  }
  $('#t-3d').onclick = () => { flat = !flat; paintTools(); applyFlat(); stopAnim(); map.easeTo({ pitch: PITCH(), bearing: flat ? 0 : -20, duration: 900 }); };
  $('#t-photo').onclick = () => { photo = !photo; paintTools(); for (const l of map.getStyle().layers) if (/^ph/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', photo ? 'visible' : 'none'); };
  $('#t-all').onclick = () => { stopAnim(); map.fitBounds(cur >= 0 && cur < 10 ? coreB : allB, { pitch: 0, bearing: 0, duration: 1400, padding: pad() }); };

  // ===== 路線図 =====
  const pad2 = i => String(i + 1).padStart(2, '0');
  const visited = new Set((() => { try { return JSON.parse(localStorage.getItem('mz-tour-v') || '[]'); } catch (e) { return []; } })());
  const saveV = () => { try { localStorage.setItem('mz-tour-v', JSON.stringify([...visited])); } catch (e) { } };
  $('#stops').insertAdjacentHTML('beforeend', S.map((s, i) => {
    const p = P[s.who[0]];
    return `<button class="stop" data-i="${i}" style="--c:${COL[p.g]}" title="${esc(s.n)}"><span class="ring"><img src="${face(p.id)}" alt="" loading="lazy"><i>${i + 1}</i></span><span>${esc(s.n.replace(/（.*?）/, '').replace(/・/g, '・<wbr>'))}</span></button>`;
  }).join(''));
  $('#stops').onclick = e => { const b = e.target.closest('.stop'); if (b) { audioInit(); go(+b.dataset.i); } };
  $('#line-sub').textContent = `まちなか（1〜10）${km(LEGS.slice(0, 10).reduce((a, g) => a + g.m, 0))}・ぜんぶで${km(T.total_m)}`;

  // ===== くわしい説明 =====
  let cur = -1;
  let pAudio = null, pBtn = null;
  function stopP() { if (pAudio) { pAudio.pause(); pAudio = null; } if (pBtn) { pBtn.innerHTML = ic('i-play') + '声で聞く'; pBtn = null; } }
  function playP(btn, id) {
    if (pBtn === btn) { stopP(); return; }
    stopP(); stopNar(); pAudio = new Audio('../audio/p_' + id + '.mp3?v=2'); pAudio.play().catch(() => { });
    pBtn = btn; btn.innerHTML = ic('i-pause') + 'とめる'; pAudio.onended = stopP;
  }
  function render(i) {
    const s = S[i], leg = LEGS[i], from = i === 0 ? '前橋駅' : S[i - 1].n.replace(/（.*?）/, '');
    const people = s.who.map(id => {
      const p = P[id];
      return `<article class="card person" style="--c:${COL[p.g]}"><img class="pf" src="${face(id)}" alt="${esc(p.name)}" loading="lazy">
      <div><small>${GN[p.g]}｜${esc(p.yr)}</small><h3>${esc(p.name)}</h3><em>${esc(p.catch.replace(/\|/g, ''))}</em>
      <p>${esc(p.body)}</p><div class="acts"><button class="btn play" data-a="${id}">${ic('i-play')}声で聞く</button><a class="btn" href="../#${id}">${ic('i-book')}図鑑で見る</a></div></div></article>`;
    }).join('');
    $('#detail').innerHTML = `<article class="card spot">
      <div class="hd"><div class="num">${KANJI[i]}</div><div><small class="k">ゆかりの地 ${i + 1} / ${N}</small><h2>${esc(s.n)}</h2><div class="addr">${ic('i-pin')}${esc(s.addr)}</div></div></div>
      <div class="leg">${ic('i-walk')}${esc(from)}から <b>${km(leg.m)}</b>・徒歩 <b>${tmin(leg.m)}</b>${leg.m > 2000 ? '<span class="far">　バス・車がおすすめ</span>' : ''}</div>
      <p class="t">${esc(s.t)}</p>
      <div class="acts"><button class="btn gold" data-r="1">${ic('i-replay')}まゆ吉の案内をもう一度</button><a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}&travelmode=walking" target="_blank" rel="noopener">${ic('i-route')}Googleマップで道案内</a>${visited.has(i) ? `<span class="btn done">${ic('i-check')}行きました</span>` : `<button class="btn" data-v="1">${ic('i-check')}ここに来た！</button>`}</div>
      ${i === N - 1 ? endCard() : ''}</article><div class="people">${people}</div>`;
    $('#detail').querySelectorAll('[data-a]').forEach(b => b.onclick = () => playP(b, b.dataset.a));
    $('#detail').querySelector('[data-r]').onclick = () => { audioInit(); stopP(); playNar('s' + pad2(i), narDoneSpot, 'ご案内中'); };
    const v = $('#detail').querySelector('[data-v]');
    if (v) v.onclick = () => { visited.add(i); saveV(); render(i); paint(); };
    $('#c-prev').disabled = i <= 0;
    $('#nc-n').textContent = `${i + 1}. ${s.n}`; $('#nc-t').textContent = s.t;
    $('#nc-f').innerHTML = s.who.map(id => `<span style="--c:${COL[P[id].g]}"><img src="${face(id)}" alt="">${esc(P[id].name)}</span>`).join('');
  }
  function endCard() {
    return `<div style="margin-top:18px;padding:14px 16px;border-radius:12px;background:#f1ead9;font-size:13.5px;line-height:1.85">
      <b class="mincho" style="font-size:16px">おつかれさまでした！</b>　行ったゆかりの地：<b>${visited.size}</b> / ${N}<br>
      もっと足をのばすなら：${T.far.map(f => `<b>${esc(f.n)}</b>（${f.who.map(w => esc(P[w].name)).join('・')}）`).join('、')}</div>`;
  }
  function paint() {
    marks.forEach((m, j) => { const el = m.getElement(); el.classList.toggle('cur', j === cur); el.classList.toggle('done', visited.has(j) && j !== cur); });
    document.querySelectorAll('.stop').forEach((b, j) => { b.classList.toggle('cur', j === cur); b.classList.toggle('done', visited.has(j) || j < cur); });
    const st = document.querySelectorAll('.stop');
    if (cur >= 0 && st[Math.min(cur, N - 1)]) {
      const b = st[Math.min(cur, N - 1)], first = st[0];
      $('#rail').style.width = (b.offsetLeft + b.offsetWidth / 2 - first.offsetLeft - first.offsetWidth / 2) + 'px';
      $('#rail').style.left = (first.offsetLeft + first.offsetWidth / 2) + 'px';
      const box = $('#stops'); box.scrollTo({ left: b.offsetLeft - box.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' });
    }
  }
  function nowChip(no, k, n) { $('#now-no').textContent = no; $('#now-k').textContent = k; $('#now-n').textContent = n; $('#now').classList.remove('hide'); }

  // ===== カメラの演出 =====
  let anim = 0, orbiting = false, token = 0;
  const stopAnim = () => { cancelAnimationFrame(anim); anim = 0; orbiting = false; };
  ['dragstart', 'wheel', 'touchstart', 'pitchstart'].forEach(ev => map.on(ev, e => { if (e.originalEvent) orbiting = false; }));
  function orbit() {
    if (reduced || flat) return;
    orbiting = true; let last = performance.now();
    const step = t => { if (!orbiting) return; const dt = Math.min(.05, (t - last) / 1000); last = t; if (!map.isMoving()) map.setBearing(map.getBearing() + 2.4 * dt); anim = requestAnimationFrame(step); };
    anim = requestAnimationFrame(step);
  }
  const ease = x => x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  const walkZoom = m => (m < 400 ? 17.1 : m < 900 ? 16.5 : m < 1500 ? 16 : m < 3000 ? 15.2 : 14.1) + (flat ? .2 : 0);

  function go(i, opt = {}) {
    if (i < 0 || i >= N) return;
    const my = ++token; stopAnim(); stopNar(); stopP();
    cur = i; render(i); paint(); setHalo(i); $('#c-next').classList.remove('ready');
    try { history.replaceState(null, '', '#' + S[i].id); } catch (e) { }
    const g = LEGS[i]; setRoute([g]); setProgress(0);
    if (opt.instant || reduced || gps !== null) {
      setProgress(1); setWalker(null);
      const b = g.c.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(g.c[0], g.c[0]));
      map.fitBounds(b, { pitch: flat ? 0 : 45, maxZoom: 17.5, duration: reduced ? 0 : 1200 });
      return arrive(i, my, true);
    }
    nowChip(i + 1, '向かっています', S[i].n);
    speak(`<span class="hint">${esc(i === 0 ? '前橋駅' : S[i - 1].n)} から、${esc(S[i].n)} へ。歩いて${tmin(g.m)}ほどです。</span>`, '移動中');
    $('#walk-t').textContent = `${km(g.m)}・徒歩${tmin(g.m)}`; $('#walk').classList.add('on');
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
        map.jumpTo({ center: along(g, d + (flat ? 0 : Math.min(90, g.L * .08))), bearing: flat ? 0 : bS, pitch: PITCH(), zoom: Z });
        if (u < 1) anim = requestAnimationFrame(step); else arrive(i, my);
      };
      anim = requestAnimationFrame(step);
    };
    map.easeTo({ center: g.c[0], zoom: Z, pitch: PITCH(), bearing: b0, duration: 1600, essential: true });
    map.once('moveend', () => setTimeout(startWalk, 250)); setTimeout(startWalk, 2600);
  }
  function arrive(i, my, quiet) {
    if (my !== token) return;
    stopAnim(); setProgress(1); setWalker(null); $('#walk').classList.remove('on');
    nowChip(i + 1, `ゆかりの地 ${i + 1} / ${N}`, S[i].n);
    let begun = false;
    const startNar = () => { if (my !== token || begun) return; begun = true; if (!quiet && gps === null) orbit(); playNar('s' + pad2(i), narDoneSpot, 'ご案内中'); };
    if (quiet) return startNar();
    map.easeTo({ center: [S[i].lon, S[i].lat], zoom: flat ? 17.6 : 17.4, pitch: flat ? 0 : 62, bearing: flat ? 0 : map.getBearing() + 25, duration: 2200, essential: true });
    map.once('moveend', startNar); setTimeout(startNar, 2600);
  }
  function narDoneSpot() {
    $('#c-next').classList.add('ready');
    speak(cur < N - 1 ? `<span class="hint">次は「${esc(S[cur + 1].n)}」です。準備ができたら <b>つぎ ›</b> を押してください。</span>` : '<span class="hint">これで、すべてのゆかりの地をまわりました。<b>つぎ ›</b> で、おわりのあいさつです。</span>', 'ひと休み');
    if ($('#auto').checked) setTimeout(() => { if (!narKey && $('#c-next').classList.contains('ready')) $('#c-next').click(); }, 2200);
  }
  function finale() {
    const my = ++token; stopAnim(); stopNar(); cur = N; paint(); setHalo(-1);
    nowChip('終', 'おつかれさまでした', 'ゆかりの地散歩'); $('#c-next').classList.remove('ready');
    setRoute(LEGS); setProgress(1);
    map.fitBounds(allB, { pitch: flat ? 0 : 40, bearing: flat ? 0 : -15, duration: 3000, essential: true });
    let begun = false; const f = () => { if (my !== token || begun) return; begun = true; orbit(); playNar('end', () => speak('<span class="hint">ありがとうございました。また前橋の街で会いましょう。</span>', 'またね'), 'おわりのあいさつ'); };
    map.once('moveend', f); setTimeout(f, 3400);
  }
  $('#c-prev').onclick = () => { audioInit(); go(Math.max(0, cur - 1)); };
  $('#c-next').onclick = () => { audioInit(); if (cur < 0) return startTour(); cur >= N - 1 ? finale() : go(cur + 1); };

  // ===== 現在地 =====
  let me = null; const notified = new Set();
  $('#t-gps').onclick = () => {
    if (gps !== null) { navigator.geolocation.clearWatch(gps); gps = null; paintTools(); if (me) { me.remove(); me = null; } speak('<span class="hint">現在地の表示をやめました。</span>'); return; }
    if (!navigator.geolocation) { speak('<span class="hint">この端末では現在地が使えません。</span>'); return; }
    stopAnim(); speak('<span class="hint">現在地をさがしています…</span>', '現在地');
    let first = true;
    gps = navigator.geolocation.watchPosition(pos => {
      const ll = [pos.coords.longitude, pos.coords.latitude];
      if (!me) { const el = document.createElement('div'); el.className = 'me'; me = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map); } else me.setLngLat(ll);
      if (first) { first = false; if (dist(ll, [T.start.lon, T.start.lat]) < 12000) map.easeTo({ center: ll, zoom: 17, pitch: flat ? 0 : 45, duration: 1200 }); else speak('<span class="hint">いまは前橋の外にいるようです。</span>'); }
      const t = Math.max(0, Math.min(N - 1, cur)), d = dist(ll, [S[t].lon, S[t].lat]);
      if (d < 40 && !notified.has(t)) {
        notified.add(t); visited.add(t); saveV(); paint();
        if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
        if (cur !== t) go(t); else playNar('s' + pad2(t), narDoneSpot, '到着！');
      } else if (!narKey) speak(`<span class="hint">「${esc(S[t].n)}」まで、あと <b>${km(d)}</b> です。</span>`, '現在地');
    }, err => { speak(`<span class="hint">${err.code === 1 ? '位置情報の許可が必要です（ブラウザの設定から）。' : '現在地がわかりませんでした。'}</span>`); gps = null; paintTools(); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    paintTools();
  };

  // ===== はじめの画面 =====
  const ids = [...new Set(S.flatMap(s => s.who).concat(T.far.flatMap(f => f.who)))];
  $('#faces').innerHTML = ids.map(id => `<img src="${face(id)}" alt="" style="background:${COL[P[id].g]}">`).join('');
  [...$('#faces').children].forEach((im, k) => setTimeout(() => im.classList.add('on'), 300 + k * 70));
  $('#stats').innerHTML = `<div><b>${N}か所</b>ゆかりの地</div><div><b>${ids.length}人</b>の先人</div><div><b>${km(LEGS.slice(0, 10).reduce((a, g) => a + g.m, 0))}</b>まちなか</div><div><b>${km(T.total_m)}</b>ぜんぶ</div>`;
  setRoute(LEGS); setProgress(1);
  map.jumpTo({ center: coreB.getCenter(), zoom: 14.6, pitch: 0, bearing: 0 });
  const startI = S.findIndex(s => '#' + s.id === location.hash);
  function startTour() {
    const my = ++token; stopAnim();
    nowChip('序', 'はじまり', '前橋駅から'); setRoute(LEGS); setProgress(1);
    map.flyTo({ center: [T.start.lon, T.start.lat], zoom: 17, pitch: PITCH() ? 58 : 0, bearing: flat ? 0 : -28, duration: reduced ? 0 : 8000, curve: 1.1, essential: true });
    playNar('intro', () => { if (my === token) go(0); }, 'ごあいさつ');
  }
  function start(m) {
    audioInit();
    mode = m; cc = true;
    let pref = null; try { pref = localStorage.getItem('mz-bgm'); } catch (e) { }
    bgmOn = pref ? pref === '1' : m === 'voice';
    paintTools(); applyFlat(); bgmLevel();
    $('#intro').classList.add('hide'); setTimeout(() => $('#intro').remove(), 800);
    if (startI >= 0) return go(startI);
    startTour();
  }
  $('#m-voice').onclick = () => start('voice');
  $('#m-cap').onclick = () => start('cap');
  paintTools(); applyFlat(); playIcon(); $('#c-prev').disabled = true;
  window.__tour = { go, finale, map, LEGS, get cur() { return cur; }, playNar, NAR, setFlat: v => { flat = v; paintTools(); applyFlat(); } };
})();
