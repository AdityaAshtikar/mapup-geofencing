package service

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"mapup-geofencing/internal/model"
)

func testEvent() model.AlertEvent {
	return model.AlertEvent{
		EventID:   "evt_test",
		EventType: "entry",
		Timestamp: time.Date(2025, 1, 15, 10, 35, 0, 0, time.UTC),
		Vehicle:   model.AlertVehicle{VehicleID: "veh_test", VehicleNumber: "TEST-1", DriverName: "Test Driver"},
		Geofence:  model.AlertGeofence{GeofenceID: "geo_test", GeofenceName: "Test Zone", Category: "restricted_zone"},
		Location:  model.AlertLocation{Latitude: 37.7, Longitude: -122.4},
	}
}

func waitForClient(t *testing.T, hub *AlertHub) *websocketClient {
	t.Helper()
	client := &websocketClient{send: make(chan model.AlertEvent, clientQueueCapacity), done: make(chan struct{}), hub: hub}
	ack := make(chan bool, 1)
	select {
	case hub.register <- hubRegistration{client: client, ack: ack}:
	case <-time.After(time.Second):
		t.Fatal("timed out registering test client")
	}
	select {
	case registered := <-ack:
		if !registered {
			t.Fatal("hub rejected test client")
		}
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for hub registration")
	}
	t.Cleanup(func() { hub.remove(client) })
	return client
}

func TestAlertHubBroadcastsToMultipleWebSocketClients(t *testing.T) {
	hub := NewAlertHub(nil)
	defer hub.Close()
	server := httptest.NewServer(hub)
	defer server.Close()

	wsURL := "ws" + strings.TrimPrefix(server.URL, "http")
	first, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	if err != nil {
		t.Fatalf("failed to connect first client: %v", err)
	}
	defer first.Close()
	second, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	if err != nil {
		t.Fatalf("failed to connect second client: %v", err)
	}
	defer second.Close()
	waitForConnectedClients(t, hub, 2)

	event := testEvent()
	if !hub.Publish(event) {
		t.Fatal("hub unexpectedly rejected event")
	}
	for _, connection := range []*websocket.Conn{first, second} {
		_ = connection.SetReadDeadline(time.Now().Add(2 * time.Second))
		var got map[string]any
		if err := connection.ReadJSON(&got); err != nil {
			t.Fatalf("failed to read event: %v", err)
		}
		for _, field := range []string{"event_id", "event_type", "timestamp", "vehicle", "geofence", "location"} {
			if _, ok := got[field]; !ok {
				t.Errorf("WebSocket message is missing %q: %v", field, got)
			}
		}
		encoded, _ := json.Marshal(got)
		if !strings.Contains(string(encoded), "evt_test") {
			t.Errorf("unexpected event payload: %s", encoded)
		}
	}
}

func TestAlertHubRemovesDisconnectedClients(t *testing.T) {
	hub := NewAlertHub(nil)
	defer hub.Close()
	client := waitForClient(t, hub)

	hub.remove(client)
	waitForConnectedClients(t, hub, 0)
	select {
	case <-client.done:
	case <-time.After(time.Second):
		t.Fatal("hub did not remove disconnected client")
	}
	if !hub.Publish(testEvent()) {
		t.Fatal("broadcast should continue after a client disconnects")
	}
}

func waitForConnectedClients(t *testing.T, hub *AlertHub, expected int) {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if hub.ConnectedClients() == expected {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatalf("expected %d connected clients, got %d", expected, hub.ConnectedClients())
}

func TestAlertHubDisconnectsSlowClient(t *testing.T) {
	hub := NewAlertHub(nil)
	defer hub.Close()
	client := waitForClient(t, hub)
	for i := 0; i < cap(client.send); i++ {
		client.send <- testEvent()
	}

	if !hub.Publish(testEvent()) {
		t.Fatal("hub unexpectedly rejected event")
	}
	select {
	case <-client.done:
	case <-time.After(time.Second):
		t.Fatal("hub did not disconnect slow client")
	}
}

func TestAlertHubRejectsUnapprovedOrigins(t *testing.T) {
	hub := NewAlertHub([]string{"http://localhost:5173"})
	defer hub.Close()
	server := httptest.NewServer(hub)
	defer server.Close()
	wsURL := "ws" + strings.TrimPrefix(server.URL, "http")
	requestHeader := make(map[string][]string)
	requestHeader["Origin"] = []string{"http://evil.example"}
	_, response, err := websocket.DefaultDialer.Dial(wsURL, requestHeader)
	if err == nil {
		t.Fatal("expected disallowed WebSocket origin to be rejected")
	}
	if response == nil || response.StatusCode != 403 {
		t.Fatalf("expected HTTP 403 for disallowed origin, got response %#v", response)
	}
}
