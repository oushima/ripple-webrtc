package main

import (
	"context"
	"fmt"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTeamRooms(t *testing.T) {
	h := &hub{rooms: make(map[string]map[string]*client)}
	s := httptest.NewServer(h)
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	connect := func(id, room, origin string) *websocket.Conn {
		t.Helper()
		c, _, err := websocket.Dial(ctx, "ws"+s.URL[4:], &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {origin}}})
		if origin != s.URL && err != nil {
			return nil
		}
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.CloseNow() })
		if err := wsjson.Write(ctx, c, map[string]string{"type": "join", "id": strings.Repeat(id, 32), "room": strings.Repeat(room, 32)}); err != nil {
			t.Fatal(err)
		}
		return c
	}
	read := func(c *websocket.Conn) event {
		t.Helper()
		var msg event
		if err := wsjson.Read(ctx, c, &msg); err != nil {
			t.Fatal(err)
		}
		return msg
	}
	if connect("a", "1", "https://example.org") != nil {
		t.Fatal("cross-origin accepted")
	}
	a, b, c := connect("a", "1", s.URL), connect("b", "1", s.URL), connect("c", "1", s.URL)
	if read(a).Type != "peers" || read(a).Type != "joined" || read(a).Type != "joined" || len(read(b).IDs) != 1 || read(b).Type != "joined" || len(read(c).IDs) != 2 {
		t.Fatal("membership")
	}
	_, _, err := connect("a", "1", s.URL).Read(ctx)
	if websocket.CloseStatus(err) != websocket.StatusTryAgainLater {
		t.Fatal("duplicate id accepted", err)
	}
	for i, id := range []string{"d", "e", "f", "0", "2"} {
		if len(read(connect(id, "1", s.URL)).IDs) != i+3 || read(a).Type != "joined" {
			t.Fatal("team join failed")
		}
	}
	other := connect("b", "2", s.URL)
	if len(read(other).IDs) != 0 {
		t.Fatal("room leaked")
	}
	send := func(c *websocket.Conn) {
		if err := wsjson.Write(ctx, c, map[string]string{"to": strings.Repeat("a", 32), "signal": "test", "id": "fake"}); err != nil {
			t.Fatal(err)
		}
	}
	send(other)
	send(c)
	if read(a).ID != strings.Repeat("c", 32) {
		t.Fatal("spoofed sender or cross-room delivery")
	}
	c.CloseNow()
	if read(a).Type != "left" {
		t.Fatal("no departure")
	}
	if len(read(connect("c", "1", s.URL)).IDs) != 7 {
		t.Fatal("seat not reclaimed")
	}
}

func TestSplitHosting(t *testing.T) {
	const origin = "https://team.example"
	if !validOrigin(origin) {
		t.Fatal("valid HTTPS origin rejected")
	}
	for _, invalid := range []string{"", "null", "*", "https://*.example", "http://team.example", "https://team.example/room", "https://team.example?key=value", "https://user" + "@team.example"} {
		if validOrigin(invalid) {
			t.Fatal("invalid origin allowed")
		}
	}
	site := httptest.NewServer(routes("", origin))
	defer site.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, src := range []string{origin, site.URL, "https://other.example", "https://team.example.invalid", "http://team.example", "null", ""} {
		headers := http.Header{"Origin": {src}}
		request, _ := http.NewRequestWithContext(ctx, "HEAD", site.URL+"/healthz", nil)
		request.Header = headers
		response, err := site.Client().Do(request)
		if err != nil {
			t.Fatal(err)
		}
		response.Body.Close()
		exposed := response.Header.Get("Access-Control-Allow-Origin") == origin && response.Header.Get("Access-Control-Expose-Headers") == "X-Ripple-Signaling" && response.Header.Get("X-Ripple-Signaling") == "1"
		if exposed != (src == origin) {
			t.Fatalf("invalid health exposure to %q", src)
		}
		socket, _, err := websocket.Dial(ctx, "ws"+site.URL[4:]+"/signal", &websocket.DialOptions{HTTPHeader: headers})
		if src != origin {
			if err == nil {
				socket.CloseNow()
				t.Fatal("foreign socket opened")
			}
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		defer socket.CloseNow()
		if err := wsjson.Write(ctx, socket, map[string]string{"type": "join", "room": strings.Repeat("a", 32), "id": strings.Repeat("1", 32)}); err != nil {
			t.Fatal(err)
		}
		var hello event
		if wsjson.Read(ctx, socket, &hello) != nil || hello.Type != "peers" {
			t.Fatal("first message failed")
		}
	}
	options := &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {origin}}}
	if got, _, err := websocket.Dial(ctx, "ws"+site.URL[4:]+"/signal?id=old", options); err == nil {
		got.CloseNow()
		t.Fatal("accepted query")
	}
	for _, message := range []string{"{}", "not-json", strings.Repeat("x", 513)} {
		ws, _, err := websocket.Dial(ctx, "ws"+site.URL[4:]+"/signal", options)
		if err != nil {
			t.Fatal(err)
		}
		if err := ws.Write(ctx, websocket.MessageText, []byte(message)); err != nil {
			t.Fatal(err)
		}
		_, _, err = ws.Read(ctx)
		ws.CloseNow()
		if websocket.CloseStatus(err) != websocket.StatusPolicyViolation && websocket.CloseStatus(err) != websocket.StatusMessageTooBig {
			t.Fatalf("invalid join result %v", err)
		}
	}
}

func TestRoomCapacityAndReclamation(t *testing.T) {
	h := &hub{rooms: make(map[string]map[string]*client)}
	participant := func(n int, id string) *client {
		return &client{id, fmt.Sprintf("%032x", n), make(chan []byte, 4), func() {}}
	}
	for i := 0; i < 1024; i++ {
		if status := h.join(participant(i, "a")); status != 0 {
			t.Fatal(i, status)
		}
	}
	if h.join(participant(1024, "a")) != websocket.StatusPolicyViolation {
		t.Fatal("exceeded concurrent room capacity")
	}
	if h.join(participant(0, "b")) != 0 {
		t.Fatal("room capacity must not cap existing groups")
	}
	h.leave(h.rooms[fmt.Sprintf("%032x", 1)]["a"])
	if h.join(participant(1024, "a")) != 0 || len(h.rooms) != 1024 {
		t.Fatal("closed room not reclaimed")
	}
}

func TestSlowClientIsCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	c := &client{"a", "room", make(chan []byte, 1), cancel}
	c.enqueue(event{Type: "joined"})
	if ctx.Err() != nil {
		t.Fatal("cancelled too early")
	}
	c.enqueue(event{Type: "joined"})
	if ctx.Err() == nil {
		t.Fatal("saturated queue did not disconnect")
	}
}

// The home tabs are addresses of their own; each, also under a sub-folder, serves the app page.
func TestTabRoutesServeTheAppPage(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html>ripple"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(dir, "app"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "app", "index.html"), []byte("<!doctype html>ripple"), 0o644); err != nil {
		t.Fatal(err)
	}
	s := httptest.NewServer(routes(dir, ""))
	defer s.Close()
	for _, path := range []string{"/calls", "/meetings", "/contacts", "/app/calls"} {
		res, err := http.Get(s.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != http.StatusOK || !strings.Contains(string(body), "ripple") {
			t.Fatalf("%s: status %d", path, res.StatusCode)
		}
	}
	res, err := http.Get(s.URL + "/callsx")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("/callsx: status %d, want 404", res.StatusCode)
	}
}

func TestStaticCacheHeaders(t *testing.T) {
	dir := t.TempDir()
	for _, sub := range []string{"assets", "calls"} {
		if err := os.MkdirAll(filepath.Join(dir, sub), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	files := map[string]string{
		"index.html":           "<!doctype html>ripple",
		"calls/index.html":     "<!doctype html>ripple",
		"sw.js":                "// sw",
		"manifest.webmanifest": "{}",
		"assets/index-abc.js":  "console.log(1)",
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	s := httptest.NewServer(routes(dir, ""))
	defer s.Close()
	for _, path := range []string{"/", "/calls", "/calls/", "/sw.js", "/manifest.webmanifest"} {
		res, err := http.Get(s.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if got := res.Header.Get("Cache-Control"); !strings.Contains(got, "no-store") {
			t.Fatalf("%s: Cache-Control = %q, want no-store", path, got)
		}
	}
	res, err := http.Get(s.URL + "/assets/index-abc.js")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if got := res.Header.Get("Cache-Control"); !strings.Contains(got, "immutable") {
		t.Fatalf("/assets/index-abc.js: Cache-Control = %q, want immutable", got)
	}
}
