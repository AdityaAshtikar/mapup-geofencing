package service

import (
	"log"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	"mapup-geofencing/internal/model"
)

const (
	hubBroadcastCapacity = 256
	clientQueueCapacity  = 8
	websocketWriteWait   = 10 * time.Second
	websocketPongWait    = 60 * time.Second
	websocketPingPeriod  = 45 * time.Second
)

type hubRegistration struct {
	client *websocketClient
	ack    chan bool
}

type websocketClient struct {
	connection *websocket.Conn
	send       chan model.AlertEvent
	done       chan struct{}
	hub        *AlertHub
	closeOnce  sync.Once
}

func (c *websocketClient) close() {
	c.closeOnce.Do(func() {
		close(c.send)
		if c.done != nil {
			close(c.done)
		}
		if c.connection != nil {
			_ = c.connection.Close()
		}
	})
}

// AlertHub owns the WebSocket client map in one goroutine. Producers and clients
// communicate with that owner only through channels.
type AlertHub struct {
	register   chan hubRegistration
	unregister chan *websocketClient
	broadcast  chan model.AlertEvent
	stop       chan struct{}
	stopped    chan struct{}
	closeOnce  sync.Once
	connected  atomic.Int32
	origins    map[string]struct{}
	upgrader   websocket.Upgrader
}

func (h *AlertHub) ConnectedClients() int {
	return int(h.connected.Load())
}

func NewAlertHub(allowedOrigins []string) *AlertHub {
	origins := make(map[string]struct{}, len(allowedOrigins))
	for _, origin := range allowedOrigins {
		origins[strings.TrimSpace(origin)] = struct{}{}
	}
	hub := &AlertHub{
		register:   make(chan hubRegistration),
		unregister: make(chan *websocketClient, 64),
		broadcast:  make(chan model.AlertEvent, hubBroadcastCapacity),
		stop:       make(chan struct{}),
		stopped:    make(chan struct{}),
		origins:    origins,
	}
	hub.upgrader = websocket.Upgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 1024,
		CheckOrigin: func(r *http.Request) bool {
			origin := r.Header.Get("Origin")
			if origin == "" {
				return true
			}
			_, allowed := origins[origin]
			return allowed
		},
	}
	go hub.run()
	return hub
}

// Publish queues an event without waiting for client sockets. False means the
// bounded broadcast queue is full or the hub is shutting down.
func (h *AlertHub) Publish(event model.AlertEvent) bool {
	select {
	case <-h.stop:
		log.Printf("WebSocket hub is closed; real-time event %s dropped", event.EventID)
		return false
	default:
	}
	select {
	case h.broadcast <- event:
		return true
	default:
		log.Printf("WebSocket broadcast queue full; real-time event %s dropped", event.EventID)
		return false
	}
}

func (h *AlertHub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	connection, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	client := &websocketClient{
		connection: connection,
		send:       make(chan model.AlertEvent, clientQueueCapacity),
		done:       make(chan struct{}),
		hub:        h,
	}
	ack := make(chan bool, 1)
	select {
	case h.register <- hubRegistration{client: client, ack: ack}:
	case <-h.stop:
		_ = connection.Close()
		return
	}
	select {
	case registered := <-ack:
		if !registered {
			_ = connection.Close()
			return
		}
	case <-h.stop:
		_ = connection.Close()
		return
	}
	go client.writePump()
	client.readPump()
}

func (h *AlertHub) run() {
	defer close(h.stopped)
	clients := make(map[*websocketClient]struct{})
	for {
		select {
		case registration := <-h.register:
			select {
			case <-h.stop:
				registration.ack <- false
			default:
				clients[registration.client] = struct{}{}
				h.connected.Add(1)
				registration.ack <- true
			}
		case client := <-h.unregister:
			if _, exists := clients[client]; exists {
				delete(clients, client)
				h.connected.Add(-1)
				client.close()
				log.Printf("WebSocket client disconnected; %d clients remain", len(clients))
			}
		case event := <-h.broadcast:
			if len(clients) == 0 {
				log.Printf("no WebSocket clients connected; real-time event %s has no recipients", event.EventID)
			}
			for client := range clients {
				select {
				case client.send <- event:
				default:
					delete(clients, client)
					h.connected.Add(-1)
					client.close()
					log.Printf("WebSocket client queue full; disconnected slow client while delivering event %s", event.EventID)
				}
			}
		case <-h.stop:
			for client := range clients {
				delete(clients, client)
				h.connected.Add(-1)
				client.close()
			}
			return
		}
	}
}

func (h *AlertHub) remove(client *websocketClient) {
	select {
	case h.unregister <- client:
	case <-h.stop:
	}
}

func (h *AlertHub) Close() {
	h.closeOnce.Do(func() { close(h.stop) })
	<-h.stopped
}

func (c *websocketClient) readPump() {
	defer c.hub.remove(c)
	c.connection.SetReadLimit(1024)
	_ = c.connection.SetReadDeadline(time.Now().Add(websocketPongWait))
	c.connection.SetPongHandler(func(string) error {
		return c.connection.SetReadDeadline(time.Now().Add(websocketPongWait))
	})
	for {
		if _, _, err := c.connection.ReadMessage(); err != nil {
			return
		}
	}
}

func (c *websocketClient) writePump() {
	ticker := time.NewTicker(websocketPingPeriod)
	defer func() {
		ticker.Stop()
		c.hub.remove(c)
		_ = c.connection.Close()
	}()
	for {
		select {
		case event, ok := <-c.send:
			_ = c.connection.SetWriteDeadline(time.Now().Add(websocketWriteWait))
			if !ok {
				_ = c.connection.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.connection.WriteJSON(event); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.connection.SetWriteDeadline(time.Now().Add(websocketWriteWait))
			if err := c.connection.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		case <-c.hub.stop:
			return
		}
	}
}
