import json, os, time, secrets, hashlib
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
    INSTALLED_APPS=["django.contrib.staticfiles", "rest_framework"],
    STATIC_URL="/static/",
    WHITENOISE_USE_FINDERS=True,
    TEMPLATES=[
        {"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True}
    ],
    REST_FRAMEWORK={
        "DEFAULT_AUTHENTICATION_CLASSES": [],
        "UNAUTHENTICATED_USER": None,
        "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
        "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.AnonRateThrottle"],
        "DEFAULT_THROTTLE_RATES": {"anon": "100/min"},
    },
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
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.reverse import reverse
from api_inputs import SearchInput, PlanInput, ScoreInput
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


class RouteAPI(APIView):
    def handle_exception(self, exc):
        response = super().handle_exception(exc)
        details = response.data
        first = details
        while isinstance(first, (list, dict)) and first:
            first = next(iter(first.values())) if isinstance(first, dict) else first[0]
        response.data = {"error": str(first), "details": details}
        return response

    def validated(self, data):
        serializer = self.serializer_class(data=data)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data


class ApiRoot(RouteAPI):
    """RouteGuard truck planning API. Use GET for location search and JSON POST for planning and rescoring."""

    def get(self, request):
        return Response(
            {
                "search": reverse("search", request=request) + "?q=Chicago",
                "plan": reverse("plan", request=request),
                "score": reverse("score", request=request),
                "demo_payload": {
                    "demo": True,
                    "load": 35000,
                    "step": 25,
                    "departure": int(time.time()) + 3600,
                },
            }
        )


class LocationSearch(RouteAPI):
    """GET with query parameter q for US locations and longitude/latitude pairs."""

    serializer_class = SearchInput

    def get(self, request):
        query = self.validated(request.query_params)
        try:
            return Response(search(query["q"]))
        except (requests.RequestException, KeyError, TypeError, ValueError):
            return Response(
                {"error": "Location provider unavailable. Retry later."}, status=502
            )


def scored(result, load):
    return Response(dict(result, best=score(result["routes"], load), load=load))


class TripPlan(RouteAPI):
    """POST JSON with coords as two [longitude, latitude] pairs, departure in Unix seconds, load in lb and step in miles (10, 25 or 50). Set demo to true to use sample routes and simulated weather instead of coordinates."""

    serializer_class = PlanInput

    def get(self, request):
        return Response(
            {
                "method": "POST",
                "example": {
                    "demo": True,
                    "load": 35000,
                    "step": 25,
                    "departure": int(time.time()) + 3600,
                },
            }
        )

    def post(self, request):
        data = self.validated(request.data)
        demo, departure = data["demo"], data["departure"]
        try:
            legs = (
                json.loads((ROOT / "demo.json").read_text())
                if demo
                else routing(data["coords"])
            )
            routes = [sample(leg, data["step"]) for leg in legs]
            forecast(routes, departure, demo)
        except (requests.RequestException, KeyError, IndexError, TypeError):
            return Response(
                {
                    "error": "Provider unavailable or no truck route found. Retry or change locations."
                },
                status=502,
            )
        except (ValueError, OverflowError):
            return Response(
                {"error": "Choose a truck route between 0.05 and 4,000 miles."},
                status=400,
            )
        token = secrets.token_hex(16)
        result = dict(routes=routes, departure=departure, token=token, demo=demo)
        cache.set("trip-" + token, result, 1200)
        return scored(result, data["load"])


class TripScore(RouteAPI):
    """POST JSON with token from a plan response and new load in lb. Plans expire after 20 minutes."""

    serializer_class = ScoreInput

    def get(self, request):
        return Response(
            {
                "method": "POST",
                "example": {
                    "token": "Paste the token from /api/plan here",
                    "load": 42000,
                },
            }
        )

    def post(self, request):
        data = self.validated(request.data)
        result = cache.get("trip-" + data["token"])
        if result is None:
            return Response({"error": "Trip expired. Calculate again."}, status=404)
        return scored(result, data["load"])


urlpatterns = [
    path("api/", ApiRoot.as_view(), name="api"),
    path("api/search", LocationSearch.as_view(), name="search"),
    path("api/plan", TripPlan.as_view(), name="plan"),
    path("api/score", TripScore.as_view(), name="score"),
]
application = get_wsgi_application()
if __name__ == "__main__":
    from django.core.management import execute_from_command_line
    import sys

    execute_from_command_line(sys.argv)
