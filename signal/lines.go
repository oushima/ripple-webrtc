package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// An address is a pronounceable compound such as sunfox. It is not a room
// credential. Only the two participants get a room ID, after an answer.
var beginnings = strings.Fields("sun ice red sea hot sky day oak pine mist soft moon cool rose fire warm snow dew lake wind hill rock milk gold sand mint rain aqua star jade wild leaf pear blue gray pink lime dawn noon plum moss lily fern sage clay deep cozy dusk fig dark wave west east slow fast calm high gem shy tiny pure bold loud fair tall good pale silk new big flat free low air fun joy hay pop fresh web key rich")
var endings = strings.Fields("bee fish bird fox bear owl hare jay pup cat bat fin ray ant seal frog hen crow cub dove swan lion goat kite duck cow wolf pig dog wren ape cod worm yak panda pony moth fern pie cake nut milk jam plum pear tree leaf bud sand bay pond beam land lake sea dew ice oak star moon sun snow hill rose fog day wind park twig ball dot hat van cup box gem bell ring pin sock car bag boot lamp book ship boat wing bark tea run town rain fall wave")

type directory struct {
	sync.Mutex
	entries map[string]*line
	recent  [64]string
	cursor  int
}
type line struct {
	*client
	call     *ring
	last     [4]time.Time
	attempts int
	busy     bool
	incoming [4]time.Time
	received int
}
type ring struct {
	caller, callee *line
	id, prompt     string
	timer          *time.Timer
}

func (d *directory) register(c *client) *line {
	d.Lock()
	defer d.Unlock()
	if d.entries == nil {
		d.entries = make(map[string]*line)
	}
	for attempt := 0; attempt < 128; attempt++ {
		var b [2]byte
		rand.Read(b[:])
		word := beginnings[int(b[0])%len(beginnings)] + endings[int(b[1])%len(endings)]
		if d.entries[word] != nil {
			continue
		}
		reused := false
		for _, recent := range d.recent {
			if word == recent {
				reused = true
				break
			}
		}
		if reused {
			continue
		}
		c.id = word
		l := &line{client: c}
		d.entries[word] = l
		l.enqueue(event{Type: "ready", Word: word})
		return l
	}
	return nil
}

// finish runs under the directory lock. The transaction ID prevents an old
// cancel or timeout from ending a later ring between the same two words.
func randomID() string { var id [16]byte; rand.Read(id[:]); return hex.EncodeToString(id[:]) }
func (r *ring) finish(reason string) {
	if r == nil || r.caller.call != r {
		return
	}
	r.timer.Stop()
	r.caller.call = nil
	r.callee.call = nil
	var room string
	if reason == "answered" {
		r.caller.busy, r.callee.busy = true, true
		room = randomID()
	}
	r.caller.enqueue(event{Type: reason, ID: r.id, Word: r.callee.id, Room: room})
	r.callee.enqueue(event{Type: reason, ID: r.prompt, Word: r.caller.id, Room: room})
}
func (d *directory) unregister(l *line) {
	d.Lock()
	defer d.Unlock()
	if d.entries[l.id] == l {
		delete(d.entries, l.id)
		d.recent[d.cursor%len(d.recent)] = l.id
		d.cursor++
		l.call.finish("cancelled")
	}
}
func (d *directory) handle(l *line, m event) {
	d.Lock()
	defer d.Unlock()
	if l.busy || d.entries[l.id] != l {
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
	if m.Type != "dial" {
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
	next := d.entries[m.Word]
	if next == nil || next == l || next.call != nil || next.busy || now.Sub(next.incoming[next.received%len(next.incoming)]) < 15*time.Second {
		l.enqueue(event{Type: "unavailable", ID: m.ID})
		return
	}
	next.incoming[next.received%len(next.incoming)] = now
	next.received++
	r := &ring{caller: l, callee: next, id: m.ID, prompt: randomID()}
	l.call = r
	next.call = r
	r.timer = time.AfterFunc(45*time.Second, func() { d.Lock(); defer d.Unlock(); r.finish("expired") })
	l.enqueue(event{Type: "ringing", ID: m.ID, Word: next.id})
	next.enqueue(event{Type: "incoming", ID: r.prompt, Word: l.id})
}
func (d *directory) listen(parent context.Context, conn *websocket.Conn) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	l := d.register(&client{send: make(chan []byte, 16), cancel: cancel})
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
		if json.Unmarshal(data, &msg) != nil || !valid.MatchString(msg.ID) || len(msg.Word) > 16 {
			return
		}
		d.handle(l, msg)
	}
}
