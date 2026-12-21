import requests, json, time

out = []
for lat, lon in [(41.59, -93.62), (39.93, -91.4), (38.63, -90.2)]:
    r = requests.get(
        "https://valhalla1.openstreetmap.de/route",
        params={
            "json": json.dumps(
                dict(
                    costing="truck",
                    locations=[
                        dict(lat=41.878, lon=-87.63),
                        dict(lat=lat, lon=lon, type="via"),
                        dict(lat=39.1, lon=-94.58),
                    ],
                ),
                separators=(",", ":"),
            )
        },
        headers={"User-Agent": "SpotterRouteGuard/1.0"},
        timeout=15,
    )
    print(r.status_code, r.text[:150])
    l = r.json()["trip"]["legs"][0]
    out.append(
        dict(
            shape=l["shape"],
            maneuvers=[
                {k: m[k] for k in ["begin_shape_index", "end_shape_index", "time"]}
                for m in l["maneuvers"]
            ],
        )
    )
    time.sleep(1)
json.dump(out, open("demo.json", "w"))
