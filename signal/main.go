// The optional signaling service passes descriptions between browsers.
// It has no media endpoints, storage, accounts, or external dependencies at runtime.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

type hub struct {
	origin string
	sync.Mutex
	rooms      map[string]map[string]*client
	meta       map[string]*roomMeta
	hostTokens map[string]string
	lines      directory
	turn       *turnProvider
}

type client struct {
	id, room string
	send     chan []byte
	cancel   context.CancelFunc
}

type event struct {
	Area   []int           `json:"area,omitempty"`
	Nearby []nearbyUser    `json:"nearby,omitempty"`
	Number string          `json:"number,omitempty"`
	Name   string          `json:"name,omitempty"`
	Room   string          `json:"room,omitempty"`
	Type   string          `json:"type"`
	ID     string          `json:"id,omitempty"`
	IDs    []string        `json:"ids,omitempty"`
	To     string          `json:"to,omitempty"`
	Vapid      string          `json:"vapid,omitempty"`
	Push       *pushSub        `json:"push,omitempty"`
	Signal     json.RawMessage `json:"signal,omitempty"`
	ICEServers json.RawMessage `json:"iceServers,omitempty"`
	Available  *bool           `json:"available,omitempty"`
	Reason     string          `json:"reason,omitempty"`
	Action     string          `json:"action,omitempty"`
	Pong       bool            `json:"pong,omitempty"`
	Turn       bool            `json:"turn,omitempty"`
	Waiting    bool            `json:"waiting,omitempty"`
	HostToken  string          `json:"hostToken,omitempty"`
	Policy     *roomPolicy     `json:"policy,omitempty"`
	Mod        json.RawMessage `json:"mod,omitempty"`
}

var valid = regexp.MustCompile("^[a-f0-9]{32}$")

func (c *client) enqueue(e event) {
	data, err := json.Marshal(e)
	if err != nil {
		return
	}
	select {
	case c.send <- data:
	default:
		c.cancel()
	}
}

func (h *hub) reserveHost(room, hostToken string) {
	if !valid.MatchString(room) || !valid.MatchString(hostToken) {
		return
	}
	h.Lock()
	defer h.Unlock()
	if h.hostTokens == nil {
		h.hostTokens = make(map[string]string)
	}
	if len(h.hostTokens) > 2048 {
		clear(h.hostTokens)
	}
	h.hostTokens[room] = hostToken
}

func (h *hub) join(c *client) websocket.StatusCode {
	status, _, _ := h.joinWithOpts(c, "", "", "")
	return status
}

func (h *hub) joinWithOpts(c *client, passcode, name, hostToken string) (websocket.StatusCode, bool, string) {
	h.Lock()
	defer h.Unlock()
	if h.meta == nil {
		h.meta = make(map[string]*roomMeta)
	}
	room := h.rooms[c.room]
	meta := h.meta[c.room]
	if room == nil {
		if len(h.rooms) >= 1024 {
			return websocket.StatusPolicyViolation, false, ""
		}
		room = make(map[string]*client)
		h.rooms[c.room] = room
		meta = newRoomMeta(c.id)
		h.meta[c.room] = meta
	} else if meta == nil {
		meta = newRoomMeta(c.id)
		h.meta[c.room] = meta
	}
	if room[c.id] != nil || meta.waiting[c.id] != nil {
		return websocket.StatusTryAgainLater, false, ""
	}
	claimedHost := false
	if hostToken != "" && h.hostTokens != nil && h.hostTokens[c.room] == hostToken {
		delete(h.hostTokens, c.room)
		claimedHost = true
	}
	if len(room) > 0 && !claimedHost {
		if meta.locked {
			return 0, false, "locked"
		}
		if meta.passcode != "" && passcode != meta.passcode {
			return 0, false, "passcode"
		}
		if meta.lobby {
			meta.waiting[c.id] = c
			cleanName := strings.TrimSpace(name)
			if len(cleanName) > 48 {
				cleanName = cleanName[:48]
			}
			if cleanName == "" {
				cleanName = "Guest"
			}
			meta.waitingNames[c.id] = cleanName
			c.enqueue(event{Type: "waiting", Room: c.room})
			h.broadcastRoomStateLocked(c.room)
			return 0, true, ""
		}
	}
	hostChanged := false
	if claimedHost && meta.host != c.id {
		meta.host = c.id
		delete(meta.cohosts, c.id)
		hostChanged = true
	}
	var ids []string
	for id, other := range room {
		ids = append(ids, id)
		other.enqueue(event{Type: "joined", ID: c.id})
	}
	room[c.id] = c
	c.enqueue(event{Type: "peers", IDs: ids, Pong: true, Turn: h.turn != nil, Policy: meta.snapshot()})
	if hostChanged {
		h.broadcastRoomStateLocked(c.room)
	}
	return 0, false, ""
}

func (h *hub) leave(c *client) {
	h.Lock()
	defer h.Unlock()
	room := h.rooms[c.room]
	meta := h.meta[c.room]
	if meta != nil && meta.waiting[c.id] != nil {
		delete(meta.waiting, c.id)
		delete(meta.waitingNames, c.id)
		h.broadcastRoomStateLocked(c.room)
		return
	}
	delete(room, c.id)
	if len(room) == 0 {
		delete(h.rooms, c.room)
		delete(h.meta, c.room)
		delete(h.hostTokens, c.room)
		return
	}
	hostChanged := false
	if meta != nil {
		delete(meta.cohosts, c.id)
		if meta.spotlight == c.id {
			meta.spotlight = ""
			hostChanged = true
		}
		if meta.host == c.id {
			hostChanged = true
			// Promote a co-host first, otherwise any remaining participant.
			nextHost := ""
			for id := range meta.cohosts {
				if room[id] != nil {
					nextHost = id
					break
				}
			}
			if nextHost == "" {
				for id := range room {
					nextHost = id
					break
				}
			}
			meta.host = nextHost
			delete(meta.cohosts, nextHost)
		}
	}
	for _, other := range room {
		other.enqueue(event{Type: "left", ID: c.id})
	}
	if hostChanged {
		h.broadcastRoomStateLocked(c.room)
	}
}

func startWriter(ctx context.Context, c *client, conn *websocket.Conn) {
	go func() {
		defer c.cancel()
		tick := time.NewTicker(20 * time.Second)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				timeout, stop := context.WithTimeout(ctx, 10*time.Second)
				err := conn.Ping(timeout)
				stop()
				if err != nil {
					return
				}
			case data := <-c.send:
				timeout, stop := context.WithTimeout(ctx, 5*time.Second)
				err := conn.Write(timeout, websocket.MessageText, data)
				stop()
				if err != nil {
					return
				}
			}
		}
	}()
}

func (h *hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if len(r.Header.Values("Origin")) != 1 || origin == "" || origin == "null" || r.URL.RawQuery != "" || (h.origin != "" && origin != h.origin) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	var opts websocket.AcceptOptions
	if h.origin != "" {
		opts.OriginPatterns = []string{strings.TrimPrefix(h.origin, "https://")}
	}
	conn, err := websocket.Accept(w, r, &opts)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	// KEEP: a join belongs inside the encrypted socket, away from access logs.
	// TestTeamRooms and the cross-origin browser test guard the URL and handshake.
	conn.SetReadLimit(512)
	handshake, done := context.WithTimeout(r.Context(), 5*time.Second)
	kind, data, err := conn.Read(handshake)
	done()
	var hello struct{ Type, ID, Room, Number, Passcode, Name, HostToken string }
	if err != nil || kind != websocket.MessageText || json.Unmarshal(data, &hello) != nil {
		conn.Close(websocket.StatusPolicyViolation, "Invalid request")
		return
	}
	if hello.Type == "listen" {
		h.lines.listen(r.Context(), conn, hello.ID, hello.Number)
		return
	}
	if hello.Type != "join" || !valid.MatchString(hello.ID) || !valid.MatchString(hello.Room) {
		conn.Close(websocket.StatusPolicyViolation, "Invalid join")
		return
	}
	id, room := hello.ID, hello.Room
	conn.SetReadLimit(65536)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	c := &client{id, room, make(chan []byte, 128), cancel}
	status, _, denyReason := h.joinWithOpts(c, hello.Passcode, hello.Name, hello.HostToken)
	if status != 0 {
		conn.Close(status, "Cannot join room")
		return
	}
	if denyReason != "" {
		msg, _ := json.Marshal(event{Type: "room-denied", Reason: denyReason})
		timeout, stop := context.WithTimeout(ctx, 2*time.Second)
		_ = conn.Write(timeout, websocket.MessageText, msg)
		stop()
		conn.Close(websocket.StatusNormalClosure, denyReason)
		return
	}
	defer h.leave(c)
	startWriter(ctx, c, conn)
	// Each new pair negotiates independently. Limit traffic per destination so a
	// burst of new teammates does not disconnect a healthy sender.
	start := time.Now()
	counts := make(map[string]int)
	pings := 0
	var lastTurn time.Time
	turnCount := 0
	for {
		kind, data, err := conn.Read(ctx)
		if err != nil || kind != websocket.MessageText {
			return
		}
		if time.Since(start) > time.Second {
			start = time.Now()
			clear(counts)
			pings = 0
		}
		var msg event
		if json.Unmarshal(data, &msg) != nil {
			return
		}
		if msg.Type == "ping" {
			pings++
			if pings > 6 {
				return
			}
			c.enqueue(event{Type: "pong"})
			continue
		}
		if msg.Type == "turn" {
			now := time.Now()
			if turnCount >= 4 || (!lastTurn.IsZero() && now.Sub(lastTurn) < 15*time.Second) {
				avail := false
				c.enqueue(event{Type: "turn", Available: &avail, Reason: "rate_limited"})
				continue
			}
			turnCount++
			lastTurn = now
			provider := h.turn
			go func() {
				reqCtx, stop := context.WithTimeout(ctx, 5*time.Second)
				defer stop()
				res := provider.generate(reqCtx, room)
				avail := res.Available
				c.enqueue(event{
					Type:       "turn",
					Available:  &avail,
					Reason:     res.Reason,
					ICEServers: res.ICEServers,
				})
			}()
			continue
		}
		if msg.Type == "mod" {
			h.handleMod(c, msg.Mod)
			continue
		}
		if msg.To == id || !valid.MatchString(msg.To) || len(msg.Signal) == 0 {
			return
		}
		counts[msg.To]++
		if counts[msg.To] > 48 {
			return
		}
		h.Lock()
		if h.rooms[room][id] != nil {
			if peer := h.rooms[room][msg.To]; peer != nil {
				peer.enqueue(event{Type: "signal", ID: id, Signal: msg.Signal})
			}
		}
		h.Unlock()
	}
}

func validOrigin(origin string) bool {
	u, err := url.Parse(origin)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && origin == "https://"+u.Host && !strings.ContainsAny(u.Host, "*?[]\\")
}

func routes(dir, origin string) http.Handler {
	h := &hub{
		origin:     origin,
		rooms:      make(map[string]map[string]*client),
		hostTokens: make(map[string]string),
		lines:      directory{pusher: newPushSender(origin)},
		turn:       newTurnProviderFromEnv(),
	}
	h.lines.onRoomCreated = h.reserveHost
	return routesWithHub(dir, origin, h)
}

func routesWithHub(dir, origin string, h *hub) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/signal", h)
	mux.HandleFunc("/api/webhook/meet", h.handleWebhookMeet)
	declineCORS := func(w http.ResponseWriter, r *http.Request) bool {
		if origin != "" {
			w.Header().Set("Vary", "Origin")
			reqOrigin := r.Header.Get("Origin")
			if reqOrigin != origin {
				http.Error(w, "Forbidden", http.StatusForbidden)
				return false
			}
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		}
		w.Header().Set("Cache-Control", "no-store")
		return true
	}
	mux.HandleFunc("OPTIONS /push/decline", func(w http.ResponseWriter, r *http.Request) {
		if !declineCORS(w, r) {
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /push/decline", func(w http.ResponseWriter, r *http.Request) {
		if !declineCORS(w, r) {
			return
		}
		var body struct {
			Number string `json:"number"`
			Token  string `json:"token"`
		}
		dec := json.NewDecoder(io.LimitReader(r.Body, 512))
		if dec.Decode(&body) != nil || len(body.Number) != 6 || !valid.MatchString(body.Token) {
			http.Error(w, "Bad Request", http.StatusBadRequest)
			return
		}
		h.lines.declineByToken(body.Number, body.Token)
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if origin != "" {
			w.Header().Set("Vary", "Origin")
			if requested := r.Header.Get("Origin"); requested != "" {
				if requested != origin {
					http.Error(w, "Forbidden", http.StatusForbidden)
					return
				}
				w.Header().Set("Access-Control-Allow-Origin", origin)
				if h.turn != nil {
					w.Header().Set("Access-Control-Expose-Headers", "X-Ripple-Signaling, X-Ripple-Turn")
				} else {
					w.Header().Set("Access-Control-Expose-Headers", "X-Ripple-Signaling")
				}
			}
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Ripple-Signaling", "1")
		if h.turn != nil {
			w.Header().Set("X-Ripple-Turn", "1")
		}
		w.WriteHeader(http.StatusOK)
	})
	if dir != "" {
		files := http.FileServer(http.Dir(dir))
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Ripple-Signaling", "1")
			if h.turn != nil {
				w.Header().Set("X-Ripple-Turn", "1")
			}
			w.Header().Set("Referrer-Policy", "no-referrer")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			p := r.URL.Path
			switch {
			case strings.Contains(p, "/assets/"):
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			case strings.HasSuffix(p, "/") ||
				strings.HasSuffix(p, ".html") ||
				strings.HasSuffix(p, "/sw.js") ||
				strings.HasSuffix(p, "/manifest.webmanifest") ||
				tabRoute.MatchString(p):
				w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
				w.Header().Set("Pragma", "no-cache")
			}
			// The home tabs are addresses of their own (/calls, /meetings, /contacts), also under a
			// sub-folder. They all load the app's index page.
			if m := tabRoute.FindStringSubmatch(p); m != nil {
				r2 := r.Clone(r.Context())
				r2.URL.Path = m[1]
				files.ServeHTTP(w, r2)
				return
			}
			files.ServeHTTP(w, r)
		})
	}
	return mux
}

var tabRoute = regexp.MustCompile(`^(.*/)(?:calls|meetings|contacts)$`)

func main() {
	addr := flag.String("addr", "127.0.0.1:8080", "HTTP listen address")
	dir := flag.String("dir", "../dist", "static build directory")
	dev := flag.Bool("dev", false, "Serve Vite on a loopback port until stdin closes")
	flag.Parse()
	if *dev {
		listener, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			log.Fatal(err)
		}
		fmt.Println(listener.Addr())
		go func() {
			_, _ = io.Copy(io.Discard, os.Stdin)
			listener.Close()
		}()
		server := &http.Server{Handler: routes("", ""), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
		if err := server.Serve(listener); err != nil && !errors.Is(err, net.ErrClosed) {
			log.Fatal(err)
		}
		return
	}
	origin := os.Getenv("RIPPLE_WEB_ORIGIN")
	if (origin != "" || *dir == "") && !validOrigin(origin) {
		log.Fatal("Provide one HTTPS origin in RIPPLE_WEB_ORIGIN without a path")
	}
	mux := routes(*dir, origin)
	srv := &http.Server{Addr: *addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	log.Fatal(srv.ListenAndServe())
}
