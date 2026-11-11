package geo_test

import (
	"reflect"
	"testing"

	"mapup-geofencing/internal/geo"
)

func TestCoordinatesToPolygonWKT(t *testing.T) {
	coords := [][]float64{
		{37.7749, -122.4194},
		{37.7849, -122.4194},
		{37.7849, -122.4094},
		{37.7749, -122.4094},
		{37.7749, -122.4194},
	}

	wkt := geo.CoordinatesToPolygonWKT(coords)
	expected := "POLYGON((-122.4194 37.7749, -122.4194 37.7849, -122.4094 37.7849, -122.4094 37.7749, -122.4194 37.7749))"

	if wkt != expected {
		t.Fatalf("expected:\n%s\ngot:\n%s", expected, wkt)
	}
}

func TestGeoJSONToCoordinates(t *testing.T) {
	geoJSON := `{"type":"Polygon","coordinates":[[[-122.4194,37.7749],[-122.4194,37.7849],[-122.4094,37.7849],[-122.4094,37.7749],[-122.4194,37.7749]]]}`

	coords, err := geo.GeoJSONToCoordinates(geoJSON)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	expected := [][]float64{
		{37.7749, -122.4194},
		{37.7849, -122.4194},
		{37.7849, -122.4094},
		{37.7749, -122.4094},
		{37.7749, -122.4194},
	}

	if !reflect.DeepEqual(coords, expected) {
		t.Fatalf("expected %+v, got %+v", expected, coords)
	}
}
