// 前橋ゆかりの地さんぽ（2Dツアー）
(async () => {
  const COL = { bu: '#a2412c', ma: '#0f6e67', it: '#b0841c', sh: '#3c58a3' };
  const GN = { bu: '武士と藩', ma: 'まちと国', it: '糸と土', sh: '詩と言葉' };
  const [T, PEOPLE] = await Promise.all([fetch('tour.json?v=1').then(r => r.json()), fetch('people.json?v=1').then(r => r.json())]);
  const P = Object.fromEntries(PEOPLE.map(p => [p.id, p]));
  const S = T.spots, N = S.length;
  const $ = s => document.querySelector(s);
  const km = m => m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m / 10) * 10 + 'm';
  const tmin = m => { const x = Math.round(m / 75); return x >= 60 ? Math.floor(x / 60) + '時間' + (x % 60 ? x % 60 + '分' : '') : x + '分'; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const face = id => '../img/' + id + '.webp';

  // ===== 地図 =====
  const map = L.map('map', { zoomControl: false, attributionControl: true, minZoom: 11, maxZoom: 18 });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  const att = '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>｜道：© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  const pale = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', { maxZoom: 18, maxNativeZoom: 18, attribution: att });
  const photo = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg', { maxZoom: 18, maxNativeZoom: 18, attribution: att });
  pale.addTo(map);
  map.attributionControl.setPrefix('');
  let isPhoto = false;
  $('#b-layer').onclick = () => {
    isPhoto = !isPhoto;
    map.removeLayer(isPhoto ? pale : photo); (isPhoto ? photo : pale).addTo(map);
    $('#b-layer').classList.toggle('on', isPhoto);
  };

  // ルート：全体はうすく、いまの区間はこく
  const all = [];
  T.legs.forEach(l => {
    L.polyline(l.pts, { color: '#fff', weight: 7, opacity: .7 }).addTo(map);
    all.push(L.polyline(l.pts, { color: '#1f7a6d', weight: 4, opacity: .45, dashArray: '2 8', lineCap: 'round' }).addTo(map));
  });
  const curGlow = L.polyline([], { color: '#fff', weight: 11, opacity: .9 }).addTo(map);
  const curLine = L.polyline([], { color: '#c89b3c', weight: 6, opacity: 1, lineCap: 'round' }).addTo(map);

  // 出発点
  L.marker([T.start.lat, T.start.lon], { icon: L.divIcon({ className: '', html: '<div class="mk start"><span>出発 前橋駅</span></div>', iconSize: [90, 28], iconAnchor: [45, 14] }) }).addTo(map);

  // ゆかりの地のマーカー
  const marks = S.map((s, i) => {
    const p = P[s.who[0]];
    const el = L.divIcon({ className: '', iconSize: [46, 46], iconAnchor: [23, 23], html: `<div class="mk" id="mk${i}" style="--c:${COL[p.g]}"><img src="${face(p.id)}" alt=""><i>${i + 1}</i></div>` });
    const m = L.marker([s.lat, s.lon], { icon: el, title: s.n, riseOnHover: true }).addTo(map);
    m.on('click', () => go(i));
    return m;
  });
  // 少し遠いゆかりの地
  T.far.forEach(f => {
    const p = P[f.who[0]];
    L.marker([f.lat, f.lon], { icon: L.divIcon({ className: '', iconSize: [36, 36], iconAnchor: [18, 18], html: `<div class="mk" style="--c:${COL[p.g]};width:36px;height:36px;opacity:.85"><img src="${face(p.id)}" alt="" style="width:36px;height:36px"></div>` }) })
      .bindPopup(`<b>${esc(f.n)}</b><br>${f.who.map(w => esc(P[w].name)).join('・')}<br><small>${esc(f.note)}</small>`).addTo(map);
  });

  const allBounds = L.latLngBounds(T.legs.flatMap(l => l.pts));
  const fitAll = () => map.fitBounds(allBounds, { padding: [30, 30] });
  $('#b-all').onclick = fitAll;

  // ===== カード =====
  let cur = -1, audio = null, playing = null;
  const visited = new Set(JSON.parse(localStorage.getItem('mz-tour-v') || '[]'));
  const saveV = () => { try { localStorage.setItem('mz-tour-v', JSON.stringify([...visited])); } catch (e) { } };

  $('#dots').innerHTML = S.map((s, i) => `<button data-i="${i}" title="${esc(s.n)}">${i + 1}</button>`).join('');
  $('#dots').onclick = e => { const b = e.target.closest('button'); if (b) go(+b.dataset.i); };

  function stopAudio() { if (audio) { audio.pause(); audio = null; } if (playing) { playing.textContent = '▶ 声で聞く'; playing = null; } }
  function play(btn, id) {
    if (playing === btn) { stopAudio(); return; }
    stopAudio();
    audio = new Audio('../audio/p_' + id + '.mp3?v=2'); audio.play().catch(() => { });
    playing = btn; btn.textContent = '■ とめる';
    audio.onended = () => stopAudio();
  }

  function render(i) {
    const s = S[i], leg = T.legs[i];
    const from = i === 0 ? '前橋駅（出発）' : S[i - 1].n;
    const longLeg = leg.m > 2000;
    const who = s.who.map(id => {
      const p = P[id], c = COL[p.g];
      return `<div class="who" style="--c:${c}"><img src="${face(id)}" alt="${esc(p.name)}" loading="lazy">
      <div><small>${GN[p.g]}｜${esc(p.yr)}</small><h3 class="mincho">${esc(p.name)}</h3><em>${esc(p.catch.replace('|', ''))}</em>
      <p>${esc(p.body)}</p>
      <div class="bt"><button data-a="${id}">▶ 声で聞く</button><a href="../#${id}">図鑑で見る</a></div></div></div>`;
    }).join('');
    $('#card').innerHTML = `
      <div class="leg">🚶 ${esc(from)} から <b>${km(leg.m)}</b>・徒歩 <b>${tmin(leg.m)}</b>${longLeg ? '　<span class="far">バス・車がおすすめ</span>' : ''}</div>
      <div class="sp-no">ゆかりの地 ${i + 1} / ${N}</div>
      <h2 class="sp-name mincho">${esc(s.n)}</h2>
      <div class="sp-addr">📍 ${esc(s.addr)}</div>
      <p class="sp-t">${esc(s.t)}</p>
      <div class="acts"><a href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}&travelmode=walking" target="_blank" rel="noopener">Googleマップで道案内</a>${visited.has(i) ? '<button disabled>✓ 行きました</button>' : `<button data-v="${i}">ここに来た！</button>`}</div>
      ${who}
      ${i === N - 1 ? endCard() : ''}`;
    $('#card').scrollTop = 0;
    $('#card').querySelectorAll('[data-a]').forEach(b => b.onclick = () => play(b, b.dataset.a));
    const v = $('#card').querySelector('[data-v]');
    if (v) v.onclick = () => { visited.add(i); saveV(); render(i); paint(); };
    $('#hd-sub').textContent = `${i + 1}/${N}　${s.n}`;
    $('#prev').disabled = i === 0; $('#prev').style.opacity = i === 0 ? .4 : 1;
    $('#next').textContent = i === N - 1 ? 'はじめから見る ↺' : '次のゆかりの地へ ›';
  }
  function endCard() {
    return `<div style="margin-top:14px;padding:14px;border-radius:14px;background:#f1ead9;font-size:13.5px;line-height:1.8">
      <b class="mincho" style="font-size:16px">おつかれさまでした！</b><br>
      行ったゆかりの地：<b>${visited.size}</b> / ${N}<br>
      もっと足をのばすなら：${T.far.map(f => `<b>${esc(f.n)}</b>（${f.who.map(w => esc(P[w].name)).join('・')}）`).join('、')}</div>`;
  }
  function paint() {
    S.forEach((_, j) => {
      const el = document.getElementById('mk' + j); if (!el) return;
      el.classList.toggle('cur', j === cur); el.classList.toggle('done', visited.has(j) && j !== cur);
      marks[j].setZIndexOffset(j === cur ? 1000 : 0);
    });
    $('#dots').querySelectorAll('button').forEach((b, j) => { b.className = j === cur ? 'cur' : visited.has(j) ? 'done' : ''; });
  }
  function go(i) {
    stopAudio(); cur = i;
    const leg = T.legs[i];
    curLine.setLatLngs(leg.pts); curGlow.setLatLngs(leg.pts);
    render(i); paint();
    map.invalidateSize();
    const b = L.latLngBounds(leg.pts);
    const small = innerWidth <= 820;
    map.flyToBounds(b, { paddingTopLeft: [40, 40], paddingBottomRight: [40, small ? 40 : 40], maxZoom: 17, duration: .8 });
    try { history.replaceState(null, '', '#' + S[i].id); } catch (e) { }
  }
  $('#prev').onclick = () => cur > 0 && go(cur - 1);
  $('#next').onclick = () => go(cur >= N - 1 ? 0 : cur + 1);

  // スマホ：見出しを押すとカードをたたむ
  $('#hd').addEventListener('click', e => {
    if (innerWidth > 820 || e.target.closest('a')) return;
    $('#side').classList.toggle('min'); setTimeout(() => map.invalidateSize(), 250);
  });

  // ===== 現在地 =====
  let watch = null, me = null, acc = null, notified = new Set();
  const msg = (t, ms = 4000) => { const m = $('#gpsmsg'); m.textContent = t; m.style.display = 'block'; clearTimeout(msg.t); if (ms) msg.t = setTimeout(() => m.style.display = 'none', ms); };
  $('#b-gps').onclick = () => {
    if (watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; $('#b-gps').classList.remove('on'); if (me) { map.removeLayer(me); map.removeLayer(acc); me = null; } msg('現在地の表示をやめました', 2000); return; }
    if (!navigator.geolocation) { msg('この端末では現在地が使えません'); return; }
    $('#b-gps').classList.add('on'); msg('現在地をさがしています…', 0);
    let first = true;
    watch = navigator.geolocation.watchPosition(pos => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      if (!me) { acc = L.circle(ll, { radius: pos.coords.accuracy, color: '#2f7de1', weight: 1, fillOpacity: .1 }).addTo(map); me = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 2000 }).addTo(map); }
      else { me.setLatLng(ll); acc.setLatLng(ll).setRadius(pos.coords.accuracy); }
      if (first) { first = false; if (allBounds.pad(.3).contains(ll)) map.setView(ll, 17); else msg('いまは前橋の外にいるようです'); }
      const t = cur >= 0 ? cur : 0, d = map.distance(ll, [S[t].lat, S[t].lon]);
      if (d < 40 && !notified.has(t)) {
        notified.add(t); visited.add(t); saveV(); if (cur !== t) go(t); else { render(t); paint(); }
        msg(`「${S[t].n}」に着きました！`, 6000);
        if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
      } else if (!first) msg(`${S[t].n}まで あと${km(d)}`, 0);
    }, err => { msg(err.code === 1 ? '位置情報の許可が必要です（ブラウザの設定から）' : '現在地がわかりませんでした'); $('#b-gps').classList.remove('on'); watch = null; },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  };

  // ===== はじめの画面 =====
  const ids = [...new Set(S.flatMap(s => s.who).concat(T.far.flatMap(f => f.who)))];
  $('#faces').innerHTML = ids.map(id => `<img src="${face(id)}" alt="" style="background:${COL[P[id].g]}">`).join('');
  [...$('#faces').children].forEach((im, k) => setTimeout(() => im.classList.add('on'), 200 + k * 90));
  const core = T.legs.slice(0, 10).reduce((a, l) => a + l.m, 0);
  $('#stats').innerHTML = `<div><b>${N}か所</b>ゆかりの地</div><div><b>${ids.length}人</b>の先人</div><div><b>${km(core)}</b>まちなか（1〜10）</div><div><b>${km(T.total_m)}</b>ぜんぶ</div>`;
  fitAll();
  const startI = Math.max(0, S.findIndex(s => '#' + s.id === location.hash));
  $('#go').onclick = () => { $('#intro').classList.add('hide'); setTimeout(() => $('#intro').remove(), 600); go(startI); };
  if (location.hash && S.some(s => '#' + s.id === location.hash)) $('#go').click();
})();
