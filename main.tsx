import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  CircleHelp,
  ArrowDownUp,
  CalendarDays,
  Clock3,
  Weight,
  ArrowRight,
  ChevronDown,
  CloudRain,
  Wind,
  Snowflake,
  Play,
  Pause,
  Plus,
  Minus,
  Scan,
  Maximize,
  Minimize,
  X,
  Layers,
  RotateCcw,
  Check,
  LoaderCircle,
} from "lucide-react";
import workerUrl from "./node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { setWorkerUrl, Map, Marker, Popup, LngLatBounds } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "@fontsource-variable/inter";
import "./style.css";

setWorkerUrl(workerUrl);
type XY = [number, number];
type Place = { name: string; xy?: XY };
type Weather = [number, number, number] | null;
type Point = {
  mi: number;
  xy: XY;
  seconds: number;
  index: number;
  level: number;
  reason: string;
  weather: Weather;
  hours: Weather[];
};
type Trip = {
  line: XY[];
  points: Point[];
  mi: number;
  seconds: number;
  peak: number;
  avg: number | null;
  exposure: number[];
};
type Plan = {
  routes: Trip[];
  departure: number;
  token: string;
  best: number | null;
  demo: boolean;
  load: number;
  names: string[];
};
const defaults: Place[] = [
  { name: "Chicago, IL", xy: [-87.63, 41.878] },
  { name: "Kansas City, MO", xy: [-94.58, 39.1] },
];
const colors = ["#11aa75", "#edb114", "#f68024", "#e44048", "#812bb5"],
  risks = ["Low", "Moderate", "High", "Severe", "No travel"];
const routes = ["#7856b4", "#1261dc", "#007e83"],
  letters = "ABC";
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const date = (t: number) =>
  new Date(t * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const duration = (s: number) =>
  Math.floor(Math.round(s / 60) / 60) + "h " + (Math.round(s / 60) % 60) + "m";
function nextHour() {
  const d = new Date(Math.ceil(Date.now() / 3600000) * 3600000);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
async function api(path: string, body?: object, signal?: AbortSignal) {
  const res = await fetch("/api/" + path, {
    signal,
    ...(body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (!res.headers.get("content-type")?.includes("json"))
    throw Error("Server unavailable. Please retry.");
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
function Location({
  place,
  onChange,
  index,
}: {
  place: Place;
  onChange: (v: Place) => void;
  index: number;
}) {
  const [items, set] = useState<Place[]>([]),
    [active, focus] = useState(false),
    [hint, message] = useState("");
  const label = index ? "Destination" : "Origin";
  useEffect(() => {
    set([]);
    message("");
    if (!active || place.xy || place.name.trim().length < 3) return;
    const c = new AbortController();
    message("Searching…");
    const timer = setTimeout(
      () =>
        api("search?q=" + encodeURIComponent(place.name), undefined, c.signal)
          .then((v) => {
            set(v);
            message(v.length ? "" : "No US matches");
          })
          .catch(() => {
            if (!c.signal.aborted) message("Search unavailable");
          }),
      360,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [place, active]);
  return (
    <div
      className="location"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focus(false);
      }}
    >
      <i className={index ? "end" : "start"} />
      <input
        aria-label={label}
        placeholder={label}
        value={place.name}
        onFocus={(e) => {
          focus(true);
          e.target.select();
        }}
        onChange={(e) => onChange({ name: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Escape") focus(false);
          if (e.key === "Enter" && items.length) {
            e.preventDefault();
            onChange(items[0]);
          }
        }}
      />
      {active && (items.length > 0 || hint) && (
        <div className="results">
          {hint}
          {items.map((p, i) => (
            <button
              type="button"
              key={i}
              onClick={() => {
                onChange(p);
                focus(false);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function App() {
  const [places, setPlaces] = useState(defaults),
    [when, time] = useState(nextHour),
    [load, weight] = useState("35000"),
    [step, interval] = useState(25);
  const [changed, dirty] = useState(false);
  const [plan, set] = useState<Plan>(),
    [selected, select] = useState(1),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [help, guide] = useState(false);
  const [focusPoint, focus] = useState<{
    index: number;
    token: string;
    route: number;
  }>();
  const revision = useRef(0);
  async function calculate(demo = false) {
    const id = ++revision.current;
    wait(true);
    warn("");
    const depart = demo ? nextHour() : when;
    if (demo) {
      setPlaces(defaults);
      time(depart);
      weight("35000");
      interval(25);
    }
    try {
      if (!demo && places.some((p) => !p.xy))
        throw Error("Select both locations from search suggestions.");
      const data = await api("plan", {
        demo,
        coords: places.map((p) => p.xy),
        step: demo ? 25 : step,
        load: demo ? 35000 : +load,
        departure: +new Date(depart) / 1000,
      });
      if (id === revision.current) {
        dirty(false);
        set({
          ...data,
          names: (demo ? defaults : places).map((p) => p.name.split(",")[0]),
        });
        select(data.best ?? 0);
      }
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    calculate(true);
  }, []);
  useEffect(() => {
    if (
      !plan ||
      busy ||
      load === "" ||
      +load === plan.load ||
      +load > 200000 ||
      +load < 0
    )
      return;
    const c = new AbortController(),
      id = revision.current;
    const timer = setTimeout(
      () =>
        api("score", { token: plan.token, load: +load }, c.signal)
          .then((v) => {
            if (id === revision.current) {
              set({ ...v, names: plan.names });
              select(v.best ?? 0);
            }
          })
          .catch((e) => {
            if (!c.signal.aborted) warn(e.message);
          }),
      350,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [load, plan, busy]);
  return (
    <>
      <header>
        <div className="brand">
          <svg
            viewBox="0 0 44 32"
            width="42"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M0 29 15 3h8L8 29zm13 0L28 3h8L21 29zm13 0 8-14 8 14z" />
          </svg>
          RouteGuard
        </div>
        <div className="journey">
          {plan?.names[0]} <ArrowRight /> {plan?.names[1]}
        </div>
        <div className="spacer" />
        <button
          className="demo"
          title="Load sample trip"
          onClick={() => calculate(true)}
          disabled={busy}
        >
          <RotateCcw />
          {plan?.demo ? "Reset demo" : "Load demo"}
        </button>
        <button className="guide" onClick={() => guide(true)}>
          <CircleHelp />
          Guide
        </button>
      </header>
      <main>
        <aside>
          <form
            onChange={(e) => {
              if (e.target.id !== "load") dirty(true);
            }}
            onSubmit={(e) => {
              e.preventDefault();
              calculate();
            }}
          >
            <h1>Trip planner</h1>
            <div className="places">
              {places.map((p, i) => (
                <Location
                  key={i}
                  place={p}
                  index={i}
                  onChange={(v) =>
                    setPlaces(places.map((a, j) => (j === i ? v : a)))
                  }
                />
              ))}
              <button
                type="button"
                className="swap"
                title="Swap locations"
                onClick={() => {
                  dirty(true);
                  setPlaces([...places].reverse());
                }}
              >
                <ArrowDownUp />
              </button>
            </div>
            <label>
              Departure <small>{tz.replaceAll("_", " ")}</small>
            </label>
            <div className="row">
              {(["date", "time"] as const).map((type, i) => (
                <div className="field" key={type}>
                  {i ? <Clock3 /> : <CalendarDays />}
                  <input
                    required
                    aria-label={type}
                    type={type}
                    value={when.split("T")[i]}
                    onChange={(e) =>
                      time(
                        i
                          ? when.split("T")[0] + "T" + e.target.value
                          : e.target.value + "T" + when.split("T")[1],
                      )
                    }
                  />
                </div>
              ))}
            </div>
            <div className="row">
              <div>
                <label htmlFor="load">Cargo weight</label>
                <div className="field">
                  <Weight />
                  <input
                    id="load"
                    required
                    type="number"
                    value={load}
                    min="0"
                    max="200000"
                    onChange={(e) => weight(e.target.value)}
                  />
                  lb
                </div>
              </div>
              <div>
                <label>Checkpoint spacing</label>
                <div className="steps">
                  {[10, 25, 50].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={step === n}
                      onClick={() => {
                        dirty(true);
                        interval(n);
                      }}
                    >
                      {n} mi
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <button className="primary" disabled={busy}>
              {busy ? <LoaderCircle className="spin" /> : null}
              {busy ? "Checking routes…" : "Calculate routes"}
              <ArrowRight />
            </button>
            {error && <p role="alert">{error}</p>}
          </form>
          {plan && (
            <div className="log">
              <h2>
                Checkpoints{" "}
                <small>
                  Route {letters[selected]} ·{" "}
                  {plan.routes[selected].points.length} samples
                </small>
              </h2>
              <div className="columns">
                <span>Mile</span>
                <span>ETA</span>
                <span>Wind</span>
                <span>Risk</span>
              </div>
              <div className="rows" key={plan.token + selected}>
                {plan.routes[selected].points.map((p, j) => (
                  <button
                    key={j}
                    className="columns"
                    onClick={() => {
                      focus({ index: j, token: plan.token, route: selected });
                      if (innerWidth <= 850)
                        document.querySelector("article")?.scrollIntoView();
                    }}
                  >
                    <span>{Math.round(p.mi)}</span>
                    <span title={date(plan.departure + p.seconds)}>
                      {new Date(
                        (plan.departure + p.seconds) * 1000,
                      ).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span>
                      {p.weather ? Math.round(p.weather[0]) + " mph" : "–"}
                    </span>
                    <span>
                      <i style={{ background: colors[p.level] ?? "#999" }} />
                      {risks[p.level] ?? "Unknown"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
        {plan && (
          <Atlas
            plan={plan}
            selected={selected}
            select={(i) => {
              focus(undefined);
              select(i);
            }}
            focusPoint={focusPoint}
          />
        )}
        {plan && (
          <section>
            <div className="compare">
              <h2>Route comparison</h2>
              {changed && <span>Previous trip · recalculate to update</span>}
              <span className="source">
                {plan.demo
                  ? "Demo · simulated weather"
                  : "Open-Meteo · arrival forecast"}
              </span>
            </div>
            {plan.best === null && (
              <p role="alert">
                No recommendation. Check forecast gaps or no-travel warnings.
              </p>
            )}
            {plan.routes.length < 3 && (
              <p>Only {plan.routes.length} distinct route(s) returned.</p>
            )}
            <div className="comparisons">
              {plan.routes.map((r, i) => (
                <button
                  key={i}
                  className={"card " + (selected === i ? "chosen" : "")}
                  onClick={() => {
                    focus(undefined);
                    select(i);
                  }}
                  aria-pressed={selected === i}
                >
                  <div>
                    <b style={{ background: routes[i] }}>{letters[i]}</b>
                    <strong>{duration(r.seconds)}</strong>{" "}
                    <span>{Math.round(r.mi)} mi</span>
                    <span className="spacer" />
                    {plan.best === i && (
                      <span
                        className="best"
                        title="Ranked by severe miles, high miles, average risk, then travel time"
                      >
                        <Check />
                        Recommended
                      </span>
                    )}
                  </div>
                  <div className="sub">
                    ETA {date(plan.departure + r.seconds)}
                    <span className="spacer" />
                    <i style={{ background: colors[r.peak] ?? "#999" }} />
                    {risks[r.peak] ?? "Unknown"}
                  </div>
                  <div className="bar" aria-label="Risk along route">
                    {r.points.slice(1).map((p, j) => {
                      const a = r.points[j],
                        level =
                          Math.min(a.level, p.level) < 0
                            ? -1
                            : Math.max(a.level, p.level);
                      return (
                        <span
                          key={j}
                          title={
                            Math.round(a.mi) +
                            "–" +
                            Math.round(p.mi) +
                            " mi · " +
                            (risks[level] ?? "Unknown")
                          }
                          style={{
                            background: colors[level] ?? "#aaa",
                            width: ((p.mi - a.mi) / r.mi) * 100 + "%",
                          }}
                        />
                      );
                    })}
                  </div>
                  <div className="stats">
                    <span>
                      Severe <strong>{+r.exposure[3].toFixed(1)} mi</strong>
                    </span>
                    <span>
                      High <strong>{+r.exposure[2].toFixed(1)} mi</strong>
                    </span>
                    <span>
                      Avg risk <strong>{r.avg?.toFixed(2) ?? "–"}/4</strong>
                    </span>
                  </div>
                  {r.avg === null && <span>Incomplete forecast</span>}
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
      {help && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onClose={() => guide(false)}
        >
          <button style={{ float: "right" }} onClick={() => guide(false)}>
            <X />
          </button>
          <h2>Trip planner guide</h2>
          <p>
            Choose two US locations from search, a local departure within five
            days, cargo in pounds and a checkpoint interval. Calculate routes
            requests live truck routes and forecasts. Reset demo restores
            simulated weather.
          </p>
          <p>
            Choose a route and click a dot for its arrival forecast. Adjust
            weight to rescore. Each segment uses the worse endpoint. We exclude
            missing forecasts and no-travel routes, then minimize severe miles,
            high miles, average risk and travel time in order.
          </p>
          <p>
            The timeline shows one hour across all locations. It leaves arrival
            risk unchanged. Weather colors show relative intensity along sampled
            roads.
          </p>
          <p>
            Prototype only. Check official conditions, vehicle restrictions and
            required rest stops before travel.
          </p>
        </dialog>
      )}
    </>
  );
}

const layers = ["Wind", "Rain", "Snow", "Off"];
function Atlas({
  focusPoint,
  plan,
  selected,
  select,
}: {
  focusPoint?: { index: number; token: string; route: number };
  plan: Plan;
  selected: number;
  select: (i: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null),
    map = useRef<Map | null>(null);
  const lastFocus = useRef<typeof focusPoint>(undefined);
  const [ready, loaded] = useState(false),
    [hour, setHour] = useState(0),
    [play, playing] = useState(false),
    [layer, change] = useState(0),
    [full, expand] = useState(false),
    [risk, showRisk] = useState(false),
    [tileError, setError] = useState(false);
  const fit = () => {
    const bounds = new LngLatBounds();
    plan.routes.forEach((r) => r.line.forEach((x) => bounds.extend(x)));
    const w = container.current!.clientWidth;
    map.current?.fitBounds(bounds, {
      padding: {
        top: w < 720 ? 155 : 106,
        bottom: 90,
        left: w < 600 ? 48 : 95,
        right: w < 600 ? 48 : 95,
      },
      duration: 0,
    });
  };
  useEffect(() => {
    const m = (map.current = new Map({
      container: container.current!,
      center: [-91, 40],
      zoom: 5,
      style: {
        version: 8,
        sources: {
          base: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution: "© OpenStreetMap contributors",
          },
        },
        layers: [
          {
            id: "base",
            source: "base",
            type: "raster",
            paint: { "raster-saturation": -0.7, "raster-contrast": -0.06 },
          },
        ],
      },
    }));
    m.on("error", (e) => {
      if (e.error.message.includes("openstreetmap")) setError(true);
    });
    m.on("style.load", () => {
      const empty = { type: "FeatureCollection" as const, features: [] };
      for (const key of ["heat", "roads", "dots"])
        m.addSource(key, { type: "geojson", data: empty });
      m.addLayer({
        id: "heat",
        type: "heatmap",
        source: "heat",
        paint: {
          "heatmap-weight": ["get", "value"],
          "heatmap-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            42,
            8,
            100,
          ],
          "heatmap-opacity": 0.64,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(45,170,255,0)",
            0.18,
            "#76d4ff",
            0.4,
            "#4ae1ba",
            0.63,
            "#ffe860",
            0.84,
            "#ff9241",
            1,
            "#fa5353",
          ],
        },
      });
      for (const [id, width] of [
        ["outline", 9],
        ["roads", 5],
      ] as const)
        m.addLayer({
          id,
          type: "line",
          source: "roads",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": id === "outline" ? "white" : ["get", "color"],
            "line-width": ["+", width, ["get", "extra"]],
          },
        });
      m.addLayer({
        id: "dots",
        source: "dots",
        type: "circle",
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": ["get", "size"],
          "circle-stroke-color": "white",
          "circle-stroke-width": 2,
        },
      });
      for (const id of ["roads", "dots"]) {
        m.on("mouseenter", id, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", id, () => (m.getCanvas().style.cursor = ""));
      }
      loaded(true);
    });

    return () => {
      m.remove();
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    const observer = new ResizeObserver(() => {
      map.current?.resize();
      fit();
    });
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, [ready, plan.token, full]);
  useEffect(() => {
    setHour(0);
    playing(false);
  }, [plan.token]);
  useEffect(() => {
    if (!play) return;
    const timer = setInterval(() => setHour((h) => (h + 1) % 49), 700);
    return () => clearInterval(timer);
  }, [play]);
  useEffect(() => {
    if (!ready) return;
    const m = map.current!,
      markers: Marker[] = [],
      popup = new Popup({ offset: 12, maxWidth: "265px" });
    const lines: any[] = [],
      dots: any[] = [];
    function marker(xy: XY, label: string, color: string, action?: () => void) {
      const el = document.createElement("button");
      el.className = "pin" + (action ? "" : " endpoint");
      el.textContent = label;
      el.style.background = color;
      el.onclick = action ?? null;
      markers.push(
        new Marker({
          element: el,
          anchor: action ? "center" : "bottom",
          offset: action ? [0, -22] : [0, -6],
        })
          .setLngLat(xy)
          .addTo(m),
      );
    }
    const point = (p: Point, i: number, j: number) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: p.xy },
      properties: {
        i,
        j,
        size: i === selected ? 5 : 3.5,
        color: colors[p.level] ?? "#888",
      },
    });
    plan.routes
      .map((r, i) => ({ r, i }))
      .sort((a, b) => Number(a.i === selected) - Number(b.i === selected))
      .forEach(({ r, i }) => {
        r.points.forEach((p, j) => {
          dots.push(point(p, i, j));
          if (!j) return;
          const a = r.points[j - 1],
            level =
              Math.min(p.level, a.level) < 0 ? -1 : Math.max(p.level, a.level);
          lines.push({
            type: "Feature",
            properties: {
              i,
              color: risk ? (colors[level] ?? "#888") : routes[i],
              extra: i === selected ? 2 : 0,
            },
            geometry: {
              type: "LineString",
              coordinates: [
                a.xy,
                ...r.line.slice(a.index + 1, p.index + 1),
                p.xy,
              ],
            },
          });
        });
        if (r.points.length > 2)
          marker(
            r.points[Math.floor(r.points.length * 0.5)].xy,
            letters[i] + "   " + duration(r.seconds),
            routes[i],
            () => select(i),
          );
      });
    const pts = plan.routes[selected].points;
    marker(pts[0].xy, plan.names[0], "#182740");
    marker(pts[pts.length - 1].xy, plan.names[1], "#182740");
    m.getSource<any>("roads").setData({
      type: "FeatureCollection",
      features: lines,
    });
    m.getSource<any>("dots").setData({
      type: "FeatureCollection",
      features: dots,
    });
    function click(e: any) {
      const hits = m.queryRenderedFeatures(e.point, {
        layers: ["dots", "roads"],
      });
      if (!hits.length) return;
      const { i, j } = hits[0].properties;
      if (j === undefined) {
        select(i);
        return;
      }
      show(i, j);
    }
    function show(i: number, j: number) {
      const p = plan.routes[i].points[j],
        v = p.weather;
      popup
        .setLngLat(p.xy)
        .setHTML(
          `<strong>Route ${letters[i]} · Checkpoint ${j + 1} · ${p.mi.toFixed(1)} mi</strong><br>ETA ${date(plan.departure + p.seconds)}<hr>${v ? "Wind " + v[0] + " mph<br>Rain " + v[1] + " in/hr<br>Snow " + v[2] + " in/hr<br>" : ""}Cargo ${plan.load.toLocaleString()} lb<hr><strong style="color:${colors[p.level] ?? "#555"}">${risks[p.level] ?? "Unknown"}</strong><br>${p.reason}`,
        )
        .addTo(m);
    }
    if (
      lastFocus.current !== focusPoint &&
      focusPoint?.token === plan.token &&
      focusPoint.route === selected
    ) {
      lastFocus.current = focusPoint;
      const p = pts[focusPoint.index];
      m.easeTo({ center: p.xy, duration: 350 });
      show(selected, focusPoint.index);
    }
    m.on("click", click);
    return () => {
      m.off("click", click);
      popup.remove();
      markers.forEach((m) => m.remove());
    };
  }, [plan, ready, selected, risk, focusPoint]);
  useEffect(() => {
    if (!ready) return;
    const used = new Set<string>();
    const features = plan.routes.flatMap((r) =>
      r.points.flatMap((p, j) => {
        const v = p.hours[hour];
        const id = p.xy.map((c) => c.toFixed(2)).join();
        if (!v || layer === 3 || used.has(id)) return [];
        used.add(id);
        const span =
          (p.mi -
            (r.points[j - 1]?.mi ?? 0) +
            (r.points[j + 1]?.mi ?? p.mi) -
            p.mi) /
          50;
        return [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: p.xy },
            properties: {
              value:
                1.35 * span * Math.pow(v[layer] / [42, 0.55, 2][layer], 1.6),
            },
          },
        ];
      }),
    );
    map
      .current!.getSource<any>("heat")
      .setData({ type: "FeatureCollection", features });
  }, [ready, hour, layer, plan]);
  const Icon = [Wind, CloudRain, Snowflake, Layers][layer];
  return (
    <article className={full ? "full" : ""}>
      <div ref={container} className="map" />
      <div className="toolbar">
        <div className="floating layer">
          <Icon />
          {layers[layer]}
          <ChevronDown />
          <select
            aria-label="Weather layer"
            value={layer}
            onChange={(e) => change(+e.target.value)}
          >
            {layers.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <button
          className="floating"
          aria-pressed={risk}
          onClick={() => showRisk(!risk)}
        >
          <Layers />
          Risk colors {risk && <Check />}
        </button>
      </div>
      <div className="tools floating">
        {[
          [
            full ? Minimize : Maximize,
            () => expand(!full),
            "Toggle fullscreen",
          ],
          [Scan, fit, "Fit routes"],
          [Plus, () => map.current?.zoomIn(), "Zoom in"],
          [Minus, () => map.current?.zoomOut(), "Zoom out"],
        ].map(([I, fn, name]: any) => (
          <button key={name} title={name} onClick={fn}>
            <I />
          </button>
        ))}
      </div>
      <div className="legend">
        <strong>Risk</strong>
        {risks.map((v, i) => (
          <span key={v}>
            <i style={{ background: colors[i] }} />
            {v}
          </span>
        ))}
      </div>
      {tileError && (
        <div className="failure">Some map tiles could not load.</div>
      )}
      <div className="timeline">
        {layer !== 3 && (
          <div className="intensity">
            {layers[layer]} intensity <span>Light</span>
            <i /> Strong
          </div>
        )}
        <div>
          <Clock3 />
          <strong>48h forecast</strong>
          <span className="spacer" />
          <small>
            {date(plan.departure + hour * 3600)} · +{hour}h
          </small>
        </div>
        <div>
          <button
            title={play ? "Pause" : "Play"}
            onClick={() => playing(!play)}
          >
            {play ? <Pause /> : <Play />}
          </button>
          <div className="slider">
            <input
              aria-label="Forecast hour"
              type="range"
              min="0"
              max="48"
              value={hour}
              onChange={(e) => {
                playing(false);
                setHour(+e.target.value);
              }}
            />
            <div>
              {[0, 6, 12, 18, 24, 30, 36, 42, 48].map((h) => (
                <span key={h}>{h ? "+" + h + "h" : "Start"}</span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
