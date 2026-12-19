package main

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
)

func appBaseURL(origin string) string {
	if custom := strings.TrimRight(strings.TrimSpace(os.Getenv("RIPPLE_APP_URL")), "/"); custom != "" {
		return custom
	}
	if origin != "" {
		return strings.TrimRight(origin, "/") + "/ripple-webrtc/"
	}
	return "https://oushima.github.io/ripple-webrtc/"
}

// handleWebhookMeet handles Slack slash commands (form-encoded) and generic
// JSON webhook/Zapier/n8n requests to mint an instant Ripple meeting link.
// Zero database, $0 ongoing cost.
func (h *hub) handleWebhookMeet(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	ct := strings.ToLower(r.Header.Get("Content-Type"))
	isSlack := strings.Contains(ct, "application/x-www-form-urlencoded")

	title := ""
	if isSlack {
		if err := r.ParseForm(); err == nil {
			title = strings.TrimSpace(r.FormValue("text"))
		}
	} else {
		var body struct {
			Title string `json:"title"`
			Text  string `json:"text"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err == nil {
			title = strings.TrimSpace(body.Title)
			if title == "" {
				title = strings.TrimSpace(body.Text)
			}
		}
	}
	if len(title) > 80 {
		title = title[:80]
	}

	room := randomHex16()
	base := appBaseURL(h.origin)
	if !strings.HasSuffix(base, "/") {
		base += "/"
	}
	meetURL := base + "#room=" + room

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")

	if isSlack {
		label := "Join Ripple call"
		if title != "" {
			label = "Join Ripple call — " + title
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"response_type": "in_channel",
			"text":          label + ": " + meetURL,
			"room":          room,
			"url":           meetURL,
		})
		return
	}

	_ = json.NewEncoder(w).Encode(map[string]any{
		"room":  room,
		"url":   meetURL,
		"title": title,
	})
}
