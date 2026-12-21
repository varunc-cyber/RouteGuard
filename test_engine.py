import unittest
import polyline
from engine import risk, sample, score


class Rules(unittest.TestCase):
    def test_limits(self):
        for col, values in enumerate(
            [
                [24.9, 25, 35, 45, 55],
                [0.09, 0.1, 0.25, 0.5, 1.01],
                [0.49, 0.5, 1, 2, 3.01],
            ]
        ):
            for expected, v in enumerate(values):
                readings = [0] * 3
                readings[col] = v
                self.assertEqual(risk(readings, 0)[0], expected)
        self.assertEqual(risk([0, 1, 3], 0)[0], 3)

    def test_load(self):
        for w, l, r in [
            (35, 40000, 2),
            (35, 40001, 3),
            (45, 30000, 3),
            (45, 30001, 4),
            (55, 0, 4),
        ]:
            self.assertEqual(risk([w, 0, 0], l)[0], r)
        self.assertEqual(risk([35, 1.1, 0], 44000)[0], 4)

    def test_maneuvers(self):
        leg = dict(
            shape=polyline.encode([(0, 0), (0, 1), (1, 1)], precision=6),
            maneuvers=[
                dict(begin_shape_index=0, end_shape_index=1, time=100),
                dict(begin_shape_index=1, end_shape_index=2, time=300),
            ],
        )
        r = sample(leg, 50)
        self.assertEqual([p["seconds"] for p in r["points"]], [0, 72, 234, 400])
        self.assertAlmostEqual(r["points"][2]["xy"][0], 1)
        self.assertEqual(r["points"][-1]["mi"], r["mi"])

    def test_ranking(self):
        def trip(w, seconds=100):
            return dict(
                seconds=seconds,
                mi=30,
                points=[
                    dict(mi=m, weather=None if v is None else [v, 0, 0])
                    for m, v in zip([0, 25, 30], [0, 0, w])
                ],
            )

        routes = [trip(None), trip(55)]
        self.assertIsNone(score(routes, 10000))
        routes.extend([trip(45), trip(35), trip(30), trip(30, 90)])
        self.assertEqual(score(routes, 10000), 5)
        self.assertEqual(routes[2]["exposure"][3], 5)
        self.assertAlmostEqual(routes[3]["avg"], 1 / 3)
        self.assertEqual(score(routes[:4], 10000), 3)

    def test_cached_demo(self):
        import server
        from django.test import Client

        client = Client(HTTP_HOST="localhost")
        r = client.post(
            "/api/plan",
            dict(demo=True, departure=int(server.time.time()), load=35000, step=25),
            content_type="application/json",
        ).json()
        self.assertEqual(r["best"], 1)
        v = client.post(
            "/api/score",
            dict(token=r["token"], load=42000),
            content_type="application/json",
        ).json()
        self.assertGreater(v["routes"][0]["exposure"][3], r["routes"][0]["exposure"][3])
        self.assertEqual(len(v["routes"][0]["points"][0]["hours"]), 49)
