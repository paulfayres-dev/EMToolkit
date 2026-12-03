// Local tangent-plane conversions (adequate for domains up to a few tens of km).
const M_PER_DEG = 111320;

export function makeLocalFrame(lat0, lon0) {
  const k = Math.cos(lat0 * Math.PI / 180);
  return {
    lat0, lon0,
    toLngLat: (e, n) => [lon0 + e / (M_PER_DEG * k), lat0 + n / M_PER_DEG],
    toENU: (lon, lat) => [(lon - lon0) * M_PER_DEG * k, (lat - lat0) * M_PER_DEG],
  };
}

export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function bearing(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

export function compass(deg) {
  const pts = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return pts[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

/** Circle polygon (lng/lat ring) of radius r metres about (lat, lon). */
export function circle(lat, lon, r, n = 96) {
  const f = makeLocalFrame(lat, lon);
  const ring = [];
  for (let i = 0; i <= n; i++) { const a = 2 * Math.PI * i / n; ring.push(f.toLngLat(r * Math.sin(a), r * Math.cos(a))); }
  return ring;
}

export function fmtDist(m, units = 'metric') {
  if (units === 'imperial') {
    const ft = m * 3.28084;
    return ft < 5280 * 0.2 ? `${Math.round(ft / 10) * 10} ft` : `${(ft / 5280).toFixed(ft < 52800 ? 2 : 1)} mi`;
  }
  return m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
}
