# firedata

A read-only proxy for the public fire danger sources the Briefings and
Wildland Fire pages read (`js/nfdrsfeeds.js`). The page asks each source
directly first and comes here only when that fails, so the toolkit still works
while this function is not deployed; the values that need it then show as
"not available" and are left for the user to type.

Checked 2026-12-10 with an `Origin` header:

| Source | Browser direct? | Needs this proxy for |
|---|---|---|
| `twc.tamu.edu/tfs/rawsd/` (TFS station table CSV, Day 2 and 3 KMZ) | No CORS header | the CSV (used only when the TFS station map fails) and the Day 2 and 3 levels |
| `twcgis.tamu.edu` FireDangerMaps (identify, station layer 12) | Yes (echoes the origin) | backup |
| FEMS daily summary CSV | Yes (echoes the origin) | backup |
| FEMS GraphQL (station list, percentile levels) | Yes (`*`) | backup |
| NWCG 7-day SFP | Yes (echoes the origin) | backup; the server is unreliable |

## What it accepts

GET only. `src` names the source; every other parameter is checked against a
fixed pattern and the upstream URL is built here. A raw URL is never accepted.

| `src` | Parameters | Upstream |
|---|---|---|
| `tfs-csv` | `kind` = `fcst` or `obs` | `twc.tamu.edu/tfs/rawsd/tx_nfdr_<kind>.csv` |
| `tfs-kmz` | `day` = 1, 2 or 3 | `twc.tamu.edu/tfs/rawsd/Forecast_Fire_Danger_Day_<day>.kmz` (returned as is; the page unzips it) |
| `twcgis-identify` | `lat`, `lon` | FireDangerMaps `identify`, layers 0 and 14 to 20 |
| `twcgis-stations` | `layer` = 2 or 12 | FireDangerMaps station layer query |
| `fems-csv` | `stations` = 1 to 10 station numbers | FEMS `download-nfdr-daily-summary`, `-5Days7Days`, fuel model Y |
| `fems-meta` | none | FEMS GraphQL `stationMetaData` (RAWS), fixed query |
| `fems-pct` | `station` = one station number | FEMS GraphQL `percentileLevels`, fuel model Y, 2006-2025, fixed query |
| `sfp` | `day` = 1 to 7, `lat`, `lon` | NWCG `outlooks_forecast` layer day-1, point query |

Upstream timeout 10 s (30 s for `fems-pct`: FEMS takes about 26 s the first
time it works out a station's percentiles), one retry on a timeout, network
error or 5xx, 5 MB size cap, redirects refused. Answers are kept in memory:
TFS CSV and KMZ for 1 hour, everything else for 15 minutes (per function
instance; a cold start begins empty). The upstream content type is passed
through. Errors come back as JSON `{ "error": "..." }` with 400 (bad
parameters), 403 (origin not allowed), 405 (not GET) or 502 (upstream failed).

## Environment

Optional (set with `supabase secrets set NAME=value`):

- `ALLOWED_ORIGINS`: comma-separated origins allowed to read the answers, for
  example `https://paulfayres-dev.github.io,https://emtoolkit.example.org`.
  If not set: `https://paulfayres-dev.github.io` and `http://localhost` or
  `http://127.0.0.1` on any port. A request with any other `Origin` gets 403.
  Requests with no `Origin` (curl, servers) are answered: everything behind it
  is public data, and the allowlist of upstream URLs is what keeps it from
  being an open proxy.

No other secrets. It touches no database.

## Deploy

```
supabase functions deploy firedata --project-ref ocpbrjypciqerbdlchue --no-verify-jwt
```

`--no-verify-jwt` because the page calls it with a plain GET and no sign-in
(the data is public). Check it after deploying:

```
curl -s -H 'Origin: https://paulfayres-dev.github.io' \
  'https://ocpbrjypciqerbdlchue.supabase.co/functions/v1/firedata?src=tfs-csv&kind=fcst' | head -3
```

Tests: `node test/nfdrs.test.mjs` imports `index.ts` (Node strips the types)
and checks the allowlist, CORS, the cache and the size cap with a mocked fetch.
