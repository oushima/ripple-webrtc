package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultCloudflareTurnBase     = "https://rtc.live.cloudflare.com"
	defaultCloudflareGraphQLEndpt = "https://api.cloudflare.com/client/v4/graphql"
	defaultTurnCapGB              = 920 // Leave an 80 GB buffer below Cloudflare's 1,000 GB free tier.
	defaultTurnTTLSeconds         = 1800
	bytesPerGB                    = 1_000_000_000
	normalQuotaCacheTTL           = 5 * time.Minute
	highUsageQuotaCacheTTL        = 1 * time.Minute
)

// turnProvider issues short-lived Cloudflare Realtime TURN credentials on demand
// and automatically disables itself whenever monthly egress reaches the configured
// cap, re-enabling automatically once the next billing cycle resets to 0.
type turnProvider struct {
	keyID          string
	apiToken       string
	accountID      string
	analyticsToken string
	billingDay     int
	capBytes       int64
	ttlSeconds     int
	turnBaseURL    string
	graphqlURL     string
	client         *http.Client
	now            func() time.Time

	mu             sync.Mutex
	cachedCycle    time.Time
	cachedBytes    int64
	cachedAt       time.Time
	hasCachedQuota bool
	checking       bool
	checkDone      chan struct{}
}

type turnResult struct {
	Available  bool
	Reason     string
	ICEServers json.RawMessage
}

func newTurnProviderFromEnv() *turnProvider {
	keyID := strings.TrimSpace(os.Getenv("CF_TURN_TOKEN_ID"))
	apiToken := strings.TrimSpace(os.Getenv("CF_TURN_API_TOKEN"))
	if keyID == "" || apiToken == "" {
		return nil
	}
	billingDay := 1
	if raw := strings.TrimSpace(os.Getenv("CF_BILLING_DAY")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 1 && n <= 28 {
			billingDay = n
		}
	}
	capGB := int64(defaultTurnCapGB)
	if raw := strings.TrimSpace(os.Getenv("CF_TURN_CAP_GB")); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil && n > 0 {
			capGB = n
		}
	}
	ttl := defaultTurnTTLSeconds
	if raw := strings.TrimSpace(os.Getenv("CF_TURN_TTL")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 60 && n <= 86400 {
			ttl = n
		}
	}
	jar, _ := cookiejar.New(nil)
	return &turnProvider{
		keyID:          keyID,
		apiToken:       apiToken,
		accountID:      strings.TrimSpace(os.Getenv("CF_ACCOUNT_ID")),
		analyticsToken: strings.TrimSpace(os.Getenv("CF_ANALYTICS_TOKEN")),
		billingDay:     billingDay,
		capBytes:       capGB * bytesPerGB,
		ttlSeconds:     ttl,
		turnBaseURL:    defaultCloudflareTurnBase,
		graphqlURL:     defaultCloudflareGraphQLEndpt,
		client:         &http.Client{Timeout: 5 * time.Second, Jar: jar},
		now:            time.Now,
	}
}

func billingCycleStart(now time.Time, billingDay int) time.Time {
	u := now.UTC()
	if billingDay < 1 {
		billingDay = 1
	} else if billingDay > 28 {
		billingDay = 28
	}
	y, m, d := u.Year(), u.Month(), u.Day()
	if d < billingDay {
		firstOfMonth := time.Date(y, m, 1, 0, 0, 0, 0, time.UTC)
		prev := firstOfMonth.AddDate(0, -1, 0)
		return time.Date(prev.Year(), prev.Month(), billingDay, 0, 0, 0, 0, time.UTC)
	}
	return time.Date(y, m, billingDay, 0, 0, 0, 0, time.UTC)
}

func (p *turnProvider) currentTime() time.Time {
	if p.now != nil {
		return p.now()
	}
	return time.Now()
}

func (p *turnProvider) httpClient() *http.Client {
	if p.client != nil {
		return p.client
	}
	return http.DefaultClient
}

func (p *turnProvider) quotaAllowed(ctx context.Context) (bool, string) {
	if p.accountID == "" || p.analyticsToken == "" || p.capBytes <= 0 {
		return true, ""
	}
	now := p.currentTime().UTC()
	cycle := billingCycleStart(now, p.billingDay)

	for {
		p.mu.Lock()
		if p.hasCachedQuota && p.cachedCycle.Equal(cycle) {
			ttl := normalQuotaCacheTTL
			if p.cachedBytes >= (p.capBytes*4)/5 {
				ttl = highUsageQuotaCacheTTL
			}
			if now.Sub(p.cachedAt) < ttl {
				under := p.cachedBytes < p.capBytes
				p.mu.Unlock()
				if !under {
					return false, "quota"
				}
				return true, ""
			}
		}
		if p.checking {
			wait := p.checkDone
			p.mu.Unlock()
			select {
			case <-wait:
				now = p.currentTime().UTC()
				cycle = billingCycleStart(now, p.billingDay)
				continue
			case <-ctx.Done():
				return false, "unavailable"
			}
		}
		p.checking = true
		done := make(chan struct{})
		p.checkDone = done
		p.mu.Unlock()

		egress, err := p.fetchMonthlyEgress(ctx, cycle, now)

		p.mu.Lock()
		p.checking = false
		close(done)
		if err == nil {
			p.cachedCycle = cycle
			p.cachedBytes = egress
			p.cachedAt = now
			p.hasCachedQuota = true
		}
		p.mu.Unlock()

		if err != nil {
			// Fail closed when quota tracking is configured so an analytics outage
			// cannot silently push usage past the free-tier ceiling.
			return false, "unavailable"
		}
		if egress >= p.capBytes {
			return false, "quota"
		}
		return true, ""
	}
}

func (p *turnProvider) fetchMonthlyEgress(ctx context.Context, since, until time.Time) (int64, error) {
	const query = `query($accountTag: String!, $since: Time!, $until: Time!) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      callsTurnUsageAdaptiveGroups(
        limit: 10000
        filter: { datetime_geq: $since, datetime_leq: $until }
      ) {
        sum {
          egressBytes
        }
      }
    }
  }
}`
	payload := map[string]any{
		"query": query,
		"variables": map[string]any{
			"accountTag": p.accountID,
			"since":      since.UTC().Format(time.RFC3339),
			"until":      until.UTC().Format(time.RFC3339),
		},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return 0, err
	}
	endpoint := p.graphqlURL
	if endpoint == "" {
		endpoint = defaultCloudflareGraphQLEndpt
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+p.analyticsToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := p.httpClient().Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("graphql status %d", resp.StatusCode)
	}
	var parsed struct {
		Data struct {
			Viewer struct {
				Accounts []struct {
					Groups []struct {
						Sum struct {
							EgressBytes int64 `json:"egressBytes"`
						} `json:"sum"`
					} `json:"callsTurnUsageAdaptiveGroups"`
				} `json:"accounts"`
			} `json:"viewer"`
		} `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&parsed); err != nil {
		return 0, err
	}
	if len(parsed.Errors) > 0 || len(parsed.Data.Viewer.Accounts) == 0 {
		return 0, errors.New("graphql query failed")
	}
	var total int64
	for _, group := range parsed.Data.Viewer.Accounts[0].Groups {
		if group.Sum.EgressBytes > 0 {
			total += group.Sum.EgressBytes
		}
	}
	return total, nil
}

func (p *turnProvider) generate(ctx context.Context, room string) turnResult {
	if p == nil || p.keyID == "" || p.apiToken == "" {
		return turnResult{Available: false, Reason: "unconfigured"}
	}
	if ok, reason := p.quotaAllowed(ctx); !ok {
		return turnResult{Available: false, Reason: reason}
	}
	ttl := p.ttlSeconds
	if ttl < 60 {
		ttl = defaultTurnTTLSeconds
	}
	reqBody := map[string]any{"ttl": ttl}
	if len(room) >= 16 {
		reqBody["customIdentifier"] = "r-" + room[:16]
	}
	raw, err := json.Marshal(reqBody)
	if err != nil {
		return turnResult{Available: false, Reason: "unavailable"}
	}
	base := strings.TrimRight(p.turnBaseURL, "/")
	if base == "" {
		base = defaultCloudflareTurnBase
	}
	endpoint := base + "/v1/turn/keys/" + url.PathEscape(p.keyID) + "/credentials/generate-ice-servers"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		return turnResult{Available: false, Reason: "unavailable"}
	}
	req.Header.Set("Authorization", "Bearer "+p.apiToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := p.httpClient().Do(req)
	if err != nil {
		return turnResult{Available: false, Reason: "unavailable"}
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return turnResult{Available: false, Reason: "unavailable"}
	}
	var out struct {
		ICEServers []struct {
			URLs       any    `json:"urls"`
			Username   string `json:"username,omitempty"`
			Credential string `json:"credential,omitempty"`
		} `json:"iceServers"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&out); err != nil {
		return turnResult{Available: false, Reason: "unavailable"}
	}
	// Keep only TURN entries (clients already have STUN configured) and verify valid URLs.
	type iceServer struct {
		URLs       []string `json:"urls"`
		Username   string   `json:"username"`
		Credential string   `json:"credential"`
	}
	var relays []iceServer
	for _, entry := range out.ICEServers {
		if entry.Username == "" || entry.Credential == "" {
			continue
		}
		var urls []string
		switch v := entry.URLs.(type) {
		case string:
			if strings.HasPrefix(v, "turn:") || strings.HasPrefix(v, "turns:") {
				urls = append(urls, v)
			}
		case []any:
			for _, item := range v {
				if s, ok := item.(string); ok && (strings.HasPrefix(s, "turn:") || strings.HasPrefix(s, "turns:")) {
					urls = append(urls, s)
				}
			}
		}
		if len(urls) > 0 {
			relays = append(relays, iceServer{
				URLs:       urls,
				Username:   entry.Username,
				Credential: entry.Credential,
			})
		}
	}
	if len(relays) == 0 {
		return turnResult{Available: false, Reason: "unavailable"}
	}
	encoded, err := json.Marshal(relays)
	if err != nil {
		return turnResult{Available: false, Reason: "unavailable"}
	}
	return turnResult{Available: true, ICEServers: encoded}
}
