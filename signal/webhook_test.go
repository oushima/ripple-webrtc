package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestWebhookMeetSlackAndJSON(t *testing.T) {
	srv := httptest.NewServer(routes("", "https://oushima.github.io"))
	defer srv.Close()

	// 1. Slack form-encoded slash command
	form := url.Values{}
	form.Set("command", "/ripple")
	form.Set("text", "Design sync")
	resp, err := http.Post(srv.URL+"/api/webhook/meet", "application/x-www-form-urlencoded", strings.NewReader(form.Encode()))
	if err != nil {
		t.Fatalf("slack post: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}
	var slackOut struct {
		ResponseType string `json:"response_type"`
		Text         string `json:"text"`
		Room         string `json:"room"`
		URL          string `json:"url"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&slackOut); err != nil {
		t.Fatalf("decode slack: %v", err)
	}
	if slackOut.ResponseType != "in_channel" || !valid.MatchString(slackOut.Room) || !strings.Contains(slackOut.URL, "#room="+slackOut.Room) {
		t.Fatalf("unexpected slack response: %+v", slackOut)
	}
	if !strings.Contains(slackOut.Text, "Design sync") {
		t.Fatalf("expected title in slack text: %q", slackOut.Text)
	}

	// 2. Generic JSON webhook
	resp2, err := http.Post(srv.URL+"/api/webhook/meet", "application/json", strings.NewReader(`{"title":"Standup"}`))
	if err != nil {
		t.Fatalf("json post: %v", err)
	}
	defer resp2.Body.Close()
	if resp2.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp2.StatusCode)
	}
	var jsonOut struct {
		Room  string `json:"room"`
		URL   string `json:"url"`
		Title string `json:"title"`
	}
	if err := json.NewDecoder(resp2.Body).Decode(&jsonOut); err != nil {
		t.Fatalf("decode json: %v", err)
	}
	if !valid.MatchString(jsonOut.Room) || jsonOut.Title != "Standup" || !strings.HasPrefix(jsonOut.URL, "https://oushima.github.io/ripple-webrtc/#room=") {
		t.Fatalf("unexpected json response: %+v", jsonOut)
	}
}
