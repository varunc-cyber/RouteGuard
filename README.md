# RouteGuard

A US truck trip planner built with React, TypeScript, MapLibre GL, Vite and Django REST Framework. This assessment prototype compares sampled weather exposure. It cannot guarantee road safety.

**[Watch the RouteGuard demo on Loom](https://www.loom.com/share/23b56f87a127452ca931182cfd061904)**

![Planner with simulated weather](dashboard.png)

[Phone layout](mobile.png) · [Walkthrough script](WALKTHROUGH.md)

## Run locally

Use Python 3.10–3.13, Node 24 and Chrome. In PowerShell, from this directory, run

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
npm.cmd run build
.venv\Scripts\python.exe server.py runserver 127.0.0.1:8000
```

Open http://127.0.0.1:8000. For frontend development run npm run dev in another terminal and use the Vite URL. Restart Django after rebuilding static files. No database or API key is required for the default demo. Basemap tiles, address suggestions and live calculations need internet.

Run python -m unittest -v in the activated environment. With Django running on port 8000, npm run smoke exercises desktop and phone views, playback and live routing in Chrome and refreshes both screenshots.

## Try it

The opening Chicago to Kansas City trip uses saved Valhalla truck geometries via Des Moines, Quincy and St. Louis and synthetic moving weather. Run fetch_demo.py only to regenerate these geometries. Set cargo to 42000 lb and watch Route A gain severe miles. Click a route card, then a checkpoint. Play through the next 48 hours or switch layers. The timeline shows simultaneous relative intensity at sampled positions. It does not change the ETA-based recommendation. For live conditions click Calculate routes. Select suggestions when editing either endpoint. Times use the browser timezone.

## Data flow and API

Open [the browsable Django REST API](http://127.0.0.1:8000/api/) on the same server as the dashboard. GET on plan or score shows an example payload. Paste the example into the JSON editor and use POST to calculate. JSON clients can send Accept application/json. Validation failures include an error message and field details. The anonymous throttle allows 100 requests per minute per client IP.


```mermaid
flowchart LR
 React --> Django
 Django --> Photon
 Django --> Valhalla
 Valhalla --> Sampling
 Sampling --> OpenMeteo
 OpenMeteo --> Risk
 Risk --> Ranking
 Ranking --> MapLibre
```

- GET /api/search?q=Chicago returns US names and [longitude, latitude] pairs via Photon.
- POST /api/plan accepts JSON with coords (two pairs), departure (Unix seconds within five days), load (lb), step (10, 25 or 50 miles) and optional demo boolean. Returns routes with shapes, maneuver-based checkpoint ETAs, hourly arrays of [wind mph, rain inches, snow inches], exposure miles, and a zero-based best index or null. Up to two alternatives are requested. Coverage varies.
- POST /api/score takes the returned token and a new load. The trip cache lasts 20 minutes. Weather requests are deduplicated to three decimal places, batched in groups of 40 and cached for 15 minutes with four concurrent workers. MapLibre reuses the map and updates GeoJSON during playback.

## Model assumptions

Distances use cumulative great-circle distances along decoded road vertices. Each maneuver's seconds are apportioned by distance. Both endpoints and the last partial interval are included. Open-Meteo is sampled at the nearest UTC hour. Rain and snowfall use hourly totals, wind uses 10 m speed. The map uses a relative kernel density visualization, so nearby samples can amplify intensity. Gaps are omitted. Click dots for numeric arrival readings.

|Level|Wind mph|Rain in/h|Snow in/h|
|---|---|---|---|
|0 Low|<25|<0.10|<0.5|
|1 Moderate|25–<35|0.10–<0.25|0.5–<1|
|2 High|35–<45|0.25–<0.50|1–<2|
|3 Severe|45–<55|0.50–1 inclusive|2–3 inclusive|
|4 No travel|≥55|>1|>3|

Wind from 35 to under 45 becomes severe above 40,000 lb. From 45 to under 55 it becomes no travel above 30,000 lb. The highest condition wins. Each segment takes its worse endpoint. Average equals the sum of level times miles divided by total miles. Missing forecasts and no-travel routes are ineligible. Rank by severe miles, high miles, average and duration in that order.

Cargo affects risk only. Valhalla uses default truck settings without vehicle-specific restrictions, scheduled breaks or departure-specific traffic. Validate permits, closures, vehicle dimensions, rest requirements and conditions independently. Sampling can miss hazards.

## Deployment

The Dockerfile builds Vite and serves the result with WhiteNoise and Django under one threaded Gunicorn worker. Use the Render blueprint from a connected repository. Set HOSTS to the exact public hostname, comma-separated for multiple domains. Set a random SECRET_KEY when running outside Render. PORT defaults to 8000. ROUTER optionally overrides the Valhalla route endpoint. Keep one worker for in-memory trip tokens. Move to a shared cache before scaling. Use HTTPS and edge throttling. Validate search, live routing, tile loading and playback on the deployed host before sharing.

Public demo services have capacity and usage restrictions. Arrange suitable hosting and licenses before wider deployment. Data and services include [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [Valhalla](https://valhalla.github.io/valhalla/), [Photon](https://photon.komoot.io/) and [Open-Meteo](https://open-meteo.com/). Searches and route coordinates go to these providers.
