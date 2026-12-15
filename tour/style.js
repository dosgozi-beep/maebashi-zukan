// 前橋図鑑の地図スタイル（街なかを、上から見た本物らしい2D地図に）
// 道・川・建物の形と位置は実データ（OpenStreetMap・PLATEAU）。縮尺も実際と同じです。
// 屋根の色・木々・土のグラウンドは、国土地理院の空中写真から拾った色です。
window.MZ_STYLE = (base) => {
  // 実際の幅[m] → 画面のピクセル（前橋の緯度・512pxタイル）
  const M = 63000;
  const meters = (minpx, v) => ['interpolate', ['exponential', 2], ['zoom'],
    10, ['max', minpx * 0.35, ['*', v ?? ['get', 'w'], 1024 / M]],
    14, ['max', minpx, ['*', v ?? ['get', 'w'], 16384 / M]],
    22, ['*', v ?? ['get', 'w'], 4194304 / M]];
  const off = (v) => ['interpolate', ['exponential', 2], ['zoom'], 15, ['*', v, 32768 / M], 22, ['*', v, 4194304 / M]];
  const sh = k => ['interpolate', ['exponential', 2], ['zoom'], 15, ['literal', [-.25 * k, -.6 * k]], 20, ['literal', [-8 * k, -19 * k]]];
  const C = {
    bg: '#e8e5de', land: '#e3e0d8', park: '#bdd3a1', forest: '#a9c48c', cem: '#d6d3c7', soil: '#d9c8a4',
    water: '#6c9fa6', bank: '#c9c4b9', canopy: '#7fa35f', side: '#d7d4cd', curb: '#b2aea5',
    asph: '#a9acb0', asphMajor: '#9ea2a7', street: '#c7c6c2', streetEdge: '#b4b2ad', ink: '#1f2a28', inkSoft: '#4f5856'
  };
  const sans = ['NotoSansJP-Regular'], serif = ['NotoSerifJP-SemiBold'];
  const gsiOK = base.gsi !== false;
  const wide = ['>=', ['get', 'w'], 8];
  const layers = [{ id: 'bg', type: 'background', paint: { 'background-color': C.bg } }];
  if (gsiOK) layers.push(
    // データの外側：国土地理院の最適化ベクトルタイル
    { id: 'gsi-water', type: 'fill', source: 'gsi', 'source-layer': 'WA', paint: { 'fill-color': C.water } },
    { id: 'gsi-river', type: 'line', source: 'gsi', 'source-layer': 'RvrCL', paint: { 'line-color': C.water, 'line-width': 1.4 } },
    { id: 'gsi-bld', type: 'fill', source: 'gsi', 'source-layer': 'BldA', minzoom: 13, paint: { 'fill-color': '#d5d0c6', 'fill-outline-color': '#b9b3a8' } },
    { id: 'gsi-road', type: 'line', source: 'gsi', 'source-layer': 'RdCL', paint: { 'line-color': '#fbfaf7', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, .6, 16, 5] } },
  );
  layers.push(
    { id: 'land', type: 'fill', source: 'mz', 'source-layer': 'area', paint: { 'fill-color': C.land } },
    { id: 'land-edge', type: 'line', source: 'mz', 'source-layer': 'area', paint: { 'line-color': C.land, 'line-width': 40, 'line-blur': 40 } },
    { id: 'soil', type: 'fill', source: 'mz', 'source-layer': 'soil', paint: { 'fill-color': C.soil, 'fill-antialias': true } },
    { id: 'green', type: 'fill', source: 'mz', 'source-layer': 'green', paint: {
      'fill-color': ['match', ['get', 'c'], ['forest', 'wood', 'scrub'], C.forest, ['cemetery'], C.cem, ['brownfield'], '#d8d2c2', C.park] } },
    // 川：護岸 → 水面
    { id: 'water-bank', type: 'line', source: 'mz', 'source-layer': 'water', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.bank, 'line-width': meters(2.4, ['+', ['get', 'w'], 4]) } },
    { id: 'water', type: 'line', source: 'mz', 'source-layer': 'water', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.water, 'line-width': meters(1.4) } },
    { id: 'water-hi', type: 'line', source: 'mz', 'source-layer': 'water', minzoom: 14, filter: ['>=', ['get', 'w'], 14], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#8fbcc0', 'line-width': meters(.5, ['*', ['get', 'w'], .35]), 'line-blur': ['interpolate', ['linear'], ['zoom'], 14, 2, 18, 18], 'line-opacity': .7 } },
    // 木々（写真から）：影 → 葉
    { id: 'canopy-sh', type: 'fill', source: 'mz', 'source-layer': 'canopy', minzoom: 15, paint: { 'fill-color': 'rgba(40,58,32,.32)', 'fill-translate': sh(.8), 'fill-translate-anchor': 'map' } },
    { id: 'canopy', type: 'fill', source: 'mz', 'source-layer': 'canopy', paint: { 'fill-color': C.canopy, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, .55, 16, .95] } },
    { id: 'canopy-edge', type: 'line', source: 'mz', 'source-layer': 'canopy', minzoom: 16, paint: { 'line-color': '#6a8f4f', 'line-width': ['interpolate', ['linear'], ['zoom'], 16, .5, 19, 1.6], 'line-blur': .6 } },
    // 道：歩道 → 縁石 → 舗装 → 白線
    { id: 'road-side', type: 'line', source: 'mz', 'source-layer': 'road', filter: ['all', ['!=', ['get', 'c'], 'path'], wide], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': C.side, 'line-width': meters(2.2, ['+', ['get', 'w'], 6]) } },
    { id: 'road-curb', type: 'line', source: 'mz', 'source-layer': 'road', filter: ['!=', ['get', 'c'], 'path'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', wide, C.curb, C.streetEdge], 'line-width': meters(1.5, ['+', ['get', 'w'], .8]) } },
    { id: 'path', type: 'line', source: 'mz', 'source-layer': 'road', filter: ['==', ['get', 'c'], 'path'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#d6cfc0', 'line-width': meters(1, ['get', 'w']) } },
    { id: 'road', type: 'line', source: 'mz', 'source-layer': 'road', filter: ['!=', ['get', 'c'], 'path'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['case', ['==', ['get', 'c'], 'major'], C.asphMajor, wide, C.asph, C.street], 'line-width': meters(1) } },
    { id: 'mark-edge-l', type: 'line', source: 'mz', 'source-layer': 'road', minzoom: 16, filter: ['all', ['!=', ['get', 'c'], 'path'], ['>=', ['get', 'w'], 9]], layout: { 'line-join': 'round' },
      paint: { 'line-color': '#f4f4f1', 'line-width': meters(.5, .15), 'line-offset': off(['-', ['/', ['get', 'w'], 2], .7]) } },
    { id: 'mark-edge-r', type: 'line', source: 'mz', 'source-layer': 'road', minzoom: 16, filter: ['all', ['!=', ['get', 'c'], 'path'], ['>=', ['get', 'w'], 9]], layout: { 'line-join': 'round' },
      paint: { 'line-color': '#f4f4f1', 'line-width': meters(.5, .15), 'line-offset': off(['-', .7, ['/', ['get', 'w'], 2]]) } },
    { id: 'mark-center', type: 'line', source: 'mz', 'source-layer': 'road', minzoom: 15.5, filter: ['all', ['!=', ['get', 'c'], 'path'], ['>=', ['get', 'w'], 7]], layout: { 'line-join': 'round' },
      paint: { 'line-color': ['case', ['==', ['get', 'c'], 'major'], '#e2b83e', '#f4f4f1'], 'line-width': meters(.6, .18), 'line-dasharray': ['literal', [26, 22]] } },
    { id: 'xwalk', type: 'line', source: 'mz', 'source-layer': 'xwalk', minzoom: 16, paint: { 'line-color': '#f6f6f3', 'line-opacity': .92, 'line-width': meters(1, 3.2), 'line-dasharray': ['literal', [.14, .14]] } },
    // 建物：影 → 屋根（写真の色） → 輪郭
    { id: 'bld-sh', type: 'fill', source: 'mz', 'source-layer': 'building', minzoom: 15, filter: ['<', ['get', 'h'], 16], paint: { 'fill-color': 'rgba(55,50,42,.30)', 'fill-translate': sh(1), 'fill-translate-anchor': 'map' } },
    { id: 'bld-sh-hi', type: 'fill', source: 'mz', 'source-layer': 'building', minzoom: 15, filter: ['>=', ['get', 'h'], 16], paint: { 'fill-color': 'rgba(55,50,42,.26)', 'fill-translate': sh(3.2), 'fill-translate-anchor': 'map' } },
    { id: 'bld-roof', type: 'fill', source: 'mz', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': ['coalesce', ['get', 'rc'], '#dcd6cc'] } },
    { id: 'bld-line', type: 'line', source: 'mz', 'source-layer': 'building', minzoom: 15.5, paint: { 'line-color': 'rgba(80,74,64,.45)', 'line-width': ['interpolate', ['linear'], ['zoom'], 15.5, .3, 19, 1.1] } },
  );
  // 空中写真（切り替え用）：手元の写真＋国土地理院の写真タイル
  if (base.photo) {
    const { S, W, N, E, pw, ph } = base.photo;
    const my = la => (1 - Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) / Math.PI) / 2;
    const la = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
    const yN = my(N), yS = my(S);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const x0 = Math.floor(i * pw / 4), x1 = Math.floor((i + 1) * pw / 4), y0 = Math.floor(j * ph / 4), y1 = Math.floor((j + 1) * ph / 4);
      const lo = x => W + x / pw * (E - W), lt = y => la(yN + y / ph * (yS - yN));
      layers.push({ id: `ph${j}${i}`, type: 'raster', source: `ph${j}${i}`, layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0 } });
      base.photoSrc = base.photoSrc || {};
      base.photoSrc[`ph${j}${i}`] = { type: 'image', url: base.photo.url + `photo_${j}_${i}.webp`, coordinates: [[lo(x0), lt(y0)], [lo(x1), lt(y0)], [lo(x1), lt(y1)], [lo(x0), lt(y1)]] };
    }
  }
  layers.push({ id: 'ph-gsi', type: 'raster', source: 'gsiphoto', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 200 } });
  layers.push(
    // 歩くルート
    { id: 'route-all-glow', type: 'line', source: 'route-all', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 17, 10], 'line-opacity': .85 } },
    { id: 'route-all', type: 'line', source: 'route-all', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1f7a6d', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 17, 4], 'line-dasharray': [.2, 2.2] } },
    { id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff3c8', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 8, 17, 20], 'line-blur': ['interpolate', ['linear'], ['zoom'], 11, 3, 17, 9], 'line-opacity': .9, 'line-gradient': ['step', ['line-progress'], '#fff3c8', 0, 'rgba(0,0,0,0)'] } },
    { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 17, 7], 'line-gradient': ['step', ['line-progress'], '#c89b3c', 0, 'rgba(0,0,0,0)'] } },
    // 3Dのとき（立体ボタン）だけ使う
    { id: 'bld', type: 'fill-extrusion', source: 'mz', 'source-layer': 'building', minzoom: 14, layout: { visibility: 'none' }, paint: {
      'fill-extrusion-color': ['coalesce', ['get', 'rc'], '#dcd6cc'],
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15.2, ['case', ['>', ['get', 'h'], 1], ['get', 'h'], 6]],
      'fill-extrusion-opacity': .97, 'fill-extrusion-vertical-gradient': true } },
  );
  if (gsiOK) layers.push(
    { id: 'gsi-rail-case', type: 'line', source: 'gsi', 'source-layer': 'RailCL', filter: ['!', ['in', ['get', 'vt_railstate'], ['literal', ['トンネル', '地下']]]], paint: { 'line-color': '#5b5f61', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 17, 6] } },
    { id: 'gsi-rail', type: 'line', source: 'gsi', 'source-layer': 'RailCL', filter: ['!', ['in', ['get', 'vt_railstate'], ['literal', ['トンネル', '地下']]]], paint: { 'line-color': '#f3f3f0', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, .7, 17, 3], 'line-dasharray': [4, 4] } },
  );
  const halo = 'rgba(255,255,255,.92)';
  layers.push(
    { id: 'lbl-water', type: 'symbol', source: 'mz', 'source-layer': 'water', minzoom: 13, filter: ['all', ['!=', ['get', 'n'], ''], ['>=', ['get', 'w'], 8]],
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': sans, 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 17, 14], 'text-letter-spacing': .3, 'symbol-spacing': 420, 'text-max-angle': 30 },
      paint: { 'text-color': '#2f6b78', 'text-halo-color': halo, 'text-halo-width': 1.5 } },
    { id: 'lbl-road', type: 'symbol', source: 'mz', 'source-layer': 'road', minzoom: 15, filter: ['all', ['!=', ['get', 'n'], ''], ['in', ['get', 'c'], ['literal', ['major', 'secondary', 'tertiary']]]],
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': sans, 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 13], 'symbol-spacing': 480 },
      paint: { 'text-color': C.inkSoft, 'text-halo-color': halo, 'text-halo-width': 1.6 } },
    { id: 'lbl-green', type: 'symbol', source: 'mz', 'source-layer': 'green', minzoom: 15.8, filter: ['all', ['!=', ['get', 'n'], ''], ['in', ['get', 'c'], ['literal', ['park', 'garden']]]],
      layout: { 'text-field': ['get', 'n'], 'text-font': sans, 'text-size': 12, 'text-max-width': 7 },
      paint: { 'text-color': '#3f6b2e', 'text-halo-color': halo, 'text-halo-width': 1.4 } },
    { id: 'lbl-poi', type: 'symbol', source: 'mz', 'source-layer': 'poi', minzoom: 15.2, filter: ['step', ['zoom'], ['in', ['get', 'c'], ['literal', ['historic', 'worship']]], 16.8, ['!=', ['get', 'c'], 'station']],
      layout: { 'text-field': ['get', 'n'], 'text-font': sans, 'text-size': 11.5, 'text-max-width': 8, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .6, 'text-optional': true },
      paint: { 'text-color': ['match', ['get', 'c'], ['worship', 'historic'], '#7a4a22', C.inkSoft], 'text-halo-color': halo, 'text-halo-width': 1.5 } },
    { id: 'lbl-station', type: 'symbol', source: 'mz', 'source-layer': 'poi', filter: ['==', ['get', 'c'], 'station'],
      layout: { 'text-field': ['get', 'n'], 'text-font': serif, 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 13, 17, 17], 'text-letter-spacing': .12 },
      paint: { 'text-color': C.ink, 'text-halo-color': '#fff', 'text-halo-width': 2.2 } },
  );
  const sources = {
    mz: { type: 'vector', url: 'pmtiles://' + base.mz, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>｜建物の高さ：<a href="https://www.mlit.go.jp/plateau/" target="_blank">PLATEAU</a>｜屋根・緑の色：<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">地理院タイル（空中写真）</a>' },
    gsiphoto: { type: 'raster', tiles: ['https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg'], tileSize: 256, maxzoom: 18, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">地理院タイル</a>' },
    'route-all': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    route: { type: 'geojson', lineMetrics: true, data: { type: 'FeatureCollection', features: [] } },
    ...(base.photoSrc || {}),
  };
  if (gsiOK) sources.gsi = { type: 'vector', url: 'pmtiles://https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/optimal_bvmap-v1.pmtiles', attribution: '<a href="https://github.com/gsi-cyberjapan/optimal_bvmap" target="_blank">国土地理院最適化ベクトルタイル</a>' };
  return {
    version: 8, glyphs: base.glyphs, sources, layers,
    sky: { 'sky-color': '#bcd6e2', 'horizon-color': '#eef0ea', 'fog-color': '#e8e5de', 'sky-horizon-blend': .7, 'horizon-fog-blend': .5, 'fog-ground-blend': .35, 'atmosphere-blend': 0 },
    light: { anchor: 'viewport', position: [1.2, 210, 32], color: '#fffaf0', intensity: .32 },
  };
};
