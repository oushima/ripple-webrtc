package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

func TestBillingCycleStart(t *testing.T) {
	cases := []struct {
		now  time.Time
		day  int
		want time.Time
	}{
		{
			now:  time.Date(2026, 12, 19, 6, 0, 0, 0, time.UTC),
			day:  1,
			want: time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC),
		},
		{
			now:  time.Date(2026, 12, 19, 6, 0, 0, 0, time.UTC),
			day:  25,
			want: time.Date(2026, 11, 25, 0, 0, 0, 0, time.UTC),
		},
		{
			now:  time.Date(2027, 1, 5, 12, 0, 0, 0, time.UTC),
			day:  15,
			want: time.Date(2026, 12, 15, 0, 0, 0, 0, time.UTC),
		},
		{
			now:  time.Date(2027, 1, 15, 0, 0, 1, 0, time.UTC),
			day:  15,
			want: time.Date(2027, 1, 15, 0, 0, 0, 0, time.UTC),
		},
	}
	for _, tc := range cases {
		got := billingCycleStart(tc.now, tc.day)
		if !got.Equal(tc.want) {
			t.Fatalf("billingCycleStart(%v, %d) = %v, want %v", tc.now, tc.day, got, tc.want)
		}
	}
}

func TestTurnQuotaCutoffAndCycleReset(t *testing.T) {
	var egress atomic.Int64
	var gqlFail atomic.Bool
	var turnCalls atomic.Int32
	var gqlCalls atomic.Int32

	mockCF := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/graphql":
			gqlCalls.Add(1)
			if r.Header.Get("Authorization") != "Bearer analytics-secret" {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			if gqlFail.Load() {
				http.Error(w, "upstream down", http.StatusBadGateway)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": map[string]any{
					"viewer": map[string]any{
						"accounts": []any{
							map[string]any{
								"callsTurnUsageAdaptiveGroups": []any{
									map[string]any{"sum": map[string]any{"egressBytes": egress.Load()}},
								},
							},
						},
					},
				},
			})
		case r.URL.Path == "/v1/turn/keys/key-123/credentials/generate-ice-servers":
			turnCalls.Add(1)
			if r.Header.Get("Authorization") != "Bearer turn-secret" {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			var reqBody map[string]any
			if err := json.NewDecoder(r.Body).Decode(&reqBody); err != nil {
				http.Error(w, "bad json", http.StatusBadRequest)
				return
			}
			if reqBody["customIdentifier"] != "r-aaaaaaaaaaaaaaaa" {
				http.Error(w, "unexpected customIdentifier", http.StatusBadRequest)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"iceServers": []any{
					map[string]any{"urls": []string{"stun:stun.cloudflare.com:3478"}},
					map[string]any{
						"urls": []string{
							"turn:turn.cloudflare.com:3478?transport=udp",
							"turns:turn.cloudflare.com:443?transport=tcp",
						},
						"username":   "u-temp",
						"credential": "c-temp",
					},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer mockCF.Close()

	clock := time.Date(2026, 12, 19, 10, 0, 0, 0, time.UTC)
	provider := &turnProvider{
		keyID:          "key-123",
		apiToken:       "turn-secret",
		accountID:      "acct-1",
		analyticsToken: "analytics-secret",
		billingDay:     1,
		capBytes:       920 * bytesPerGB,
		ttlSeconds:     1800,
		turnBaseURL:    mockCF.URL,
		graphqlURL:     mockCF.URL + "/graphql",
		client:         mockCF.Client(),
		now:            func() time.Time { return clock },
	}

	room := strings.Repeat("a", 32)
	ctx := context.Background()

	// 1. Under quota: generates TURN credentials and strips redundant STUN entry.
	egress.Store(100 * bytesPerGB)
	res := provider.generate(ctx, room)
	if !res.Available || res.Reason != "" {
		t.Fatalf("expected available TURN under quota, got %+v", res)
	}
	if !strings.Contains(string(res.ICEServers), "turns:turn.cloudflare.com:443?transport=tcp") ||
		strings.Contains(string(res.ICEServers), "stun:") {
		t.Fatalf("unexpected iceServers payload: %s", res.ICEServers)
	}
	if gqlCalls.Load() != 1 || turnCalls.Load() != 1 {
		t.Fatalf("expected 1 gql + 1 turn call, got %d / %d", gqlCalls.Load(), turnCalls.Load())
	}

	// 2. Cached quota avoids redundant GraphQL queries within TTL.
	res = provider.generate(ctx, room)
	if !res.Available || gqlCalls.Load() != 1 || turnCalls.Load() != 2 {
		t.Fatalf("expected cached quota hit, got avail=%v gql=%d turn=%d", res.Available, gqlCalls.Load(), turnCalls.Load())
	}

	// 3. Advance past cache TTL with usage >= cap -> blocks TURN and returns reason "quota".
	clock = clock.Add(6 * time.Minute)
	egress.Store(920 * bytesPerGB)
	res = provider.generate(ctx, room)
	if res.Available || res.Reason != "quota" {
		t.Fatalf("expected quota cutoff, got %+v", res)
	}
	if turnCalls.Load() != 2 {
		t.Fatalf("must not mint credentials when over quota, turnCalls=%d", turnCalls.Load())
	}

	// 4. Advance into the next billing cycle (Jan 1) -> egress resets to 0 and TURN auto-re-enables!
	clock = time.Date(2027, 1, 1, 0, 1, 0, 0, time.UTC)
	egress.Store(0)
	res = provider.generate(ctx, room)
	if !res.Available || turnCalls.Load() != 3 {
		t.Fatalf("expected TURN to re-enable in new billing cycle, got %+v turnCalls=%d", res, turnCalls.Load())
	}

	// 5. Analytics failure fails closed so quota can never be bypassed silently.
	clock = clock.Add(6 * time.Minute)
	gqlFail.Store(true)
	res = provider.generate(ctx, room)
	if res.Available || res.Reason != "unavailable" || turnCalls.Load() != 3 {
		t.Fatalf("expected fail-closed on analytics error, got %+v turnCalls=%d", res, turnCalls.Load())
	}
}

func TestRoomWebSocketTurnRequestAndRateLimit(t *testing.T) {
	mockCF := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"iceServers": []any{
				map[string]any{
					"urls":       []string{"turns:turn.cloudflare.com:443?transport=tcp"},
					"username":   "u-ws",
					"credential": "c-ws",
				},
			},
		})
	}))
	defer mockCF.Close()

	h := &hub{
		rooms: make(map[string]map[string]*client),
		turn: &turnProvider{
			keyID:       "key-ws",
			apiToken:    "tok-ws",
			turnBaseURL: mockCF.URL,
			client:      mockCF.Client(),
		},
	}
	srv := httptest.NewServer(h)
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+srv.URL[4:], &websocket.DialOptions{
		HTTPHeader: http.Header{"Origin": {srv.URL}},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()

	if err := wsjson.Write(ctx, conn, map[string]string{
		"type": "join",
		"id":   strings.Repeat("a", 32),
		"room": strings.Repeat("b", 32),
	}); err != nil {
		t.Fatal(err)
	}
	var peers event
	if err := wsjson.Read(ctx, conn, &peers); err != nil || peers.Type != "peers" || !peers.Pong || !peers.Turn {
		t.Fatalf("expected peers handshake with pong & turn flags, got %+v err=%v", peers, err)
	}

	// Ping/pong liveness check returns pong immediately without disturbing signaling.
	if err := wsjson.Write(ctx, conn, map[string]string{"type": "ping"}); err != nil {
		t.Fatal(err)
	}
	var pong event
	if err := wsjson.Read(ctx, conn, &pong); err != nil || pong.Type != "pong" {
		t.Fatalf("expected pong response, got %+v err=%v", pong, err)
	}

	// First request succeeds and returns TURN servers.
	if err := wsjson.Write(ctx, conn, map[string]string{"type": "turn"}); err != nil {
		t.Fatal(err)
	}
	var turnResp event
	if err := wsjson.Read(ctx, conn, &turnResp); err != nil {
		t.Fatal(err)
	}
	if turnResp.Type != "turn" || turnResp.Available == nil || !*turnResp.Available || !strings.Contains(string(turnResp.ICEServers), "turns:turn.cloudflare.com:443") {
		t.Fatalf("unexpected first turn response: %+v", turnResp)
	}

	// Immediate second request is rate-limited without breaking the room socket.
	if err := wsjson.Write(ctx, conn, map[string]string{"type": "turn"}); err != nil {
		t.Fatal(err)
	}
	var limited event
	if err := wsjson.Read(ctx, conn, &limited); err != nil {
		t.Fatal(err)
	}
	if limited.Type != "turn" || limited.Available == nil || *limited.Available || limited.Reason != "rate_limited" {
		t.Fatalf("expected rate_limited response, got %+v", limited)
	}
}

func TestHealthzAdvertisesTurnWhenConfigured(t *testing.T) {
	const origin = "https://team.example"
	h := &hub{
		origin: origin,
		rooms:  make(map[string]map[string]*client),
		turn:   &turnProvider{keyID: "k", apiToken: "t"},
	}
	srv := httptest.NewServer(routesWithHub("", origin, h))
	defer srv.Close()

	req, _ := http.NewRequest(http.MethodHead, srv.URL+"/healthz", nil)
	req.Header.Set("Origin", origin)
	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.Header.Get("X-Ripple-Turn") != "1" {
		t.Fatalf("expected X-Ripple-Turn: 1, got %q", resp.Header.Get("X-Ripple-Turn"))
	}
	if !strings.Contains(resp.Header.Get("Access-Control-Expose-Headers"), "X-Ripple-Turn") {
		t.Fatalf("expected X-Ripple-Turn in Access-Control-Expose-Headers, got %q", resp.Header.Get("Access-Control-Expose-Headers"))
	}
}
