import unittest
from unittest.mock import patch
import server
from django.test import Client


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.client = Client(HTTP_HOST="localhost")

    def test_browser_and_json_index(self):
        page = self.client.get("/api/", HTTP_ACCEPT="text/html")
        self.assertIn(b"/api/plan", page.content)
        demo = self.client.get("/api/").json()["demo_payload"]
        result = self.client.post("/api/plan", demo, content_type="application/json")
        self.assertEqual(len(result.json()["routes"]), 3)

    def test_bad_requests(self):
        data = self.client.get("/api/").json()["demo_payload"]
        for change in (
            dict(step=20),
            dict(load=-1),
            dict(departure=0),
            dict(demo=False, coords=[[182, 20], [2, 3]]),
        ):
            response = self.client.post(
                "/api/plan", {**data, **change}, content_type="application/json"
            )
            self.assertEqual(response.status_code, 400)
            self.assertIn("error", response.json())
        self.assertEqual(
            self.client.post(
                "/api/score",
                {"load": 12000, "token": "a" * 32},
                content_type="application/json",
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                "/api/plan", "{", content_type="application/json"
            ).status_code,
            400,
        )
        self.assertEqual(self.client.post("/api/search", {}).status_code, 405)

    @patch.object(server, "search", return_value=[{"name": "Chicago", "xy": [-87, 41]}])
    def test_search(self, provider):
        self.assertEqual(self.client.get("/api/search").status_code, 400)
        self.assertEqual(
            self.client.get("/api/search?q=Chicago").json(), provider.return_value
        )
        provider.assert_called_once_with("Chicago")
