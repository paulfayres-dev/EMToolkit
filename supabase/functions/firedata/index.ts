// firedata: a read-only proxy for the public fire danger sources that do not
// send CORS headers to a browser (Texas A&M Forest Service twc.tamu.edu) or
// that answer unreliably (NWCG). The page tries each source directly first and
// comes here only when that fails.
//
// It is not an open proxy. The caller names a source (`src`) and a few
// parameters; each is checked against a strict pattern and the upstream URL is
// built here. A raw URL is never accepted. GET only, 10 s upstream timeout
// (30 s for FEMS percentile levels, which take that long the first time),
// one retry, 5 MB size cap, in-memory cache (TFS tables and maps 1 hour,
// everything else 15 minutes). The upstream content type is passed through.
//
// Environment: ALLOWED_ORIGINS (comma-separated). Not set: the GitHub Pages
// origin and http://localhost or 127.0.0.1 on any port.

const TFS = 'https://twc.tamu.edu/tfs/rawsd/';
const TFS_MS = 'https://twcgis.tamu.edu/arcgis/rest/services/FireDanger/FireDangerMaps/MapServer';
const FEMS_CSV = 'https://fems.fs2c.usda.gov/api/ext-climatology/download-nfdr-daily-summary/';
const FEMS_GQL = 'https://fems.fs2c.usda.gov/api/climatology/graphql';
const SFP_MS = 'https://fsapps.nwcg.gov/psp/arcgis/rest/services/npsg/outlooks_forecast/MapServer';
export const DEFAULT_ORIGINS = ['https://paulfayres-dev.github.io'];
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;
export const MAX_BYTES = 5 * 1024 * 1024;
const MIN = 60000;
const IDENTIFY_LAYERS = '0,14,15,16,17,18,19,20';
// The same queries the page sends (js/nfdrsfeeds.js GQL_META and gqlPct).
const GQL_META = '{ stationMetaData(networkName:"RAWS", per_page:5000){ data{ station_id station_name latitude longitude state station_status } } }';
const gqlPct = (id: string) => `{ percentileLevels(stationIds:"${id}", fuelModel:Y, percentileLevels:"3,10,25,50,75,90,97", climatology:{startYear:"2006",endYear:"2025",startMonthDay:"01-01",endMonthDay:"12-31",startHour:"0",endHour:"24"}){ data{ station_id energy_release_component burning_index one_hr_tl_fuel_moisture ten_hr_tl_fuel_moisture hun_hr_tl_fuel_moisture thou_hr_tl_fuel_moisture kbdi } } }`;

export type Upstream = { url: string; method: 'GET' | 'POST'; body?: string; ttl: number; timeout: number };

/** A latitude or longitude: up to 6 decimals, inside its range, rounded to 4. */
function coord(v: string | null, max: number): string | null {
  if (v == null || !/^-?\d{1,3}(\.\d{1,6})?$/.test(v)) return null;
  const n = Number(v);
  return Math.abs(n) <= max ? n.toFixed(4) : null;
}
const oneOf = (v: string | null, list: string[]) => (v != null && list.includes(v) ? v : null);

/** The upstream request for a query, or an error message. Only these shapes are ever fetched. */
export function upstreamFor(q: URLSearchParams): Upstream | { error: string } {
  const src = q.get('src') || '';
  switch (src) {
    case 'tfs-csv': {
      const kind = oneOf(q.get('kind'), ['fcst', 'obs']); if (!kind) return { error: 'kind must be fcst or obs' };
      return { url: `${TFS}tx_nfdr_${kind}.csv`, method: 'GET', ttl: 60 * MIN, timeout: 10000 };
    }
    case 'tfs-kmz': {
      const day = oneOf(q.get('day'), ['1', '2', '3']); if (!day) return { error: 'day must be 1, 2 or 3' };
      return { url: `${TFS}Forecast_Fire_Danger_Day_${day}.kmz`, method: 'GET', ttl: 60 * MIN, timeout: 10000 };
    }
    case 'twcgis-identify': {
      const lat = coord(q.get('lat'), 90), lon = coord(q.get('lon'), 180); if (!lat || !lon) return { error: 'lat and lon are needed' };
      const ext = `${+lon - 1},${+lat - 1},${+lon + 1},${+lat + 1}`;
      return { url: `${TFS_MS}/identify?geometry=${lon},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all:${IDENTIFY_LAYERS}&tolerance=1&mapExtent=${ext}&imageDisplay=400,400,96&returnGeometry=false&f=json`, method: 'GET', ttl: 15 * MIN, timeout: 10000 };
    }
    case 'twcgis-stations': {
      const layer = oneOf(q.get('layer'), ['2', '12']); if (!layer) return { error: 'layer must be 2 or 12' };
      return { url: `${TFS_MS}/${layer}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=json`, method: 'GET', ttl: 15 * MIN, timeout: 10000 };
    }
    case 'fems-csv': {
      const st = q.get('stations') || '';
      if (!/^\d{4,9}(,\d{4,9}){0,9}$/.test(st)) return { error: 'stations: 1 to 10 station numbers, comma separated' };
      return { url: `${FEMS_CSV}?dataset=all&presetDate=-5Days7Days&dataFormat=csv&stationIds=${st}&fuelModels=Y`, method: 'GET', ttl: 15 * MIN, timeout: 10000 };
    }
    case 'fems-meta':
      return { url: FEMS_GQL, method: 'POST', body: JSON.stringify({ query: GQL_META }), ttl: 15 * MIN, timeout: 10000 };
    case 'fems-pct': {
      const st = q.get('station') || ''; if (!/^\d{4,9}$/.test(st)) return { error: 'station: one station number' };
      return { url: FEMS_GQL, method: 'POST', body: JSON.stringify({ query: gqlPct(st) }), ttl: 15 * MIN, timeout: 30000 };
    }
    case 'sfp': {
      const day = oneOf(q.get('day'), ['1', '2', '3', '4', '5', '6', '7']), lat = coord(q.get('lat'), 90), lon = coord(q.get('lon'), 180);
      if (!day || !lat || !lon) return { error: 'day (1 to 7), lat and lon are needed' };
      return { url: `${SFP_MS}/${+day - 1}/query?geometry=${lon}%2C${lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=false&f=json`, method: 'GET', ttl: 15 * MIN, timeout: 10000 };
    }
    default:
      return { error: 'unknown src' };
  }
}

/** The origins allowed to read the answers. */
export function allowedOrigins(env: string | undefined): (string | RegExp)[] {
  const list = String(env || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
  return list.length ? list : [...DEFAULT_ORIGINS, LOCAL];
}
export const originOk = (o: string, list: (string | RegExp)[]) => list.some(a => (typeof a === 'string' ? a === o : a.test(o)));

type Entry = { until: number; status: number; type: string; body: Uint8Array; at: string };
const cache = new Map<string, Entry>();
export const _cache = cache;

async function readCapped(r: Response): Promise<Uint8Array> {
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('too large');
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  const reader = r.body.getReader(), parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    n += value.length; if (n > MAX_BYTES) { await reader.cancel(); throw new Error('too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function fetchUp(u: Upstream, f: typeof fetch): Promise<{ status: number; type: string; body: Uint8Array }> {
  let last = 'no answer';
  for (let i = 0; i < 2; i++) {          // one retry
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), u.timeout);
    try {
      const r = await f(u.url, { method: u.method, body: u.body, signal: ctl.signal, headers: u.method === 'POST' ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: '*/*' }, redirect: 'error' });
      if (r.status >= 500) { last = `upstream answered ${r.status}`; continue; }
      const body = await readCapped(r);
      return { status: r.status, type: r.headers.get('content-type') || 'application/octet-stream', body };
    } catch (e) {
      last = (e as Error).name === 'AbortError' ? 'upstream did not answer in time' : (e as Error).message === 'too large' ? 'upstream answer over 5 MB' : 'could not reach upstream';
      if (last === 'upstream answer over 5 MB') break;
    } finally { clearTimeout(tm); }
  }
  throw new Error(last);
}

export async function handle(req: Request, deps: { fetch?: typeof fetch; now?: () => number; env?: string } = {}): Promise<Response> {
  const f = deps.fetch || fetch, now = deps.now || Date.now;
  const origin = req.headers.get('origin');
  const allowed = allowedOrigins(deps.env ?? (globalThis as any).Deno?.env?.get('ALLOWED_ORIGINS'));
  const cors: Record<string, string> = origin && originOk(origin, allowed)
    ? { 'access-control-allow-origin': origin, vary: 'Origin', 'access-control-expose-headers': 'x-firedata-cache, x-firedata-fetched-at, x-firedata-upstream' } : { vary: 'Origin' };
  const json = (status: number, o: unknown) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'content-type': 'application/json' } });
  if (origin && !originOk(origin, allowed)) return json(403, { error: 'origin not allowed' });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400' } });
  if (req.method !== 'GET') return json(405, { error: 'GET only' });
  const up = upstreamFor(new URL(req.url).searchParams);
  if ('error' in up) return json(400, { error: up.error });
  const key = `${up.method} ${up.url} ${up.body || ''}`, t = now();
  let e = cache.get(key), hit = 'hit';
  if (!e || e.until <= t) {
    hit = 'miss';
    try {
      const r = await fetchUp(up, f);
      e = { ...r, until: t + up.ttl, at: new Date(t).toISOString() };
      if (r.status === 200) {
        cache.set(key, e);
        if (cache.size > 300) cache.delete(cache.keys().next().value as string);
      }
    } catch (err) { return json(502, { error: (err as Error).message }); }
  }
  if (e.status !== 200) return json(502, { error: `upstream answered ${e.status}` });
  return new Response(e.body, { status: 200, headers: { ...cors, 'content-type': e.type, 'cache-control': 'public, max-age=300', 'x-firedata-cache': hit, 'x-firedata-fetched-at': e.at, 'x-firedata-upstream': new URL(up.url).host } });
}

const D = (globalThis as any).Deno;
if (D?.serve) D.serve((req: Request) => handle(req));
