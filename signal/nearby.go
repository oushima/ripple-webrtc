package main

import (
	"math"
	"strings"
	"time"
)

// Both endpoints opt in. Each integer step represents 0.002 degrees.
// Test distance between cell centers, including across the date line.
const nearbyLifetime = 2 * time.Minute
const nearbyMetres = 500

type area struct{ lat, lon int }

func (a area) near(b area) bool {
	const radians = math.Pi / 90000
	const radius = 6371000.0
	if a.lat-b.lat > 3 || b.lat-a.lat > 3 {
		return false
	}
	dy := math.Sin(float64(a.lat-b.lat) * radians / 2)
	dx := math.Sin(float64(a.lon-b.lon) * radians / 2)
	limit := math.Sin(nearbyMetres / (2 * radius))
	return dy*dy+math.Cos(float64(a.lat)*radians)*math.Cos(float64(b.lat)*radians)*dx*dx <= limit*limit
}

type nearbyUser struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type listing struct {
	user    nearbyUser
	owner   *line
	area    area
	request string
	until   time.Time
	timer   *time.Timer
}

// All access is under the directory lock. There is no stored location on a
// reservation, and a listing cannot be recovered with the line.
func (d *directory) discover(l *line, m event) {
	now := time.Now()
	name := label(m.Name)
	if len(m.Area) != 2 || m.Area[0] < -45000 || m.Area[0] > 45000 || m.Area[1] < -90000 || m.Area[1] > 90000 || strings.TrimSpace(name) == "" || l.listing != nil || now.Before(l.nextSearch) {
		l.enqueue(event{Type: "nearby-denied", ID: m.ID})
		return
	}
	l.nextSearch = now.Add(3 * time.Second)
	if d.visible == nil {
		d.visible = make(map[string]*listing)
	}
	item := &listing{user: nearbyUser{randomID(), name}, owner: l, area: area{m.Area[0], m.Area[1]}, request: m.ID, until: now.Add(nearbyLifetime)}
	reply := event{Type: "nearby", ID: m.ID}
	for _, peer := range d.visible {
		if now.Before(peer.until) && item.area.near(peer.area) {
			reply.Nearby = append(reply.Nearby, peer.user)
			// Keep even worst-case JSON escaping below the client's 64 KiB
			// initial message ceiling. Never advertise a rejected listing.
			if len(reply.Nearby) > 128 {
				l.enqueue(event{Type: "nearby-full", ID: m.ID})
				return
			}
		}
	}
	for _, u := range reply.Nearby {
		peer := d.visible[u.ID]
		peer.owner.enqueue(event{Type: "nearby-add", ID: peer.request, Nearby: []nearbyUser{item.user}})
	}
	l.listing = item
	d.visible[item.user.ID] = item
	item.timer = time.AfterFunc(nearbyLifetime, func() { d.expire(item) })
	l.enqueue(reply)
}
func (d *directory) expire(item *listing) {
	d.Lock()
	defer d.Unlock()
	if item.owner.listing != item {
		return
	}
	d.conceal(item.owner)
	item.owner.enqueue(event{Type: "nearby-ended", ID: item.request})
}
func (d *directory) conceal(l *line) {
	item := l.listing
	if item == nil {
		return
	}
	l.listing = nil
	delete(d.visible, item.user.ID)
	item.timer.Stop()
	for _, peer := range d.visible {
		if item.area.near(peer.area) {
			peer.owner.enqueue(event{Type: "nearby-remove", ID: peer.request, To: item.user.ID})
		}
	}
}
func (d *directory) nearbyTarget(l *line, id string) *line {
	a, b := l.listing, d.visible[id]
	now := time.Now()
	if a == nil || b == nil || a == b || !now.Before(a.until) || !now.Before(b.until) || !a.area.near(b.area) {
		return nil
	}
	return b.owner
}
