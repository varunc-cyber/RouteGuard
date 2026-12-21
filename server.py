import json, os, time, secrets, math, hashlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import requests
from django.conf import settings

ROOT = Path(__file__).resolve().parent
settings.configure(
    DEBUG=False,
    # Cross-origin tile requests must identify the app without sharing trip URLs.
    SECURE_REFERRER_POLICY="strict-origin-when-cross-origin",
    SECRET_KEY=os.getenv("SECRET_KEY") or secrets.token_hex(),
    ALLOWED_HOSTS=os.getenv("HOSTS", "localhost,127.0.0.1").split(","),
    ROOT_URLCONF=__name__,
    MIDDLEWARE=[
        "django.middleware.security.SecurityMiddleware",
        "whitenoise.middleware.WhiteNoiseMiddleware",
        "django.middleware.gzip.GZipMiddleware",
    ],
    WHITENOISE_ROOT=ROOT / "dist",
    WHITENOISE_INDEX_FILE=True,
    CACHES={
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "OPTIONS": {"MAX_ENTRIES": 2500},
        }
    },
)
import django

django.setup()
from django.core.cache import cache
from django.core.wsgi import get_wsgi_application
from django.http import JsonResponse
from django.urls import path
from engine import sample, score, simulated

pool = ThreadPoolExecutor(4)
headers = {"User-Agent": "SpotterRouteGuard/1.0"}


def get(url, params, ttl=900):
    key = hashlib.sha256(str((url, params)).encode()).hexdigest()
    data = cache.get(key)
    if data is None:
        r = requests.get(url, params=params, headers=headers, timeout=(4, 14))
        r.raise_for_status()
        data = r.json()
        cache.set(key, data, ttl)
    return data


def search(q):
    data = get(
        "https://photon.komoot.io/api/",
        dict(q=q[:150], lang="en", limit=8, countrycode="us"),
    )
    results = []
    for f in data["features"]:
        p = f["properties"]
        street = " ".join(filter(None, [p.get("housenumber"), p.get("street")]))
        name = ", ".join(
            dict.fromkeys(
                filter(None, [p.get("name"), street, p.get("city"), p.get("state")])
            )
        )
        if name and p.get("countrycode", "").lower() == "us":
            results.append(dict(name=name, xy=f["geometry"]["coordinates"]))
    return results


def routing(coords):
    loc = [dict(lon=x, lat=y) for x, y in coords]
    payload = dict(locations=loc, costing="truck", alternates=2)
    data = get(
        os.getenv("ROUTER", "https://valhalla1.openstreetmap.de/route"),
        {"json": json.dumps(payload, separators=(",", ":"))},
    )
    return [r["trip"]["legs"][0] for r in [data, *data.get("alternates", [])][:3]]


def fetch_batch(batch):
    try:
        data = get(
            "https://api.open-meteo.com/v1/forecast",
            dict(
                longitude=",".join(str(x) for x, y in batch),
                latitude=",".join(str(y) for x, y in batch),
                hourly="wind_speed_10m,rain,snowfall",
                wind_speed_unit="mph",
                precipitation_unit="inch",
                timeformat="unixtime",
                forecast_days=8,
                past_days=1,
            ),
        )
        for xy, row in zip(batch, data if isinstance(data, list) else [data]):
            h = row["hourly"]
            cache.set(
                str(xy).replace(" ", ""),
                {
                    t: v if None not in v else None
                    for t, *v in zip(
                        h["time"], h["wind_speed_10m"], h["rain"], h["snowfall"]
                    )
                },
                900,
            )
    except (requests.RequestException, KeyError, TypeError):
        pass


def forecast(routes, departure, demo):
    points = [p for r in routes for p in r["points"]]

    def key(p):
        return tuple(round(c, 3) for c in p["xy"])

    if not demo:
        missing = list(
            dict.fromkeys(
                key(p)
                for p in points
                if not cache.has_key(str(key(p)).replace(" ", ""))
            )
        )
        list(
            pool.map(
                fetch_batch, [missing[i : i + 40] for i in range(0, len(missing), 40)]
            )
        )
    for p in points:
        if demo:
            p["hours"] = [simulated(p["xy"], h) for h in range(49)]
            p["weather"] = simulated(p["xy"], round(p["seconds"] / 3600))
        else:
            series = cache.get(str(key(p)).replace(" ", ""), {})

            def at(t):
                return series.get(int((t + 1800) // 3600) * 3600)

            p["hours"] = [at(departure + h * 3600) for h in range(49)]
            p["weather"] = at(departure + p["seconds"])


def api(req, action):
    def fail(msg, status=400):
        return JsonResponse({"error": msg}, status=status)

    bucket = "rate-%s-%s" % (req.META.get("REMOTE_ADDR"), int(time.time() / 60))
    cache.add(bucket, 0, 90)
    if cache.incr(bucket) > 100:
        return fail("Too many requests. Retry in a minute.", 429)
    try:
        if action == "search":
            return JsonResponse(search(req.GET["q"]), safe=False)
        if req.method != "POST" or req.content_type != "application/json":
            return fail("Expected JSON POST.")
        body = json.loads(req.body)
        load = float(body["load"])
        if not 0 <= load <= 200000:
            return fail("Enter cargo from 0 to 200,000 lb.")
        if action == "score":
            token = body["token"]
            result = cache.get("trip-" + token)
            if not result:
                return fail("Trip expired. Calculate again.")
        elif action == "plan":
            step, departure = body["step"], int(body["departure"])
            demo = body.get("demo") is True
            if (
                step not in (10, 25, 50)
                or not -900 <= departure - time.time() <= 5 * 86400
            ):
                return fail(
                    "Choose a departure within the next five days and a valid interval."
                )
            if demo:
                legs = json.loads((ROOT / "demo.json").read_text())
            else:
                coords = body["coords"]
                if (
                    len(coords) != 2
                    or coords[0] == coords[1]
                    or not all(-180 <= x <= 180 and -90 <= y <= 90 for x, y in coords)
                ):
                    return fail("Select two different locations.")
                legs = routing(coords)
            routes = [sample(leg, step) for leg in legs]
            forecast(routes, departure, demo)
            token = secrets.token_hex(16)
            result = dict(routes=routes, departure=departure, token=token, demo=demo)
            cache.set("trip-" + token, result, 1200)
        else:
            return fail("Unknown operation.", 404)
        result["best"] = score(result["routes"], load)
        return JsonResponse(dict(result, load=load))
    except requests.RequestException:
        return fail(
            "Provider unavailable or no truck route found. Retry or change locations.",
            502,
        )
    except (KeyError, TypeError, IndexError, ValueError, OverflowError):
        return fail("Check your trip details and try another route (0.05–4,000 mi).")


urlpatterns = [path("api/<str:action>", api)]
application = get_wsgi_application()
if __name__ == "__main__":
    from django.core.management import execute_from_command_line
    import sys

    execute_from_command_line(sys.argv)
