import math
import time

from rest_framework import serializers


class SearchInput(serializers.Serializer):
    q = serializers.CharField(max_length=150)


class CargoInput(serializers.Serializer):
    load = serializers.FloatField(min_value=0, max_value=200000)

    def validate_load(self, value):
        if not math.isfinite(value):
            raise serializers.ValidationError("Enter a finite cargo weight.")
        return value


class ScoreInput(CargoInput):
    token = serializers.RegexField(r"^[0-9a-f]{32}$")


class PlanInput(CargoInput):
    demo = serializers.BooleanField(default=False)
    step = serializers.ChoiceField(choices=[10, 25, 50])
    departure = serializers.IntegerField()
    coords = serializers.ListField(
        required=False,
        min_length=2,
        max_length=2,
        child=serializers.ListField(
            min_length=2, max_length=2, child=serializers.FloatField()
        ),
    )

    def to_internal_value(self, data):
        # Resetting the demo ignores any unfinished searches in the planner.
        if isinstance(data, dict) and data.get("demo") is True:
            data = {k: v for k, v in data.items() if k != "coords"}
        return super().to_internal_value(data)

    def validate_departure(self, value):
        if not -900 <= value - time.time() <= 5 * 86400:
            raise serializers.ValidationError(
                "Choose a departure within the next five days."
            )
        return value

    def validate(self, data):
        if not data["demo"]:
            coords = data.get("coords")
            if (
                not coords
                or coords[0] == coords[1]
                or not all(-180 <= x <= 180 and -90 <= y <= 90 for x, y in coords)
            ):
                raise serializers.ValidationError(
                    "Select two different valid locations."
                )
        return data
