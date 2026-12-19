package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func dialSignal(t *testing.T, url, origin string, hello map[string]string) *websocket.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{
		HTTPHeader: map[string][]string{"Origin": {origin}},
	})
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	b, _ := json.Marshal(hello)
	if err := conn.Write(ctx, websocket.MessageText, b); err != nil {
		t.Fatalf("hello: %v", err)
	}
	return conn
}

func readUntil(t *testing.T, conn *websocket.Conn, wantType string) event {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatalf("read waiting for %s: %v", wantType, err)
		}
		var e event
		if err := json.Unmarshal(data, &e); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if e.Type == wantType {
			return e
		}
	}
}

func sendMod(t *testing.T, conn *websocket.Conn, payload any) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	raw, _ := json.Marshal(payload)
	msg, _ := json.Marshal(event{Type: "mod", Mod: raw})
	if err := conn.Write(ctx, websocket.MessageText, msg); err != nil {
		t.Fatalf("send mod: %v", err)
	}
}

func TestModerationLobbyLockPasscodeAndBreakouts(t *testing.T) {
	srv := httptest.NewServer(routes("", ""))
	defer srv.Close()
	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/signal"
	origin := srv.URL
	room := strings.Repeat("a", 32)
	hostID := strings.Repeat("1", 32)
	guest1 := strings.Repeat("2", 32)
	guest2 := strings.Repeat("3", 32)

	host := dialSignal(t, wsURL, origin, map[string]string{
		"type": "join", "id": hostID, "room": room, "name": "Host",
	})
	defer host.CloseNow()

	st := readUntil(t, host, "peers")
	if st.Policy == nil || st.Policy.Host != hostID {
		t.Fatalf("expected host %s, got %+v", hostID, st.Policy)
	}

	// Lock room -> guest1 should receive room-denied: locked.
	sendMod(t, host, map[string]any{"action": "lock", "enabled": true})
	st = readUntil(t, host, "room-state")
	if !st.Policy.Locked {
		t.Fatal("expected room locked")
	}

	blocked := dialSignal(t, wsURL, origin, map[string]string{
		"type": "join", "id": guest1, "room": room, "name": "Blocked",
	})
	defer blocked.CloseNow()
	denied := readUntil(t, blocked, "room-denied")
	if denied.Reason != "locked" {
		t.Fatalf("expected locked denial, got %q", denied.Reason)
	}

	// Unlock + require passcode + enable waiting room.
	sendMod(t, host, map[string]any{"action": "lock", "enabled": false})
	_ = readUntil(t, host, "room-state")
	sendMod(t, host, map[string]any{"action": "passcode", "passcode": "4242"})
	_ = readUntil(t, host, "room-state")
	sendMod(t, host, map[string]any{"action": "lobby", "enabled": true})
	st = readUntil(t, host, "room-state")
	if !st.Policy.HasPasscode || !st.Policy.Lobby {
		t.Fatalf("expected passcode + lobby enabled: %+v", st.Policy)
	}

	// Wrong passcode denied.
	badPass := dialSignal(t, wsURL, origin, map[string]string{
		"type": "join", "id": guest1, "room": room, "passcode": "0000", "name": "Alice",
	})
	defer badPass.CloseNow()
	denied = readUntil(t, badPass, "room-denied")
	if denied.Reason != "passcode" {
		t.Fatalf("expected passcode denial, got %q", denied.Reason)
	}

	// Right passcode enters waiting room -> host sees waiting guest -> host admits!
	alice := dialSignal(t, wsURL, origin, map[string]string{
		"type": "join", "id": guest2, "room": room, "passcode": "4242", "name": "Alice",
	})
	defer alice.CloseNow()
	_ = readUntil(t, alice, "waiting")

	st = readUntil(t, host, "room-state")
	if len(st.Policy.Waiting) != 1 || st.Policy.Waiting[0].ID != guest2 {
		t.Fatalf("expected Alice in waiting room, got %+v", st.Policy.Waiting)
	}

	sendMod(t, host, map[string]any{"action": "admit", "target": guest2})
	peers := readUntil(t, alice, "peers")
	if len(peers.IDs) != 1 || peers.IDs[0] != hostID {
		t.Fatalf("expected admitted guest to see host, got %+v", peers.IDs)
	}
	_ = readUntil(t, alice, "room-state")

	// Open 2 breakout rooms and broadcast a message.
	sendMod(t, host, map[string]any{"action": "breakouts-open", "count": 2, "names": []string{"Alpha", "Beta"}})
	st = readUntil(t, alice, "room-state")
	if len(st.Policy.Breakouts) != 2 || st.Policy.Breakouts[0].Name != "Alpha" {
		t.Fatalf("expected 2 breakout rooms, got %+v", st.Policy.Breakouts)
	}

	sendMod(t, host, map[string]any{"action": "breakout-broadcast", "text": "2 minutes left!"})
	ev := readUntil(t, alice, "mod-event")
	if ev.Action != "broadcast" || ev.Reason != "2 minutes left!" {
		t.Fatalf("expected broadcast mod-event, got %+v", ev)
	}

	// Mute all + kick guest2.
	sendMod(t, host, map[string]any{"action": "mute-all"})
	ev = readUntil(t, alice, "mod-event")
	if ev.Action != "mute-all" {
		t.Fatalf("expected mute-all, got %+v", ev)
	}
	sendMod(t, host, map[string]any{"action": "kick", "target": guest2})
	ev = readUntil(t, alice, "mod-event")
	if ev.Action != "kicked" {
		t.Fatalf("expected kicked, got %+v", ev)
	}
}

func TestCallerAlwaysBecomesHostEvenIfCalleeJoinsFirst(t *testing.T) {
	h := &hub{
		rooms:      make(map[string]map[string]*client),
		hostTokens: make(map[string]string),
		lines:      directory{},
	}
	h.lines.onRoomCreated = h.reserveHost
	srv := httptest.NewServer(routesWithHub("", "", h))
	defer srv.Close()
	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/signal"
	origin := srv.URL

	room := strings.Repeat("b", 32)
	hostToken := strings.Repeat("c", 32)
	callerID := strings.Repeat("4", 32)
	calleeID := strings.Repeat("5", 32)

	h.reserveHost(room, hostToken)

	// Callee arrives first without hostToken.
	callee := dialSignal(t, wsURL, origin, map[string]string{
		"type": "join", "id": calleeID, "room": room, "name": "Callee",
	})
	defer callee.CloseNow()
	_ = readUntil(t, callee, "peers")

	// Caller arrives second WITH the server-issued hostToken -> Caller MUST become Host!
	caller := dialSignal(t, wsURL, origin, map[string]string{
		"type": "join", "id": callerID, "room": room, "name": "Caller", "hostToken": hostToken,
	})
	defer caller.CloseNow()
	peers := readUntil(t, caller, "peers")
	if peers.Policy == nil || peers.Policy.Host != callerID {
		t.Fatalf("expected caller %s to be host, got %+v", callerID, peers.Policy)
	}

	// Callee receives updated room-state showing caller as host + collab lock works.
	updated := readUntil(t, callee, "room-state")
	if updated.Policy == nil || updated.Policy.Host != callerID {
		t.Fatalf("expected callee to receive updated host %s, got %+v", callerID, updated.Policy)
	}
	sendMod(t, caller, map[string]any{"action": "policy", "lockCollab": true, "disableScreenShare": true})
	locked := readUntil(t, callee, "room-state")
	if !locked.Policy.LockCollab || !locked.Policy.DisableScreenShare {
		t.Fatalf("expected lockCollab & disableScreenShare true, got %+v", locked.Policy)
	}
}
