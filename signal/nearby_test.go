package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func discover(t *testing.T, d *directory, l *line, cell []int, name string) event {
	t.Helper()
	req := event{Type: "discover", ID: randomID(), Area: cell, Name: name}
	d.handle(l, req)
	reply := take(t, l)
	if reply.Type != "nearby" || reply.ID != req.ID {
		t.Fatalf("expected nearby, got %s", reply.Type)
	}
	return reply
}
func TestNearbyMutualVisibilityAndDial(t *testing.T) {
	var d directory
	a, b, c, off := newLine(t, &d), newLine(t, &d), newLine(t, &d), newLine(t, &d)
	if len(discover(t, &d, a, []int{1, 1}, "A").Nearby) != 0 {
		t.Fatal("saw nonparticipants")
	}
	discover(t, &d, c, []int{90, 0}, "C")
	reply := discover(t, &d, b, []int{1, 2}, "B")
	if len(reply.Nearby) != 1 || reply.Nearby[0].Name != "A" || len(c.send) != 0 || len(off.send) != 0 {
		t.Fatal("scope")
	}
	m := take(t, a)
	if m.Type != "nearby-add" || len(m.Nearby) != 1 || m.Nearby[0].Name != "B" {
		t.Fatal("existing neighbor missed arrival")
	}
	data, _ := json.Marshal(m)
	for _, key := range []string{"number", "area", "room"} {
		if strings.Contains(string(data), key) {
			t.Fatal("private field returned")
		}
	}
	for _, l := range []*line{c, off} {
		d.handle(l, event{Type: "dial-nearby", To: reply.Nearby[0].ID, ID: randomID()})
		if take(t, l).Type != "unavailable" {
			t.Fatal("nonparticipant dialed using handle")
		}
	}
	d.handle(a, event{Type: "dial-nearby", ID: randomID(), To: m.Nearby[0].ID, Name: "Override"})
	if take(t, b).Type != "nearby-remove" {
		t.Fatal("still visible")
	}
	if ring := take(t, a); ring.Type != "ringing" || ring.Number != "" {
		t.Fatal("number leaked before answer")
	}
	incoming := take(t, b)
	if incoming.Type != "incoming" || incoming.Name != "A" || incoming.Number != a.id {
		t.Fatal("caller mismatch")
	}
	d.handle(b, event{Type: "accept", ID: incoming.ID})
	x, y := take(t, a), take(t, b)
	if x.Number != b.id || y.Number != a.id || x.Name != "A" || y.Name != "B" || a.listing != nil || b.listing != nil {
		t.Fatal("missing callback or stale listing")
	}
}
func TestNearbyRevocation(t *testing.T) {
	for _, reason := range []string{"hide", "busy", "expiry", "disconnect", "recovery"} {
		t.Run(reason, func(t *testing.T) {
			var d directory
			a, b := newLine(t, &d), newLine(t, &d)
			sub := discover(t, &d, a, []int{0, 0}, "First")
			invite := discover(t, &d, b, []int{0, 0}, "Second")
			take(t, a)
			item := a.listing
			switch reason {
			case "hide":
				d.handle(a, event{Type: "hide", ID: sub.ID})
			case "busy":
				d.handle(a, event{Type: "busy", ID: randomID()})
			case "expiry":
				d.expire(item)
				if take(t, a).Type != "nearby-ended" {
					t.Fatal("not notified")
				}
			case "disconnect":
				d.unregister(a)
			case "recovery":
				a.cancel = func() {}
				a.key = randomID()
				replacement := d.register(&client{send: make(chan []byte, 4), cancel: func() {}}, a.key, a.id)
				defer d.unregister(replacement)
			}
			gone := take(t, b)
			if gone.Type != "nearby-remove" || gone.To != item.user.ID || a.listing != nil || len(d.visible) != 1 {
				t.Fatal("stale listing")
			}
			d.handle(b, event{Type: "dial-nearby", ID: randomID(), To: invite.Nearby[0].ID})
			if take(t, b).Type != "unavailable" {
				t.Fatal("stale target")
			}
		})
	}
}
func TestNearbyValidation(t *testing.T) {
	if !(area{0, -89999}).near(area{0, 89999}) || !(area{45000, 80000}).near(area{45000, 0}) || (area{0, 0}).near(area{2, 2}) {
		t.Fatal("cell distance")
	}
	var d directory
	a := newLine(t, &d)
	for _, p := range [][]int{nil, {0}, {0, 0, 0}, {45001, 0}, {0, -90001}} {
		d.handle(a, event{Type: "discover", Name: "A", ID: randomID(), Area: p})
		if take(t, a).Type != "nearby-denied" || a.listing != nil {
			t.Fatal("invalid position")
		}
	}
	discover(t, &d, a, []int{0, 0}, "A")
	before := a.listing
	d.expire(before)
	take(t, a)
	a.nextSearch = time.Time{}
	discover(t, &d, a, []int{0, 0}, "A")
	d.expire(before)
	if a.listing == nil || a.listing == before {
		t.Fatal("stale timeout removed current listing")
	}
}
func TestNearbyRefusedDoesNotDiscloseRecipient(t *testing.T) {
	var d directory
	a, b := newLine(t, &d), newLine(t, &d)
	discover(t, &d, b, []int{100, 100}, "B")
	result := discover(t, &d, a, []int{100, 100}, "A")
	take(t, b)
	d.handle(a, event{Type: "dial-nearby", To: result.Nearby[0].ID, ID: randomID()})
	take(t, a)
	take(t, b)
	incoming := take(t, b)
	d.handle(b, event{Type: "decline", ID: incoming.ID})
	if m := take(t, a); m.Type != "declined" || m.Number != "" || m.Room != "" {
		t.Fatal("declining shared a return address")
	}
}
