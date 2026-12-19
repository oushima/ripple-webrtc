package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"strings"
	"time"
)

type breakoutRoom struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Room string `json:"room"`
}

type waitingGuest struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type roomPolicy struct {
	Locked             bool           `json:"locked,omitempty"`
	Lobby              bool           `json:"lobby,omitempty"`
	HasPasscode        bool           `json:"hasPasscode,omitempty"`
	DisallowUnmute     bool           `json:"disallowUnmute,omitempty"`
	DisableChat        bool           `json:"disableChat,omitempty"`
	DisableVideo       bool           `json:"disableVideo,omitempty"`
	DisableScreenShare bool           `json:"disableScreenShare,omitempty"`
	LockCollab         bool           `json:"lockCollab,omitempty"`
	Spotlight          string         `json:"spotlight,omitempty"`
	Host               string         `json:"host,omitempty"`
	Cohosts            []string       `json:"cohosts,omitempty"`
	Waiting            []waitingGuest `json:"waiting,omitempty"`
	Breakouts          []breakoutRoom `json:"breakouts,omitempty"`
}

type roomMeta struct {
	host               string
	cohosts            map[string]bool
	locked             bool
	lobby              bool
	passcode           string
	disallowUnmute     bool
	disableChat        bool
	disableVideo       bool
	disableScreenShare bool
	lockCollab         bool
	spotlight          string
	waiting            map[string]*client
	waitingNames       map[string]string
	breakouts          []breakoutRoom
}

func newRoomMeta(hostID string) *roomMeta {
	return &roomMeta{
		host:         hostID,
		cohosts:      make(map[string]bool),
		waiting:      make(map[string]*client),
		waitingNames: make(map[string]string),
	}
}

func (m *roomMeta) isModerator(id string) bool {
	return id != "" && (m.host == id || m.cohosts[id])
}

func (m *roomMeta) snapshot() *roomPolicy {
	var cohosts []string
	for id := range m.cohosts {
		cohosts = append(cohosts, id)
	}
	var waiting []waitingGuest
	for id := range m.waiting {
		waiting = append(waiting, waitingGuest{ID: id, Name: m.waitingNames[id]})
	}
	return &roomPolicy{
		Locked:             m.locked,
		Lobby:              m.lobby,
		HasPasscode:        m.passcode != "",
		DisallowUnmute:     m.disallowUnmute,
		DisableChat:        m.disableChat,
		DisableVideo:       m.disableVideo,
		DisableScreenShare: m.disableScreenShare,
		LockCollab:         m.lockCollab,
		Spotlight:          m.spotlight,
		Host:               m.host,
		Cohosts:            cohosts,
		Waiting:            waiting,
		Breakouts:          m.breakouts,
	}
}

func randomHex16() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func (h *hub) broadcastRoomStateLocked(roomID string) {
	room := h.rooms[roomID]
	meta := h.meta[roomID]
	if room == nil || meta == nil {
		return
	}
	snap := meta.snapshot()
	for _, peer := range room {
		peer.enqueue(event{Type: "room-state", Policy: snap})
	}
}

type modPayload struct {
	Action             string         `json:"action"`
	Target             string         `json:"target,omitempty"`
	Passcode           string         `json:"passcode,omitempty"`
	Enabled            bool           `json:"enabled,omitempty"`
	DisallowUnmute     *bool          `json:"disallowUnmute,omitempty"`
	DisableChat        *bool          `json:"disableChat,omitempty"`
	DisableVideo       *bool          `json:"disableVideo,omitempty"`
	DisableScreenShare *bool          `json:"disableScreenShare,omitempty"`
	LockCollab         *bool          `json:"lockCollab,omitempty"`
	Text               string         `json:"text,omitempty"`
	Count              int            `json:"count,omitempty"`
	Names              []string       `json:"names,omitempty"`
	Breakouts          []breakoutRoom `json:"breakouts,omitempty"`
}

func (h *hub) handleMod(c *client, raw json.RawMessage) {
	var cmd modPayload
	if len(raw) == 0 || json.Unmarshal(raw, &cmd) != nil {
		return
	}
	h.Lock()
	defer h.Unlock()

	room := h.rooms[c.room]
	meta := h.meta[c.room]
	if room == nil || meta == nil || !meta.isModerator(c.id) {
		return
	}

	switch cmd.Action {
	case "lock":
		meta.locked = cmd.Enabled
	case "lobby":
		meta.lobby = cmd.Enabled
	case "passcode":
		p := strings.TrimSpace(cmd.Passcode)
		if len(p) > 32 {
			p = p[:32]
		}
		meta.passcode = p
	case "policy":
		if cmd.DisallowUnmute != nil {
			meta.disallowUnmute = *cmd.DisallowUnmute
		}
		if cmd.DisableChat != nil {
			meta.disableChat = *cmd.DisableChat
		}
		if cmd.DisableVideo != nil {
			meta.disableVideo = *cmd.DisableVideo
		}
		if cmd.DisableScreenShare != nil {
			meta.disableScreenShare = *cmd.DisableScreenShare
		}
		if cmd.LockCollab != nil {
			meta.lockCollab = *cmd.LockCollab
		}
	case "spotlight":
		if cmd.Target == "" || room[cmd.Target] != nil {
			meta.spotlight = cmd.Target
		}
	case "promote":
		if meta.host == c.id && cmd.Target != "" && cmd.Target != c.id && room[cmd.Target] != nil {
			meta.cohosts[cmd.Target] = true
		}
	case "demote":
		if meta.host == c.id {
			delete(meta.cohosts, cmd.Target)
		}
	case "mute-all":
		for id, peer := range room {
			if id != c.id {
				peer.enqueue(event{Type: "mod-event", Action: "mute-all", ID: c.id})
			}
		}
		return
	case "lower-all-hands":
		for _, peer := range room {
			peer.enqueue(event{Type: "mod-event", Action: "lower-all-hands", ID: c.id})
		}
		return
	case "kick":
		if target := room[cmd.Target]; target != nil && cmd.Target != meta.host {
			target.enqueue(event{Type: "mod-event", Action: "kicked", ID: c.id})
			time.AfterFunc(120*time.Millisecond, target.cancel)
		}
		return
	case "end-all":
		if meta.host != c.id {
			return
		}
		for _, peer := range room {
			peer.enqueue(event{Type: "mod-event", Action: "ended-all", ID: c.id})
			time.AfterFunc(120*time.Millisecond, peer.cancel)
		}
		for _, guest := range meta.waiting {
			guest.enqueue(event{Type: "mod-event", Action: "ended-all", ID: c.id})
			time.AfterFunc(120*time.Millisecond, guest.cancel)
		}
		return
	case "admit":
		guest := meta.waiting[cmd.Target]
		if guest == nil {
			return
		}
		delete(meta.waiting, cmd.Target)
		delete(meta.waitingNames, cmd.Target)
		var ids []string
		for id, other := range room {
			ids = append(ids, id)
			other.enqueue(event{Type: "joined", ID: guest.id})
		}
		room[guest.id] = guest
		guest.enqueue(event{Type: "peers", IDs: ids, Pong: true, Turn: h.turn != nil})
	case "deny":
		guest := meta.waiting[cmd.Target]
		if guest == nil {
			return
		}
		delete(meta.waiting, cmd.Target)
		delete(meta.waitingNames, cmd.Target)
		guest.enqueue(event{Type: "room-denied", Reason: "denied"})
		time.AfterFunc(120*time.Millisecond, guest.cancel)
	case "breakouts-open":
		n := cmd.Count
		if n < 2 {
			n = 2
		}
		if n > 8 {
			n = 8
		}
		var list []breakoutRoom
		for i := 0; i < n; i++ {
			name := ""
			if i < len(cmd.Names) {
				name = strings.TrimSpace(cmd.Names[i])
			}
			if name == "" {
				name = "Room " + string(rune('1'+i))
			}
			list = append(list, breakoutRoom{
				ID:   "bo-" + string(rune('1'+i)),
				Name: name,
				Room: randomHex16(),
			})
		}
		meta.breakouts = list
	case "breakouts-close":
		meta.breakouts = nil
		for _, peer := range room {
			peer.enqueue(event{Type: "mod-event", Action: "breakouts-close", ID: c.id})
		}
	case "breakout-broadcast":
		text := strings.TrimSpace(cmd.Text)
		if len(text) > 280 || text == "" {
			return
		}
		for _, peer := range room {
			peer.enqueue(event{Type: "mod-event", Action: "broadcast", ID: c.id, Reason: text})
		}
		for _, br := range meta.breakouts {
			for _, peer := range h.rooms[br.Room] {
				peer.enqueue(event{Type: "mod-event", Action: "broadcast", ID: c.id, Reason: text})
			}
		}
		return
	default:
		return
	}

	h.broadcastRoomStateLocked(c.room)
}
