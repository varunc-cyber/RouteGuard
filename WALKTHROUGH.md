# Seven-minute walkthrough

**0:00–0:40** Open the demo. Explain the dispatch question. Which route minimizes serious weather exposure for a loaded truck? Identify the simulated weather label and the three saved truck paths.

**0:40–1:35** Show the two cities, swap twice, explain local time and choose 25 miles. Calculate live routes. Compare distance and arrival time. Explain why the provider may return fewer than three alternatives.

**1:35–2:35** Restore the demo. Compare A and B. A is faster but has 75 high miles versus 50 on B. Neither has severe exposure. Point to C and its 75 severe miles. Select B and toggle Risk colors.

**2:35–3:40** Click a checkpoint row to open its map popup and read the wind, rain, snowfall and ETA. Show engine.py and explain how maneuver timing differs from assuming constant speed. Walk through the final partial segment and worse-endpoint rule.

**3:40–4:40** Switch between rain, wind and snow. Press play, pause, then drag to hour 48. Explain the difference between viewing all locations at one instant and comparing conditions at each arrival.

**4:40–5:30** Enter 42000 lb. Show the change in Route A severe miles. Explain the 35 mph override and why the cached trip avoids new weather requests.

**5:30–6:30** Show server.py and engine.py. Explain request batching, cache lifetime and lexicographic ranking. Run python -m unittest -v and highlight boundary and missing-weather tests.

**6:30–7:00** Show the phone screenshot. Mention rest breaks, provider limits and the need to confirm current road conditions before dispatch.

