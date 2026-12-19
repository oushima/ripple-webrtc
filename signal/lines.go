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

const parkedLifetime = 24 * time.Hour
const maxParkedLines = 2048

type directory struct {
	sync.Mutex
	entries       map[string]*line
	parked        map[string]*line
	onRoomCreated func(room, hostToken string)
	visible map[string]*listing
	pusher  *pushSender
	recent  [64]reservation
	cursor  int
}
type reservation struct {
	nextSearch  time.Time
	parkedAt    time.Time
	push        *pushSub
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
	call        *ring
	busy        string
	callWaiting bool
}
type ring struct {
	dir                      *directory
	caller, callee           *line
	callerAlias, calleeAlias string
	callerDisplay            string
	id, prompt, room         string
	declineToken             string
	pushed, acked            bool
	timer, ackTimer          *time.Timer
}

func (d *directory) vapidKey() string {
	if d.pusher == nil {
		return ""
	}
	return d.pusher.pubB64
}

func (d *directory) pruneParked(now time.Time) {
	for id, p := range d.parked {
		if now.Sub(p.parkedAt) > parkedLifetime {
			delete(d.parked, id)
			p.call.finish("unavailable")
		}
	}
}

func (d *directory) park(l *line) {
	now := time.Now()
	if d.parked == nil {
		d.parked = make(map[string]*line)
	}
	d.pruneParked(now)
	for len(d.parked) >= maxParkedLines {
		var oldestID string
		var oldestTime time.Time
		for id, p := range d.parked {
			if oldestID == "" || p.parkedAt.Before(oldestTime) {
				oldestID = id
				oldestTime = p.parkedAt
			}
		}
		if oldestID == "" {
			break
		}
		evicted := d.parked[oldestID]
		delete(d.parked, oldestID)
		evicted.call.finish("unavailable")
	}
	res := l.reservation
	res.parkedAt = now
	d.parked[l.id] = &line{
		client:      &client{id: l.id, send: make(chan []byte, 8), cancel: func() {}},
		reservation: res,
	}
}

func (d *directory) dispatchPush(calleeID string, sub *pushSub, payload pushPayload, ttl string, r *ring) {
	pusher := d.pusher
	if pusher == nil || sub == nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		gone, _ := pusher.send(ctx, sub, payload, ttl)
		if !gone {
			return
		}
		d.Lock()
		defer d.Unlock()
		if p := d.parked[calleeID]; p != nil && p.push == sub {
			p.push = nil
			delete(d.parked, calleeID)
		}
		if live := d.entries[calleeID]; live != nil && live.push == sub {
			live.push = nil
		}
		if r != nil {
			r.finish("unavailable")
		}
	}()
}

func (d *directory) declineByToken(number, tok string) bool {
	if len(number) != 6 || !valid.MatchString(tok) {
		return false
	}
	d.Lock()
	defer d.Unlock()
	l := d.entries[number]
	if l == nil {
		l = d.parked[number]
	}
	if l == nil || l.call == nil || l.call.callee != l || l.call.declineToken == "" || l.call.declineToken != tok {
		return false
	}
	l.call.finish("declined")
	return true
}

func (d *directory) register(c *client, key, previous string) *line {
	d.Lock()
	defer d.Unlock()
	if d.entries == nil {
		d.entries = make(map[string]*line)
	}
	d.pruneParked(time.Now())
	vapid := d.vapidKey()
	attach := func(r reservation) *line {
		r.parkedAt = time.Time{}
		c.id = r.number
		l := &line{client: c, reservation: r}
		d.entries[c.id] = l
		l.enqueue(event{Type: "ready", Number: c.id, Vapid: vapid})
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
		if parked := d.parked[previous]; parked != nil && parked.key == key {
			delete(d.parked, previous)
			c.id = parked.number
			parked.client = c
			parked.parkedAt = time.Time{}
			d.entries[c.id] = parked
			parked.enqueue(event{Type: "ready", Number: c.id, Vapid: vapid})
			if r := parked.call; r != nil && r.callee == parked && r.caller.call == r {
				parked.enqueue(event{Type: "incoming", ID: r.prompt, Number: r.caller.id, Name: r.callerDisplay})
			}
			return parked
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
		if d.entries[number] != nil || d.parked[number] != nil {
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
	if r.ackTimer != nil {
		r.ackTimer.Stop()
	}
	r.caller.call = nil
	r.callee.call = nil
	var room, hostToken, callerCode, calleeCode, callerName, calleeName string
	if reason == "answered" {
		if r.caller.busy == "" {
			r.caller.busy = r.id
		}
		if r.callee.busy == "" {
			r.callee.busy = r.prompt
		}
		if r.room != "" {
			room = r.room
		} else {
			room = randomID()
			hostToken = randomID()
			if r.dir != nil && r.dir.onRoomCreated != nil {
				r.dir.onRoomCreated(room, hostToken)
			}
		}
		callerCode, calleeCode = r.caller.id, r.callee.id
		callerName, calleeName = r.callerAlias, r.calleeAlias
	}
	r.caller.enqueue(event{Type: reason, ID: r.id, Number: calleeCode, Name: callerName, Room: room, HostToken: hostToken})
	r.callee.enqueue(event{Type: reason, ID: r.prompt, Number: callerCode, Name: calleeName, Room: room})
	if r.pushed && !r.acked && r.dir != nil && r.callee.push != nil && (reason == "cancelled" || reason == "expired") {
		r.dir.dispatchPush(r.callee.id, r.callee.push, pushPayload{
			Type:   "ended",
			ID:     r.prompt,
			Number: r.caller.id,
			Callee: r.callee.id,
			Name:   r.callerDisplay,
			Reason: reason,
		}, "60", nil)
	}
}
func (d *directory) unregister(l *line) {
	d.Lock()
	defer d.Unlock()
	if d.entries[l.id] == l {
		d.conceal(l)
		delete(d.entries, l.id)
		l.call.finish("cancelled")
		if l.push != nil && valid.MatchString(l.key) {
			d.park(l)
		} else {
			d.recent[d.cursor%len(d.recent)] = l.reservation
			d.cursor++
		}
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
	if m.Type == "push" {
		if m.Push == nil {
			l.push = nil
			delete(d.parked, l.id)
		} else if validPushSub(m.Push, d.pusher != nil && d.pusher.allowLocal) {
			cp := *m.Push
			l.push = &cp
		}
		return
	}
	// KEEP: a hangup only frees the sender's current call. A stale release
	// must not reopen a later call (TestSameCodeAfterHangup).
	if l.busy != "" {
		if m.Type == "available" && m.ID == l.busy {
			l.call.finish("cancelled")
			l.busy = ""
			l.callWaiting = false
			return
		}
		if m.Type == "busy" && m.ID == l.busy {
			l.callWaiting = m.Waiting
			return
		}
		if l.call != nil {
			r := l.call
			if m.Type == "cancel" && l == r.caller && r.id == m.ID {
				r.finish("cancelled")
			} else if l == r.callee && r.prompt == m.ID {
				switch m.Type {
				case "ring-ack":
					r.acked = true
					if r.ackTimer != nil {
						r.ackTimer.Stop()
					}
				case "accept":
					if valid.MatchString(m.Room) {
						r.room = m.Room
					}
					r.finish("answered")
				case "decline":
					r.finish("declined")
				}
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
		l.callWaiting = m.Waiting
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
		case "ring-ack":
			if l == r.callee {
				r.acked = true
				if r.ackTimer != nil {
					r.ackTimer.Stop()
				}
			}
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
	fromParked := false
	if m.Type == "dial-nearby" {
		next = d.nearbyTarget(l, m.To)
		if l.listing != nil {
			m.Name = l.listing.user.Name
		}
	} else if next == nil {
		if p := d.parked[m.Number]; p != nil {
			if now.Sub(p.parkedAt) > parkedLifetime {
				delete(d.parked, m.Number)
				p.call.finish("unavailable")
			} else {
				next = p
				fromParked = true
			}
		}
	}
	isWaiting := next != nil && next.busy != "" && next.callWaiting && !fromParked
	if next == nil || next == l || next.call != nil || (next.busy != "" && !isWaiting) || now.Sub(next.incoming[next.received%len(next.incoming)]) < 15*time.Second {
		l.enqueue(event{Type: "unavailable", ID: m.ID})
		return
	}
	display := label(m.Name)
	r := &ring{
		dir:           d,
		caller:        l,
		callee:        next,
		callerDisplay: display,
		id:            m.ID,
		prompt:        randomID(),
		declineToken:  randomID(),
		pushed:        fromParked,
	}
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
	incomingPush := pushPayload{
		Type:       "incoming",
		ID:         r.prompt,
		Number:     l.id,
		Callee:     next.id,
		Name:       display,
		Decline:    r.declineToken,
		DeclineURL: "",
	}
	if next.push != nil {
		incomingPush.DeclineURL = next.push.DeclineURL
	}
	if fromParked {
		d.dispatchPush(next.id, next.push, incomingPush, "45", r)
	} else {
		next.enqueue(event{Type: "incoming", ID: r.prompt, Number: l.id, Name: display, Waiting: isWaiting})
		if next.push != nil && d.pusher != nil {
			sub := next.push
			calleeID := next.id
			r.ackTimer = time.AfterFunc(1500*time.Millisecond, func() {
				d.Lock()
				if r.caller.call != r || r.acked || r.pushed {
					d.Unlock()
					return
				}
				r.pushed = true
				d.Unlock()
				d.dispatchPush(calleeID, sub, incomingPush, "44", r)
			})
		}
	}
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
	conn.SetReadLimit(4096)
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
