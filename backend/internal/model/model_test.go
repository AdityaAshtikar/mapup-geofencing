package model_test

import (
	"testing"

	"mapup-geofencing/internal/model"
)

func TestValidCategories(t *testing.T) {
	expectedCategories := []string{
		model.CategoryDeliveryZone,
		model.CategoryRestrictedZone,
		model.CategoryTollZone,
		model.CategoryCustomerArea,
	}

	for _, cat := range expectedCategories {
		if !model.ValidCategories[cat] {
			t.Errorf("expected category '%s' to be valid", cat)
		}
	}

	if model.ValidCategories["unknown_zone"] {
		t.Error("expected 'unknown_zone' to be invalid")
	}
}

func TestValidEventTypes(t *testing.T) {
	expectedTypes := []string{
		model.EventTypeEntry,
		model.EventTypeExit,
		model.EventTypeBoth,
	}

	for _, et := range expectedTypes {
		if !model.ValidEventTypes[et] {
			t.Errorf("expected event type '%s' to be valid", et)
		}
	}

	if model.ValidEventTypes["invalid_event"] {
		t.Error("expected 'invalid_event' to be invalid")
	}
}
