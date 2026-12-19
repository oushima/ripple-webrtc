package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/coder/websocket"
)

// Numbers are temporary addresses within Ripple. They are never used as
// room credentials, carrier phone numbers or proof of identity.
func issueNumber() string {
	value, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%06d", value.Int64())
}

func label(name string) string {
	clean := strings.Map(func(c rune) rune {
		if unicode.IsPrint(c) {
			return c
		}
		return -1
	}, name)
	runes := []rune(strings.TrimSpace(clean))
	return string(runes[:min(65, len(runes))])
}

type directory struct {
	sync.Mutex
	entries map[string]*line
	visible map[string]*listing
	recent  [64]reservation
	cursor  int
}
type reservation struct {
	nextSearch  time.Time
	number, key string
	last        [4]time.Time
	attempts    int
	incoming    [4]time.Time
	received    int
}
type line struct {
	listing *listing
	*client
	reservation
	call *ring
	busy string
}
type ring struct {
	caller, callee           *line
	callerAlias, calleeAlias string
	id, prompt, room         string
	timer                    *time.Timer
}

func (d *directory) register(c *client, key, previous string) *line {
	d.Lock()
	defer d.Unlock()
	if d.entries == nil {
		d.entries = make(map[string]*line)
	}
	attach := func(r reservation) *line {
		c.id = r.number
		l := &line{client: c, reservation: r}
		d.entries[c.id] = l
		l.enqueue(event{Type: "ready", Number: c.id})
		return l
	}
	// KEEP: the public code alone never authorizes recovery. Restore only to
	// the tab with the private key, including its rate limits (TestLineRecovery).
	if valid.MatchString(key) && len(previous) == 6 {
		if old := d.entries[previous]; old != nil && old.key == key {
			d.conceal(old)
			old.call.finish("cancelled")
			old.cancel()
			return attach(old.reservation)
		}
		for i, r := range d.recent {
			if r.number == previous && r.key == key {
				d.recent[i] = reservation{}
				return attach(r)
			}
		}
	}
	for attempt := 0; attempt < 128; attempt++ {
		number := issueNumber()
		if number == "" {
			return nil
		}
		if d.entries[number] != nil {
			continue
		}
		reused := false
		for _, recent := range d.recent {
			if number == recent.number {
				reused = true
				break
			}
		}
		if reused {
			continue
		}
		return attach(reservation{number: number, key: key})
	}
	return nil
}

func randomID() string { var id [16]byte; rand.Read(id[:]); return hex.EncodeToString(id[:]) }

// The server issues a distinct prompt ID so a stale answer cannot accept a later call.
func (r *ring) finish(reason string) {
	if r == nil || r.caller.call != r {
		return
	}
	r.timer.Stop()
	r.caller.call = nil
	r.callee.call = nil
	var room, callerCode, calleeCode, callerName, calleeName string
	if reason == "answered" {
		if r.caller.busy == "" {
			r.caller.busy = r.id
		}
		r.callee.busy = r.prompt
		if r.room != "" {
			room = r.room
		} else {
			room = randomID()
		}
		callerCode, calleeCode = r.caller.id, r.callee.id
		callerName, calleeName = r.callerAlias, r.calleeAlias
	}
	r.caller.enqueue(event{Type: reason, ID: r.id, Number: calleeCode, Name: callerName, Room: room})
	r.callee.enqueue(event{Type: reason, ID: r.prompt, Number: callerCode, Name: calleeName, Room: room})
}
func (d *directory) unregister(l *line) {
	d.Lock()
	defer d.Unlock()
	if d.entries[l.id] == l {
		d.conceal(l)
		delete(d.entries, l.id)
		d.recent[d.cursor%len(d.recent)] = l.reservation
		d.cursor++
		l.call.finish("cancelled")
	}
}
func (d *directory) handle(l *line, m event) {
	d.Lock()
	defer d.Unlock()
	if d.entries[l.id] != l {
		return
	}
	if m.Type == "hide" {
		if l.listing != nil && l.listing.request == m.ID {
			d.conceal(l)
		}
		return
	}
	// KEEP: a hangup only frees the sender's current call. A stale release
	// must not reopen a later call (TestSameCodeAfterHangup).
	if l.busy != "" {
		if m.Type == "available" && m.ID == l.busy {
			l.call.finish("cancelled")
			l.busy = ""
			return
		}
		if l.call != nil {
			r := l.call
			if m.Type == "cancel" && l == r.caller && r.id == m.ID {
				r.finish("cancelled")
			} else if m.Type == "dial" {
				l.enqueue(event{Type: "unavailable", ID: m.ID})
			}
			return
		}
		if m.Type != "dial" || !valid.MatchString(m.Room) {
			return
		}
	}
	if m.Type == "busy" {
		d.conceal(l)
		l.call.finish("unavailable")
		l.busy = m.ID
		return
	}
	if l.call != nil {
		r := l.call
		if m.Type == "dial" {
			l.enqueue(event{Type: "unavailable", ID: m.ID})
			return
		}
		if (l == r.caller && r.id != m.ID) || (l == r.callee && r.prompt != m.ID) {
			return
		}
		switch m.Type {
		case "accept":
			if l == r.callee {
				r.finish("answered")
			}
		case "decline":
			if l == r.callee {
				r.finish("declined")
			}
		case "cancel":
			r.finish("cancelled")
		}
		return
	}
	if m.Type == "discover" {
		d.discover(l, m)
		return
	}
	if m.Type != "dial" && m.Type != "dial-nearby" {
		return
	}
	now := time.Now()
	i := l.attempts % len(l.last)
	if now.Sub(l.last[i]) < 10*time.Second {
		l.enqueue(event{Type: "slow", ID: m.ID})
		return
	}
	l.last[i] = now
	l.attempts++
	next := d.entries[m.Number]
	if m.Type == "dial-nearby" {
		next = d.nearbyTarget(l, m.To)
		if l.listing != nil {
			m.Name = l.listing.user.Name
		}
	}
	if next == nil || next == l || next.call != nil || next.busy != "" || now.Sub(next.incoming[next.received%len(next.incoming)]) < 15*time.Second {
		l.enqueue(event{Type: "unavailable", ID: m.ID})
		return
	}
	r := &ring{caller: l, callee: next, id: m.ID, prompt: randomID()}
	if l.busy != "" && m.Type == "dial" && valid.MatchString(m.Room) {
		r.room = m.Room
	}
	if m.Type == "dial-nearby" {
		r.callerAlias = l.listing.user.Name
		r.calleeAlias = next.listing.user.Name
	}
	d.conceal(l)
	d.conceal(next)
	next.incoming[next.received%len(next.incoming)] = now
	next.received++
	l.call = r
	next.call = r
	r.timer = time.AfterFunc(45*time.Second, func() { d.Lock(); defer d.Unlock(); r.finish("expired") })
	l.enqueue(event{Type: "ringing", ID: m.ID})
	next.enqueue(event{Type: "incoming", ID: r.prompt, Number: l.id, Name: label(m.Name)})
}
func (d *directory) listen(parent context.Context, conn *websocket.Conn, key, previous string) {
	if key != "" && !valid.MatchString(key) {
		return
	}
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	l := d.register(&client{send: make(chan []byte, 16), cancel: cancel}, key, previous)
	if l == nil {
		conn.Close(websocket.StatusTryAgainLater, "Try again")
		return
	}
	defer d.unregister(l)
	startWriter(ctx, l.client, conn)
	for {
		kind, data, err := conn.Read(ctx)
		if err != nil || kind != websocket.MessageText {
			return
		}
		var msg event
		if json.Unmarshal(data, &msg) != nil || !valid.MatchString(msg.ID) || len(msg.Number) > 6 {
			return
		}
		d.handle(l, msg)
	}
}
