import os

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "spotter.settings")
import django

django.setup()
from datetime import UTC, datetime

from routing.service import compare_routes

comparison = compare_routes(
    (41.8781, -87.6298), (39.7684, -86.1581), datetime.now(UTC), 32000, 25
)
for route in comparison["routes"]:
    print(
        f"Route {route['id'] + 1}: {route['miles']:.1f} mi; {route['duration_seconds'] / 60:.1f} min; {len(route['checkpoints'])} checkpoints; eligible={route['summary']['eligible']}; unknown miles={route['summary']['unknown_miles']:.1f}"
    )
print("Recommendation:", comparison["recommended_id"])
assert len(comparison["routes"]) == 3
assert all(r["summary"]["unknown_miles"] == 0 for r in comparison["routes"])
