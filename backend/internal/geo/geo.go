package geo

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

// CoordinatesToPolygonWKT converts API coordinates [[lat, lng], ...]
// to PostGIS WKT format: POLYGON((lng1 lat1, lng2 lat2, ...))
// swapping [latitude, longitude] to [longitude, latitude] as required by PostGIS.
func CoordinatesToPolygonWKT(coords [][]float64) string {
	points := make([]string, len(coords))
	for i, c := range coords {
		latStr := strconv.FormatFloat(c[0], 'f', -1, 64)
		lngStr := strconv.FormatFloat(c[1], 'f', -1, 64)
		// PostGIS expects: <longitude> <latitude>
		points[i] = fmt.Sprintf("%s %s", lngStr, latStr)
	}
	return fmt.Sprintf("POLYGON((%s))", strings.Join(points, ", "))
}

type geoJSONPolygon struct {
	Type        string        `json:"type"`
	Coordinates [][][]float64 `json:"coordinates"` // [ring][point][lng, lat]
}

// GeoJSONToCoordinates converts PostGIS ST_AsGeoJSON output back to API coordinates [[lat, lng], ...]
// swapping [longitude, latitude] from GeoJSON back to [latitude, longitude] for the API response.
func GeoJSONToCoordinates(geoJSONStr string) ([][]float64, error) {
	var g geoJSONPolygon
	if err := json.Unmarshal([]byte(geoJSONStr), &g); err != nil {
		return nil, fmt.Errorf("failed to parse GeoJSON polygon: %w", err)
	}

	if len(g.Coordinates) == 0 || len(g.Coordinates[0]) == 0 {
		return [][]float64{}, nil
	}

	exteriorRing := g.Coordinates[0]
	result := make([][]float64, len(exteriorRing))
	for i, pt := range exteriorRing {
		if len(pt) < 2 {
			continue
		}
		// pt[0] is longitude, pt[1] is latitude in GeoJSON -> map to [lat, lng]
		result[i] = []float64{pt[1], pt[0]}
	}

	return result, nil
}
