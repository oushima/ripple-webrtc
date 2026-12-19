package main

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

func decryptWebPushTest(t *testing.T, uaPriv *ecdh.PrivateKey, auth []byte, body []byte) []byte {
	t.Helper()
	if len(body) < 16+4+1+65+17 {
		t.Fatalf("ciphertext too short: %d", len(body))
	}
	salt := body[:16]
	rs := binary.BigEndian.Uint32(body[16:20])
	if rs < 18 {
		t.Fatalf("invalid record size: %d", rs)
	}
	idLen := int(body[20])
	if idLen != 65 {
		t.Fatalf("unexpected keyid length: %d", idLen)
	}
	asPubBytes := body[21 : 21+idLen]
	ciphertext := body[21+idLen:]

	asPub, err := ecdh.P256().NewPublicKey(asPubBytes)
	if err != nil {
		t.Fatal(err)
	}
	shared, err := uaPriv.ECDH(asPub)
	if err != nil {
		t.Fatal(err)
	}
	uaPubBytes := uaPriv.PublicKey().Bytes()
	keyInfo := append([]byte("WebPush: info\x00"), uaPubBytes...)
	keyInfo = append(keyInfo, asPubBytes...)
	ikm := hkdfExtractExpand(auth, shared, keyInfo, 32)
	cek := hkdfExtractExpand(salt, ikm, []byte("Content-Encoding: aes128gcm\x00"), 16)
	nonce := hkdfExtractExpand(salt, ikm, []byte("Content-Encoding: nonce\x00"), 12)

	block, err := aes.NewCipher(cek)
	if err != nil {
		t.Fatal(err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatal(err)
	}
	padded, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(padded) == 0 || padded[len(padded)-1] != 2 {
		t.Fatalf("missing RFC 8188 final delimiter: %v", padded)
	}
	return padded[:len(padded)-1]
}

func makeTestUAKeys(t *testing.T) (*ecdh.PrivateKey, []byte, pushKeys) {
	t.Helper()
	uaPriv, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	auth := make([]byte, 16)
	if _, err := rand.Read(auth); err != nil {
		t.Fatal(err)
	}
	return uaPriv, auth, pushKeys{
		P256dh: b64url.EncodeToString(uaPriv.PublicKey().Bytes()),
		Auth:   b64url.EncodeToString(auth),
	}
}

func TestWebPushCryptoAndVAPID(t *testing.T) {
	sender := newPushSender("https://ripple.example")
	if sender == nil || len(sender.pubUncomp) != 65 {
		t.Fatal("failed to construct pushSender")
	}
	uaPriv, auth, keys := makeTestUAKeys(t)
	sub := &pushSub{
		Endpoint: "https://fcm.googleapis.com/fcm/send/sample-token",
		Keys:     keys,
	}
	if !validPushSub(sub, false) {
		t.Fatal("valid FCM subscription rejected")
	}
	plain := []byte(`{"type":"incoming","id":"0123456789abcdef0123456789abcdef","number":"123456","name":"River"}`)
	enc, err := encryptWebPush(sub, plain)
	if err != nil {
		t.Fatal(err)
	}
	got := decryptWebPushTest(t, uaPriv, auth, enc)
	if !bytes.Equal(got, plain) {
		t.Fatalf("decrypted mismatch: got %s", got)
	}

	hdr, err := sender.vapidAuth(sub.Endpoint, time.Now())
	if err != nil || !strings.HasPrefix(hdr, "vapid t=") {
		t.Fatalf("bad vapid header: %q %v", hdr, err)
	}
	parts := strings.Split(strings.TrimPrefix(hdr, "vapid t="), ", k=")
	if len(parts) != 2 || parts[1] != sender.pubB64 {
		t.Fatalf("bad vapid parts: %v", parts)
	}
	jwtParts := strings.Split(parts[0], ".")
	if len(jwtParts) != 3 {
		t.Fatalf("bad jwt segments: %v", jwtParts)
	}
	sig, err := b64url.DecodeString(jwtParts[2])
	if err != nil || len(sig) != 64 {
		t.Fatalf("bad jwt signature: %v", err)
	}
	digest := sha256.Sum256([]byte(jwtParts[0] + "." + jwtParts[1]))
	r := new(big.Int).SetBytes(sig[:32])
	s := new(big.Int).SetBytes(sig[32:])
	pubX := new(big.Int).SetBytes(sender.pubUncomp[1:33])
	pubY := new(big.Int).SetBytes(sender.pubUncomp[33:65])
	pub := &ecdsa.PublicKey{Curve: elliptic.P256(), X: pubX, Y: pubY}
	if !ecdsa.Verify(pub, digest[:], r, s) {
		t.Fatal("VAPID ES256 signature verification failed")
	}
}

func TestPushSubscriptionValidation(t *testing.T) {
	_, _, keys := makeTestUAKeys(t)
	bad := []*pushSub{
		nil,
		{Endpoint: "http://fcm.googleapis.com/fcm/send/abc", Keys: keys},
		{Endpoint: "https://127.0.0.1/fcm/send/abc", Keys: keys},
		{Endpoint: "https://evil.example/fcm/send/abc", Keys: keys},
		{Endpoint: "https://fcm.googleapis.com:8443/fcm/send/abc", Keys: keys},
		{Endpoint: "https://fcm.googleapis.com/", Keys: keys},
		{Endpoint: "https://u" + "@fcm.googleapis.com/fcm/send/abc", Keys: keys},
		{Endpoint: "https://fcm.googleapis.com/fcm/send/abc", Keys: keys, DeclineURL: "https://evil.example/steal"},
		{Endpoint: "https://fcm.googleapis.com/fcm/send/abc", Keys: keys, DeclineURL: "http://evil.example/push/decline"},
		{Endpoint: "https://fcm.googleapis.com/fcm/send/abc", Keys: pushKeys{P256dh: "bad", Auth: keys.Auth}},
	}
	for i, sub := range bad {
		if validPushSub(sub, false) {
			t.Fatalf("case %d unexpectedly accepted", i)
		}
	}
	goodApple := &pushSub{
		Endpoint:   "https://web.push.apple.com/Q12345",
		Keys:       keys,
		DeclineURL: "https://signal.example/push/decline",
	}
	if !validPushSub(goodApple, false) {
		t.Fatal("valid Apple Web Push subscription rejected")
	}
}

func TestParkedLineWakeupCancelAndDecline(t *testing.T) {
	const origin = "https://ripple.example"
	uaPriv, auth, keys := makeTestUAKeys(t)
	received := make(chan pushPayload, 8)
	var statusCode atomic.Int32
	statusCode.Store(http.StatusCreated)

	pushSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Content-Encoding") != "aes128gcm" || !strings.HasPrefix(r.Header.Get("Authorization"), "vapid t=") {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		plain := decryptWebPushTest(t, uaPriv, auth, raw)
		var p pushPayload
		if json.Unmarshal(plain, &p) != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		received <- p
		w.WriteHeader(int(statusCode.Load()))
	}))
	defer pushSrv.Close()

	pusher := newPushSender(origin)
	pusher.allowLocal = true
	h := &hub{
		origin: origin,
		rooms:  make(map[string]map[string]*client),
		lines:  directory{pusher: pusher},
	}
	sigSrv := httptest.NewServer(routesWithHub("", origin, h))
	defer sigSrv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	wsURL := "ws" + strings.TrimPrefix(sigSrv.URL, "http") + "/signal"
	dialWS := func() *websocket.Conn {
		t.Helper()
		c, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
			HTTPHeader: http.Header{"Origin": {origin}},
		})
		if err != nil {
			t.Fatal(err)
		}
		return c
	}

	// 1. Callee connects, registers Web Push subscription, then closes the app.
	calleeKey := randomID()
	calleeWS := dialWS()
	if err := wsjson.Write(ctx, calleeWS, map[string]string{"type": "listen", "id": calleeKey}); err != nil {
		t.Fatal(err)
	}
	var ready event
	if err := wsjson.Read(ctx, calleeWS, &ready); err != nil || ready.Type != "ready" || ready.Vapid != pusher.pubB64 {
		t.Fatalf("unexpected ready: %+v %v", ready, err)
	}
	calleeCode := ready.Number
	sub := &pushSub{
		Endpoint:   pushSrv.URL + "/push/callee",
		Keys:       keys,
		DeclineURL: sigSrv.URL + "/push/decline",
	}
	if err := wsjson.Write(ctx, calleeWS, event{Type: "push", ID: randomID(), Push: sub}); err != nil {
		t.Fatal(err)
	}
	// Close callee socket cleanly and wait briefly for server unregister -> park.
	calleeWS.Close(websocket.StatusNormalClosure, "app closed")
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.lines.Lock()
		parked := h.lines.parked[calleeCode] != nil
		h.lines.Unlock()
		if parked {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}

	// 2. Caller dials parked callee -> receives ringing, push server gets encrypted incoming push.
	callerWS := dialWS()
	defer callerWS.CloseNow()
	if err := wsjson.Write(ctx, callerWS, map[string]string{"type": "listen", "id": randomID()}); err != nil {
		t.Fatal(err)
	}
	var callerReady event
	if err := wsjson.Read(ctx, callerWS, &callerReady); err != nil {
		t.Fatal(err)
	}
	dialID := randomID()
	if err := wsjson.Write(ctx, callerWS, event{Type: "dial", ID: dialID, Number: calleeCode, Name: "River"}); err != nil {
		t.Fatal(err)
	}
	var ringing event
	if err := wsjson.Read(ctx, callerWS, &ringing); err != nil || ringing.Type != "ringing" {
		t.Fatalf("expected ringing, got %+v %v", ringing, err)
	}
	var pushed pushPayload
	select {
	case pushed = <-received:
	case <-ctx.Done():
		t.Fatal("timed out waiting for incoming Web Push")
	}
	if pushed.Type != "incoming" || pushed.Number != callerReady.Number || pushed.Callee != calleeCode || pushed.Name != "River" || !valid.MatchString(pushed.Decline) {
		t.Fatalf("unexpected incoming push payload: %+v", pushed)
	}

	// 3. Callee wakes up from push notification, reconnects with private key, receives pending ring, and answers!
	wokenWS := dialWS()
	if err := wsjson.Write(ctx, wokenWS, map[string]string{"type": "listen", "id": calleeKey, "number": calleeCode}); err != nil {
		t.Fatal(err)
	}
	var wokenReady, wokenIncoming event
	if err := wsjson.Read(ctx, wokenWS, &wokenReady); err != nil || wokenReady.Type != "ready" || wokenReady.Number != calleeCode {
		t.Fatalf("expected parked code recovery, got %+v %v", wokenReady, err)
	}
	if err := wsjson.Read(ctx, wokenWS, &wokenIncoming); err != nil || wokenIncoming.Type != "incoming" || wokenIncoming.ID != pushed.ID {
		t.Fatalf("expected immediate incoming ring on wakeup, got %+v %v", wokenIncoming, err)
	}
	_ = wsjson.Write(ctx, wokenWS, event{Type: "ring-ack", ID: wokenIncoming.ID})
	if err := wsjson.Write(ctx, wokenWS, event{Type: "accept", ID: wokenIncoming.ID}); err != nil {
		t.Fatal(err)
	}
	var callerAns, calleeAns event
	if err := wsjson.Read(ctx, callerWS, &callerAns); err != nil || callerAns.Type != "answered" || !valid.MatchString(callerAns.Room) {
		t.Fatalf("caller answer failed: %+v %v", callerAns, err)
	}
	if err := wsjson.Read(ctx, wokenWS, &calleeAns); err != nil || calleeAns.Type != "answered" || calleeAns.Room != callerAns.Room {
		t.Fatalf("callee answer failed: %+v %v", calleeAns, err)
	}

	// 4. Hang up & close callee again, then test lock-screen Decline via POST /push/decline.
	_ = wsjson.Write(ctx, callerWS, event{Type: "available", ID: dialID})
	_ = wsjson.Write(ctx, wokenWS, event{Type: "available", ID: wokenIncoming.ID})
	wokenWS.Close(websocket.StatusNormalClosure, "app closed again")
	for time.Now().Before(time.Now().Add(2 * time.Second)) {
		h.lines.Lock()
		parked := h.lines.parked[calleeCode] != nil
		if parked {
			// Clear incoming flood window for rapid unit test re-dial.
			h.lines.parked[calleeCode].incoming = [4]time.Time{}
		}
		h.lines.Unlock()
		if parked {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}

	dialID2 := randomID()
	if err := wsjson.Write(ctx, callerWS, event{Type: "dial", ID: dialID2, Number: calleeCode, Name: "River"}); err != nil {
		t.Fatal(err)
	}
	if err := wsjson.Read(ctx, callerWS, &ringing); err != nil || ringing.Type != "ringing" {
		t.Fatalf("expected second ringing, got %+v %v", ringing, err)
	}
	pushed2 := <-received
	declineBody, _ := json.Marshal(map[string]string{"number": calleeCode, "token": pushed2.Decline})
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, sigSrv.URL+"/push/decline", bytes.NewReader(declineBody))
	req.Header.Set("Origin", origin)
	req.Header.Set("Content-Type", "text/plain")
	res, err := sigSrv.Client().Do(req)
	if err != nil || res.StatusCode != http.StatusNoContent {
		t.Fatalf("POST /push/decline failed: %v %v", res, err)
	}
	res.Body.Close()
	var declined event
	if err := wsjson.Read(ctx, callerWS, &declined); err != nil || declined.Type != "declined" {
		t.Fatalf("expected caller to receive declined, got %+v %v", declined, err)
	}

	// 5. Caller cancel while parked sends an "ended" Web Push to dismiss the ring notification.
	h.lines.Lock()
	h.lines.parked[calleeCode].incoming = [4]time.Time{}
	h.lines.Unlock()
	dialID3 := randomID()
	if err := wsjson.Write(ctx, callerWS, event{Type: "dial", ID: dialID3, Number: calleeCode, Name: "River"}); err != nil {
		t.Fatal(err)
	}
	if err := wsjson.Read(ctx, callerWS, &ringing); err != nil || ringing.Type != "ringing" {
		t.Fatal("third ring failed")
	}
	_ = <-received
	if err := wsjson.Write(ctx, callerWS, event{Type: "cancel", ID: dialID3}); err != nil {
		t.Fatal(err)
	}
	var cancelled event
	if err := wsjson.Read(ctx, callerWS, &cancelled); err != nil || cancelled.Type != "cancelled" {
		t.Fatalf("expected cancelled, got %+v %v", cancelled, err)
	}
	endedPush := <-received
	if endedPush.Type != "ended" || endedPush.Reason != "cancelled" {
		t.Fatalf("expected ended push on cancel, got %+v", endedPush)
	}

	// 6. Expired subscription (410 Gone) evicts parked line and notifies caller unavailable.
	statusCode.Store(http.StatusGone)
	h.lines.Lock()
	h.lines.parked[calleeCode].incoming = [4]time.Time{}
	h.lines.Unlock()
	dialID4 := randomID()
	if err := wsjson.Write(ctx, callerWS, event{Type: "dial", ID: dialID4, Number: calleeCode, Name: "River"}); err != nil {
		t.Fatal(err)
	}
	if err := wsjson.Read(ctx, callerWS, &ringing); err != nil || ringing.Type != "ringing" {
		t.Fatal("fourth ring failed")
	}
	_ = <-received
	var unavail event
	if err := wsjson.Read(ctx, callerWS, &unavail); err != nil || unavail.Type != "unavailable" {
		t.Fatalf("expected unavailable after 410 Gone, got %+v %v", unavail, err)
	}
}
