package main

import (
	"context"
	"encoding/json"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func newLine(t *testing.T, d *directory) *line {
	c := &client{send: make(chan []byte, 16), cancel: func() { t.Error("unexpected overflow") }}
	l := d.register(c, "", "")
	if l == nil {
		t.Fatal("no number")
	}
	if e := take(t, l); e.Type != "ready" || e.Number != l.id || len(e.Number) != 6 {
		t.Fatal("number assignment")
	}
	t.Cleanup(func() { d.unregister(l) })
	return l
}
func take(t *testing.T, l *line) event {
	t.Helper()
	select {
	case b := <-l.send:
		var e event
		if json.Unmarshal(b, &e) != nil {
			t.Fatal("invalid reply")
		}
		return e
	default:
		t.Fatal("missing reply")
		return event{}
	}
}
func TestLineRecovery(t *testing.T) {
	var d directory
	socket := func() *client { return &client{send: make(chan []byte, 4), cancel: func() {}} }
	key := randomID()
	a := d.register(socket(), key, "")
	a.attempts = 3
	address := a.id
	if d.register(socket(), randomID(), address).id == address {
		t.Fatal("public code allowed takeover")
	}
	b := d.register(socket(), key, address)
	d.unregister(a)
	if b.id != address || d.entries[address] != b {
		t.Fatal("old socket released the new line")
	}
	d.unregister(b)
	if d.register(socket(), randomID(), address).id == address {
		t.Fatal("public code allowed recovery")
	}
	c := d.register(socket(), key, address)
	if c.id != address || c.attempts != 3 {
		t.Fatal("code or limits lost")
	}
}
func TestSameCodeAfterHangup(t *testing.T) {
	var d directory
	a, b := newLine(t, &d), newLine(t, &d)
	dial := event{Type: "dial", ID: randomID(), Number: b.id}
	d.handle(a, dial)
	take(t, a)
	prompt := take(t, b)
	d.handle(b, event{Type: "accept", ID: prompt.ID})
	first, other := take(t, a), take(t, b)
	d.handle(a, event{Type: "available", ID: first.ID})
	d.handle(b, event{Type: "available", ID: first.ID})
	dial.ID = randomID()
	d.handle(a, dial)
	if take(t, a).Type != "unavailable" {
		t.Fatal("the caller freed the other side")
	}
	d.handle(b, event{Type: "available", ID: other.ID})
	dial.ID = randomID()
	d.handle(a, dial)
	if take(t, a).Type != "ringing" || take(t, b).Number != a.id {
		t.Fatal("could not redial the original code")
	}
	d.handle(a, event{Type: "cancel", ID: dial.ID})
	take(t, a)
	take(t, b)
	busy := randomID()
	d.handle(b, event{Type: "busy", ID: busy})
	d.handle(b, event{Type: "available", ID: other.ID})
	dial.ID = randomID()
	d.handle(a, dial)
	if take(t, a).Type != "unavailable" {
		t.Fatal("a stale hangup reopened an occupied line")
	}
	d.handle(b, event{Type: "available", ID: busy})
}
func TestNumberHandshake(t *testing.T) {
	var d directory
	a, b, c := newLine(t, &d), newLine(t, &d), newLine(t, &d)
	if a.id == b.id || a.id == c.id || b.id == c.id {
		t.Fatal("duplicate live address")
	}
	req := event{Type: "dial", ID: randomID(), Number: b.id, Name: "  River  "}
	ring := func() string {
		d.handle(a, req)
		sending, receiving := take(t, a), take(t, b)
		if sending.Type != "ringing" || receiving.Type != "incoming" || receiving.Number != a.id || receiving.Name != "River" || receiving.Room != "" || sending.Room != "" || !valid.MatchString(receiving.ID) {
			t.Fatal("premature room or forged caller")
		}
		return receiving.ID
	}
	first := ring()
	d.handle(a, event{Type: "accept", ID: req.ID})
	if len(a.send) > 0 || len(b.send) > 0 {
		t.Fatal("caller answered")
	}
	d.handle(a, event{Type: "cancel", ID: req.ID})
	if take(t, b).Type != "cancelled" || take(t, a).Type != "cancelled" {
		t.Fatal("cancel")
	}
	second := ring()
	d.handle(b, event{Type: "accept", ID: first})
	if first == second || len(a.send) > 0 || len(b.send) > 0 {
		t.Fatal("stale answer")
	}
	d.handle(b, event{Type: "accept", ID: second})
	x, y := take(t, a), take(t, b)
	if !valid.MatchString(x.Room) || y.Room != x.Room || x.Type != "answered" || y.Type != "answered" {
		t.Fatal("private room")
	}
	d.handle(c, req)
	if take(t, c).Type != "unavailable" {
		t.Fatal("accepted line still rings")
	}
	d.unregister(b)
	if d.entries[b.id] != nil || d.recent[0].number != b.id {
		t.Fatal("not released")
	}
}
func TestDeclineFloodAndCleanup(t *testing.T) {
	var d directory
	b := newLine(t, &d)
	for i := 0; i < 5; i++ {
		a := newLine(t, &d)
		d.handle(a, event{Type: "dial", ID: randomID(), Number: b.id})
		e := take(t, a)
		if i == 4 {
			if e.Type != "unavailable" || len(b.send) > 0 {
				t.Fatal("too many incoming rings")
			}
			break
		}
		e = take(t, b)
		if i == 0 {
			d.unregister(a)
		} else {
			d.handle(b, event{Type: "decline", ID: e.ID})
		}
		if b.call != nil || take(t, b).Room != "" {
			t.Fatal("stale call")
		}
	}
}
func TestNumberWebSocket(t *testing.T) {
	s := httptest.NewServer(routes("", "https://sample.example"))
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	url := "ws" + strings.TrimPrefix(s.URL, "http") + "/signal"
	ws, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://sample.example"}}})
	if err != nil {
		t.Fatal(err)
	}
	defer ws.CloseNow()
	if err = wsjson.Write(ctx, ws, event{Type: "listen"}); err != nil {
		t.Fatal(err)
	}
	var response event
	if wsjson.Read(ctx, ws, &response) != nil || response.Type != "ready" || response.Number == "" {
		t.Fatal("no number on landing")
	}
}

func TestSixDigitCodes(t *testing.T) {
	var d directory
	for i := 0; i < 1000; i++ {
		l := d.register(&client{send: make(chan []byte, 4), cancel: func() {}}, "", "")
		if l == nil || len(l.id) != 6 || strings.Trim(l.id, "0123456789") != "" {
			t.Fatal("invalid code")
		}
		if take(t, l).Number != l.id {
			t.Fatal("wrong code assigned")
		}
	}
	if len(d.entries) != 1000 {
		t.Fatal("live code reused")
	}
}

func TestInviteDialIntoRoom(t *testing.T) {
	var d directory
	a, b, c := newLine(t, &d), newLine(t, &d), newLine(t, &d)
	busy := randomID()
	room := randomID()
	d.handle(a, event{Type: "busy", ID: busy})
	req := event{Type: "dial", ID: randomID(), Number: b.id, Name: "River", Room: room}
	d.handle(a, req)
	sending, receiving := take(t, a), take(t, b)
	if sending.Type != "ringing" || receiving.Type != "incoming" || receiving.Number != a.id || receiving.Room != "" {
		t.Fatal("bad invite ring")
	}
	d.handle(b, event{Type: "accept", ID: receiving.ID})
	callerAns, calleeAns := take(t, a), take(t, b)
	if callerAns.Type != "answered" || calleeAns.Type != "answered" || callerAns.Room != room || calleeAns.Room != room {
		t.Fatal("invite dial did not join caller room")
	}
	if a.busy != busy {
		t.Fatal("caller busy token overwritten")
	}
	// Cancel an in-progress invite ring without clearing busy state.
	req2 := event{Type: "dial", ID: randomID(), Number: c.id, Name: "River", Room: room}
	d.handle(a, req2)
	take(t, a)
	take(t, c)
	d.handle(a, event{Type: "cancel", ID: req2.ID})
	if take(t, a).Type != "cancelled" || take(t, c).Type != "cancelled" {
		t.Fatal("cancel invite ring failed")
	}
	// Caller stays busy until releasing with original busy token.
	d.handle(c, event{Type: "dial", ID: randomID(), Number: a.id})
	if take(t, c).Type != "unavailable" {
		t.Fatal("caller stopped being busy")
	}
	d.handle(a, event{Type: "available", ID: busy})
	d.handle(c, event{Type: "dial", ID: randomID(), Number: a.id})
	if take(t, c).Type != "ringing" || take(t, a).Type != "incoming" {
		t.Fatal("caller could not become available")
	}
}

func TestCallWaitingAndMerge(t *testing.T) {
	var d directory
	a, b := newLine(t, &d), newLine(t, &d)
	busy := randomID()
	activeRoom := randomID()
	d.handle(b, event{Type: "busy", ID: busy, Waiting: true})
	req := event{Type: "dial", ID: randomID(), Number: b.id, Name: "Alex"}
	d.handle(a, req)
	sending, waiting := take(t, a), take(t, b)
	if sending.Type != "ringing" || waiting.Type != "incoming" || !waiting.Waiting || waiting.Number != a.id {
		t.Fatalf("expected call waiting ring, got %+v / %+v", sending, waiting)
	}
	// Merge waiting caller directly into callee's active room.
	d.handle(b, event{Type: "accept", ID: waiting.ID, Room: activeRoom})
	callerAns, calleeAns := take(t, a), take(t, b)
	if callerAns.Type != "answered" || calleeAns.Type != "answered" || callerAns.Room != activeRoom || calleeAns.Room != activeRoom {
		t.Fatalf("expected merged room %s, got %+v / %+v", activeRoom, callerAns, calleeAns)
	}
}
