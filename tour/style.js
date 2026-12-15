// 前橋図鑑の地図スタイル（紙の図鑑 × 水と緑のまち）
// 道・川・建物の形は実データ。縮尺と位置は実際の地図と同じです。
window.MZ_STYLE = (base) => {
  // 実際の幅[m] → 画面のピクセル（前橋の緯度・512pxタイル）
  const M = 63000;
  const meters = (minpx, fixed) => ['interpolate', ['exponential', 2], ['zoom'],
    10, ['max', minpx * 0.35, ['*', fixed ?? ['get', 'w'], 1024 / M]],
    14, ['max', minpx, ['*', fixed ?? ['get', 'w'], 16384 / M]],
    22, ['*', fixed ?? ['get', 'w'], 4194304 / M]];
  const C = {
    paper: '#e4dccb', land: '#e9e1d0', ink: '#14302b', inkSoft: '#4c605a',
    park: '#d6e3c2', forest: '#bfd5ab', cem: '#e2ddcc', water: '#6fa9a6', waterHi: '#a8cfc9', waterDeep: '#4f8f8f',
    road: '#fbf7ef', roadCase: '#d3c6aa', major: '#f7e2ad', majorCase: '#c9a45a', path: '#efe4cc'
  };
  const serif = ['NotoSerifJP-SemiBold'];
  const gsiOK = base.gsi !== false;
  const layers = [
    { id: 'bg', type: 'background', paint: { 'background-color': C.paper } },
  ];
  if (gsiOK) layers.push(
    // データの外：国土地理院の最適化ベクトルタイル（同じ配色で控えめに）
    { id: 'gsi-water', type: 'fill', source: 'gsi', 'source-layer': 'WA', paint: { 'fill-color': C.water, 'fill-opacity': .8 } },
    { id: 'gsi-river', type: 'line', source: 'gsi', 'source-layer': 'RvrCL', paint: { 'line-color': C.water, 'line-width': 1.2 } },
    { id: 'gsi-bld', type: 'fill', source: 'gsi', 'source-layer': 'BldA', minzoom: 13, paint: { 'fill-color': '#e4d8c2' } },
    { id: 'gsi-road', type: 'line', source: 'gsi', 'source-layer': 'RdCL', paint: { 'line-color': '#fffaf0', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, .6, 16, 4] } },
  );
  layers.push(
    // データの範囲（ここから内側は自前の詳しいデータ）
    { id: 'land', type: 'fill', source: 'mz', 'source-layer': 'area', paint: { 'fill-color': C.land } },
    { id: 'land-edge', type: 'line', source: 'mz', 'source-layer': 'area', paint: { 'line-color': C.land, 'line-width': 40, 'line-blur': 40 } },
    { id: 'green', type: 'fill', source: 'mz', 'source-layer': 'green', paint: {
      'fill-color': ['match', ['get', 'c'], ['forest', 'wood', 'scrub'], C.forest, ['cemetery'], C.cem, ['brownfield'], '#e2dac7', C.park],
      'fill-outline-color': '#c3d3ad' } },
    { id: 'tree', type: 'circle', source: 'mz', 'source-layer': 'tree', paint: { 'circle-color': '#a9c493', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 2, 18, 7], 'circle-opacity': .9 } },
    // 川：岸の明るい縁 → 水面 → まんなかの深い色
    { id: 'water-hi', type: 'line', source: 'mz', 'source-layer': 'water', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.waterHi, 'line-width': meters(2.2, ['+', ['get', 'w'], 6]) } },
    { id: 'water', type: 'line', source: 'mz', 'source-layer': 'water', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.water, 'line-width': meters(1.4) } },
    { id: 'water-deep', type: 'line', source: 'mz', 'source-layer': 'water', filter: ['>=', ['get', 'w'], 14], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.waterDeep, 'line-width': meters(.6, ['*', ['get', 'w'], .45]), 'line-blur': ['interpolate', ['linear'], ['zoom'], 12, 1, 17, 12] } },
    // 道：ふち → 面
    { id: 'road-case', type: 'line', source: 'mz', 'source-layer': 'road', filter: ['!=', ['get', 'c'], 'path'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'c'], 'major', C.majorCase, C.roadCase], 'line-width': meters(1.6, ['+', ['get', 'w'], 1.6]) } },
    { id: 'path', type: 'line', source: 'mz', 'source-layer': 'road', filter: ['==', ['get', 'c'], 'path'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': '#d8c7a3', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, .8, 18, 3], 'line-dasharray': [2, 1.5] } },
    { id: 'road', type: 'line', source: 'mz', 'source-layer': 'road', filter: ['!=', ['get', 'c'], 'path'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'c'], 'major', C.major, 'secondary', '#fbefcf', C.road], 'line-width': meters(1) } },
    // 歩くルート（あとで足す）の下
    { id: 'route-all-glow', type: 'line', source: 'route-all', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 17, 10], 'line-opacity': .8 } },
    { id: 'route-all', type: 'line', source: 'route-all', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1f7a6d', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 17, 4], 'line-dasharray': [.2, 2.2], 'line-opacity': .75 } },
    { id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffe9a8', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 8, 17, 22], 'line-blur': ['interpolate', ['linear'], ['zoom'], 11, 4, 17, 12], 'line-opacity': .85, 'line-gradient': ['step', ['line-progress'], '#ffe9a8', 0, 'rgba(0,0,0,0)'] } },
    { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 17, 8], 'line-gradient': ['step', ['line-progress'], '#c89b3c', 0, 'rgba(0,0,0,0)'] } },
    // 建物（PLATEAUの高さで立体に）
    { id: 'bld', type: 'fill-extrusion', source: 'mz', 'source-layer': 'building', minzoom: 14, paint: {
      'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'h'], 0], 0, '#fffdf8', 12, '#fbf8f1', 30, '#f5efe3', 60, '#ece2cf', 120, '#e2d3b4'],
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15.2, ['case', ['>', ['get', 'h'], 1], ['get', 'h'], 6]],
      'fill-extrusion-opacity': .96, 'fill-extrusion-vertical-gradient': true } },
  );
  if (gsiOK) layers.push(
    { id: 'gsi-rail-case', type: 'line', source: 'gsi', 'source-layer': 'RailCL', filter: ['!', ['in', ['get', 'vt_railstate'], ['literal', ['トンネル', '地下']]]], paint: { 'line-color': '#3b4b47', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 17, 5] } },
    { id: 'gsi-rail', type: 'line', source: 'gsi', 'source-layer': 'RailCL', filter: ['all', ['==', ['get', 'vt_rtcode'], 'JR'], ['!', ['in', ['get', 'vt_railstate'], ['literal', ['トンネル', '地下']]]]], paint: { 'line-color': '#fffbf2', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, .8, 17, 3], 'line-dasharray': [4, 4] } },
  );
  layers.push(
    // 文字（明朝）
    { id: 'lbl-water', type: 'symbol', source: 'mz', 'source-layer': 'water', minzoom: 12.5, filter: ['all', ['!=', ['get', 'n'], ''], ['>=', ['get', 'w'], 8]],
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': serif, 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 17, 15], 'text-letter-spacing': .35, 'symbol-spacing': 420, 'text-max-angle': 30 },
      paint: { 'text-color': '#2f6f6c', 'text-halo-color': 'rgba(245,238,224,.9)', 'text-halo-width': 1.6 } },
    { id: 'lbl-road', type: 'symbol', source: 'mz', 'source-layer': 'road', minzoom: 15, filter: ['all', ['!=', ['get', 'n'], ''], ['in', ['get', 'c'], ['literal', ['major', 'secondary', 'tertiary']]]],
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': serif, 'text-size': 11.5, 'symbol-spacing': 520, 'text-letter-spacing': .12 },
      paint: { 'text-color': C.inkSoft, 'text-halo-color': C.road, 'text-halo-width': 1.6 } },
    { id: 'lbl-green', type: 'symbol', source: 'mz', 'source-layer': 'green', minzoom: 15.8, filter: ['all', ['!=', ['get', 'n'], ''], ['in', ['get', 'c'], ['literal', ['park', 'garden']]]],
      layout: { 'text-field': ['get', 'n'], 'text-font': serif, 'text-size': 12, 'text-max-width': 7, 'symbol-placement': 'point' },
      paint: { 'text-color': '#4f7a41', 'text-halo-color': 'rgba(245,238,224,.85)', 'text-halo-width': 1.4 } },
    { id: 'lbl-poi', type: 'symbol', source: 'mz', 'source-layer': 'poi', minzoom: 15.2, filter: ['step', ['zoom'], ['in', ['get', 'c'], ['literal', ['historic', 'worship']]], 16.8, ['!=', ['get', 'c'], 'station']],
      layout: { 'text-field': ['get', 'n'], 'text-font': serif, 'text-size': 11.5, 'text-max-width': 8, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .6, 'text-optional': true },
      paint: { 'text-color': ['match', ['get', 'c'], 'worship', '#8a5a2b', 'historic', '#8a5a2b', C.inkSoft], 'text-halo-color': 'rgba(245,238,224,.92)', 'text-halo-width': 1.5 } },
    { id: 'lbl-station', type: 'symbol', source: 'mz', 'source-layer': 'poi', filter: ['==', ['get', 'c'], 'station'],
      layout: { 'text-field': ['get', 'n'], 'text-font': serif, 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 13, 17, 17], 'text-letter-spacing': .15 },
      paint: { 'text-color': C.ink, 'text-halo-color': '#fff', 'text-halo-width': 2.2 } },
  );
  const sources = {
    mz: { type: 'vector', url: 'pmtiles://' + base.mz, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>｜建物の高さ：<a href="https://www.mlit.go.jp/plateau/" target="_blank">PLATEAU</a>' },
    'route-all': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    route: { type: 'geojson', lineMetrics: true, data: { type: 'FeatureCollection', features: [] } },
  };
  if (gsiOK) sources.gsi = { type: 'vector', url: 'pmtiles://https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/optimal_bvmap-v1.pmtiles', attribution: '<a href="https://github.com/gsi-cyberjapan/optimal_bvmap" target="_blank">国土地理院最適化ベクトルタイル</a>' };
  return {
    version: 8, glyphs: base.glyphs, sources, layers,
    sky: { 'sky-color': '#bcd9dc', 'horizon-color': '#f4e6cc', 'fog-color': '#efe6d3', 'sky-horizon-blend': .7, 'horizon-fog-blend': .5, 'fog-ground-blend': .35, 'atmosphere-blend': 0 },
    light: { anchor: 'viewport', position: [1.2, 210, 32], color: '#fff6e6', intensity: .32 },
  };
};
