// 探索页的平面地图（Leaflet + OpenStreetMap 公开瓦片，备用 Esri）。接口和 globe.js 的 mountGlobe 一样，
// 这样探索页可以在「地图 / 星球」之间换。Leaflet 只在第一次用到时才加载。
let loading;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!loading) loading = new Promise((ok, bad) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'vendor/leaflet/leaflet.css'; document.head.appendChild(css);
    const js = document.createElement('script'); js.src = 'vendor/leaflet/leaflet.js'; js.onload = () => ok(window.L); js.onerror = () => { loading = null; bad(new Error('leaflet')); };
    document.head.appendChild(js);
  });
  return loading;
}
export const DAY_COLORS = ['#2f6fed', '#e0723a', '#2c9a6b', '#a45bd6', '#d24d7a', '#c79a1e', '#1f9bb5'];
const KIND_COLORS = { wish: '#e39a2d', live: '#2c9a6b', trip: '#2f6fed' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function mountMap(el, { markers = [], onSelect } = {}) {
  let L, map, layer, tiles, dead = false, selected = null, sig = '';
  const dark = () => document.documentElement.dataset.theme === 'dark';
  // 都是不用 key 的公开底图；第一家加载不出来就自动换下一家
  const SOURCES = [
    ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }],
    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Tiles &copy; Esri' }],
  ];
  let src = 0;
  const setTiles = () => {
    if (tiles) tiles.remove();
    let ok = 0, bad = 0; const mine = src;
    tiles = L.tileLayer(SOURCES[src][0], SOURCES[src][1]).addTo(map);
    tiles.on('tileload', () => { ok++; });
    tiles.on('tileerror', () => { bad++; if (!ok && bad >= 3 && mine === src && src < SOURCES.length - 1) { src++; setTiles(); } });
  };
  const fit = (animate) => {
    const pts = markers.map((m) => [m.lat, m.lng]);
    if (!pts.length) map.setView([25, 105], 2, { animate });
    else if (pts.length === 1) map.setView(pts[0], 9, { animate });
    else map.fitBounds(pts, { padding: [48, 48], maxZoom: 12, animate });
  };
  const draw = () => {
    if (!map) return;
    layer.clearLayers();
    // 每一天一条实线（那一天的颜色），天和天之间用灰色虚线接起来
    const route = markers.filter((m, i) => String(m.id).startsWith('stop:') && !(i && markers[i - 1].lat === m.lat && markers[i - 1].lng === m.lng));
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i], same = a.day === b.day;
      L.polyline([[a.lat, a.lng], [b.lat, b.lng]], same ? { color: DAY_COLORS[(b.day || 0) % DAY_COLORS.length], weight: 3, opacity: .85, lineCap: 'round', interactive: false } : { color: dark() ? '#9db4d8' : '#6b7280', weight: 2, opacity: .7, dashArray: '2 7', lineCap: 'round', interactive: false }).addTo(layer);
    }
    let n = 0; const seen = new Set();
    markers.forEach((m) => {
      // 同一个地方排了好几项时只画一个点，不然数字叠在一起
      const key = m.lat.toFixed(3) + ',' + m.lng.toFixed(3);
      if (String(m.id).startsWith('stop:')) { if (seen.has(key) && m.id !== selected) return; seen.add(key); }
      const isStop = String(m.id).startsWith('stop:');
      const color = isStop ? DAY_COLORS[(m.day || 0) % DAY_COLORS.length] : KIND_COLORS[m.kind] || KIND_COLORS.trip;
      const on = m.id === selected;
      const icon = L.divIcon({ className: '', iconSize: [0, 0], html: isStop
        ? `<span class="mk-pin${on ? ' on' : ''}" style="--c:${color}">${++n}</span>`
        : `<span class="mk-dot${on ? ' on' : ''}" style="--c:${color}"></span>` });
      const mk = L.marker([m.lat, m.lng], { icon, zIndexOffset: on ? 1000 : 0 }).addTo(layer);
      if (m.label) mk.bindTooltip(esc(m.label), { direction: 'top', offset: [0, isStop ? -16 : -8], className: 'mk-tip' });
      mk.on('click', () => onSelect && onSelect(m.id));
    });
    const s = markers.map((m) => m.id).join('|');
    if (s !== sig) { const first = !sig; sig = s; fit(!first); }
  };
  const ro = new ResizeObserver(() => map && map.invalidateSize());
  const mo = new MutationObserver(() => { if (map) draw(); });
  loadLeaflet().then((lib) => {
    if (dead) return;
    L = lib;
    map = L.map(el, { zoomControl: false, attributionControl: true, worldCopyJump: true, minZoom: 2, zoomSnap: .5 });
    map.attributionControl.setPrefix(false);
    layer = L.layerGroup().addTo(map);
    setTiles(); sig = ''; map.setView([25, 105], 2); draw();
    ro.observe(el); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }).catch(() => { el.classList.add('map-fail'); });
  return {
    setMarkers(m) { markers = m; draw(); },
    select(id, fly = true) {
      selected = id; draw();
      const m = markers.find((x) => x.id === id);
      if (m && map && fly) map.flyTo([m.lat, m.lng], Math.max(map.getZoom(), String(id).startsWith('stop:') ? 11 : 6), { duration: .6 });
    },
    toggleAuto() { return false; },
    zoomBy(f) { if (map) (f > 1 ? map.zoomIn() : map.zoomOut()); },
    reset() { if (map) fit(true); },
    destroy() { dead = true; ro.disconnect(); mo.disconnect(); if (map) { map.remove(); map = null; } },
  };
}
