package main

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

// pushSub holds a browser PushSubscription (RFC 8030 / RFC 8291).
type pushSub struct {
	Endpoint   string   `json:"endpoint"`
	Keys       pushKeys `json:"keys"`
	DeclineURL string   `json:"declineUrl,omitempty"`
}

type pushKeys struct {
	P256dh string `json:"p256dh"`
	Auth   string `json:"auth"`
}

type pushPayload struct {
	Type       string `json:"type"`
	ID         string `json:"id"`
	Number     string `json:"number,omitempty"`
	Callee     string `json:"callee,omitempty"`
	Name       string `json:"name,omitempty"`
	Reason     string `json:"reason,omitempty"`
	Decline    string `json:"decline,omitempty"`
	DeclineURL string `json:"declineUrl,omitempty"`
}

type pushSender struct {
	priv       *ecdsa.PrivateKey
	pubUncomp  []byte
	pubB64     string
	subject    string
	client     *http.Client
	allowLocal bool
}

var b64url = base64.RawURLEncoding

func newPushSender(subject string) *pushSender {
	var priv *ecdsa.PrivateKey
	if raw := strings.TrimSpace(os.Getenv("RIPPLE_VAPID_KEY")); raw != "" {
		if d, err := b64url.DecodeString(raw); err == nil && len(d) == 32 {
			priv, _ = ecdsaFromD(d)
		}
	}
	if priv == nil {
		var err error
		priv, err = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			return nil
		}
	}
	ecdhKey, err := priv.ECDH()
	if err != nil {
		return nil
	}
	pub := ecdhKey.PublicKey().Bytes()
	if !validOrigin(subject) {
		subject = "https://ripple.local"
	}
	return &pushSender{
		priv:      priv,
		pubUncomp: pub,
		pubB64:    b64url.EncodeToString(pub),
		subject:   subject,
		client:    &http.Client{Timeout: 8 * time.Second},
	}
}

func ecdsaFromD(d []byte) (*ecdsa.PrivateKey, error) {
	ecdhPriv, err := ecdh.P256().NewPrivateKey(d)
	if err != nil {
		return nil, err
	}
	uncomp := ecdhPriv.PublicKey().Bytes()
	if len(uncomp) != 65 || uncomp[0] != 4 {
		return nil, errors.New("invalid public key")
	}
	curve := elliptic.P256()
	x := new(big.Int).SetBytes(uncomp[1:33])
	y := new(big.Int).SetBytes(uncomp[33:65])
	return &ecdsa.PrivateKey{
		PublicKey: ecdsa.PublicKey{Curve: curve, X: x, Y: y},
		D:         new(big.Int).SetBytes(d),
	}, nil
}

var trustedPushSuffixes = []string{
	".push.apple.com",
	"fcm.googleapis.com",
	".google.com",
	".push.services.mozilla.com",
	".mozaws.net",
	".notify.windows.com",
	".push.samsungosp.com",
}

func validPushSub(sub *pushSub, allowLocal bool) bool {
	if sub == nil || len(sub.Endpoint) > 2048 || len(sub.DeclineURL) > 512 {
		return false
	}
	if sub.DeclineURL != "" {
		du, err := url.Parse(sub.DeclineURL)
		if err != nil || du.User != nil || !strings.HasSuffix(du.Path, "/push/decline") {
			return false
		}
		dhost := strings.ToLower(du.Hostname())
		localDecline := (dhost == "127.0.0.1" || dhost == "localhost") && (du.Scheme == "http" || du.Scheme == "https")
		if !localDecline && du.Scheme != "https" {
			return false
		}
	}
	u, err := url.Parse(sub.Endpoint)
	if err != nil || u.User != nil || u.Path == "" || u.Path == "/" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if allowLocal && (host == "127.0.0.1" || host == "localhost") && (u.Scheme == "http" || u.Scheme == "https") {
		// Allowed in isolated unit tests only.
	} else {
		if u.Scheme != "https" || (u.Port() != "" && u.Port() != "443") || net.ParseIP(host) != nil {
			return false
		}
		trusted := false
		for _, suffix := range trustedPushSuffixes {
			if strings.HasPrefix(suffix, ".") {
				if strings.HasSuffix(host, suffix) {
					trusted = true
					break
				}
			} else if host == suffix || strings.HasSuffix(host, "."+suffix) {
				trusted = true
				break
			}
		}
		if !trusted {
			return false
		}
	}
	pub, err1 := b64url.DecodeString(sub.Keys.P256dh)
	auth, err2 := b64url.DecodeString(sub.Keys.Auth)
	if err1 != nil || err2 != nil || len(pub) != 65 || pub[0] != 4 || len(auth) < 16 || len(auth) > 32 {
		return false
	}
	_, err = ecdh.P256().NewPublicKey(pub)
	return err == nil
}

// vapidAuth builds an RFC 8292 ES256 Authorization header value.
func (p *pushSender) vapidAuth(endpoint string, now time.Time) (string, error) {
	u, err := url.Parse(endpoint)
	if err != nil {
		return "", err
	}
	aud := u.Scheme + "://" + u.Host
	header := b64url.EncodeToString([]byte(`{"typ":"JWT","alg":"ES256"}`))
	claimsJSON, err := json.Marshal(struct {
		Aud string `json:"aud"`
		Exp int64  `json:"exp"`
		Sub string `json:"sub"`
	}{
		Aud: aud,
		Exp: now.Add(12 * time.Hour).Unix(),
		Sub: p.subject,
	})
	if err != nil {
		return "", err
	}
	signingInput := header + "." + b64url.EncodeToString(claimsJSON)
	digest := sha256.Sum256([]byte(signingInput))
	r, s, err := ecdsa.Sign(rand.Reader, p.priv, digest[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	rBytes, sBytes := r.Bytes(), s.Bytes()
	copy(sig[32-len(rBytes):32], rBytes)
	copy(sig[64-len(sBytes):64], sBytes)
	token := signingInput + "." + b64url.EncodeToString(sig)
	return "vapid t=" + token + ", k=" + p.pubB64, nil
}

func hkdfExtractExpand(salt, ikm, info []byte, length int) []byte {
	extractor := hmac.New(sha256.New, salt)
	extractor.Write(ikm)
	prk := extractor.Sum(nil)

	expander := hmac.New(sha256.New, prk)
	expander.Write(info)
	expander.Write([]byte{1})
	okm := expander.Sum(nil)
	return okm[:length]
}

// encryptWebPush encrypts plaintext according to RFC 8291 + RFC 8188 (aes128gcm).
func encryptWebPush(sub *pushSub, plaintext []byte) ([]byte, error) {
	uaPubBytes, err := b64url.DecodeString(sub.Keys.P256dh)
	if err != nil {
		return nil, err
	}
	authSecret, err := b64url.DecodeString(sub.Keys.Auth)
	if err != nil {
		return nil, err
	}
	uaPub, err := ecdh.P256().NewPublicKey(uaPubBytes)
	if err != nil {
		return nil, err
	}
	asPriv, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	shared, err := asPriv.ECDH(uaPub)
	if err != nil {
		return nil, err
	}
	asPubBytes := asPriv.PublicKey().Bytes()

	var salt [16]byte
	if _, err := rand.Read(salt[:]); err != nil {
		return nil, err
	}

	// RFC 8291 Section 3.3: key_info = "WebPush: info" || 0x00 || ua_public || as_public
	keyInfo := make([]byte, 0, 14+len(uaPubBytes)+len(asPubBytes))
	keyInfo = append(keyInfo, "WebPush: info\x00"...)
	keyInfo = append(keyInfo, uaPubBytes...)
	keyInfo = append(keyInfo, asPubBytes...)
	ikm := hkdfExtractExpand(authSecret, shared, keyInfo, 32)

	cek := hkdfExtractExpand(salt[:], ikm, []byte("Content-Encoding: aes128gcm\x00"), 16)
	nonce := hkdfExtractExpand(salt[:], ikm, []byte("Content-Encoding: nonce\x00"), 12)

	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}

	// Single final record (delimiter 0x02).
	padded := make([]byte, len(plaintext)+1)
	copy(padded, plaintext)
	padded[len(plaintext)] = 2
	ciphertext := gcm.Seal(nil, nonce, padded, nil)

	// RFC 8188 header: salt (16) || rs (4, uint32 BE) || idlen (1) || keyid (65)
	out := make([]byte, 0, 16+4+1+len(asPubBytes)+len(ciphertext))
	out = append(out, salt[:]...)
	var rs [4]byte
	binary.BigEndian.PutUint32(rs[:], 4096)
	out = append(out, rs[:]...)
	out = append(out, byte(len(asPubBytes)))
	out = append(out, asPubBytes...)
	out = append(out, ciphertext...)
	return out, nil
}

// send delivers an encrypted Web Push notification. It returns gone=true when
// the push service reports that the subscription is permanently invalid (404/410).
func (p *pushSender) send(ctx context.Context, sub *pushSub, payload pushPayload, ttl string) (gone bool, err error) {
	if p == nil || !validPushSub(sub, p.allowLocal) {
		return false, errors.New("invalid subscription")
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return false, err
	}
	body, err := encryptWebPush(sub, raw)
	if err != nil {
		return false, err
	}
	auth, err := p.vapidAuth(sub.Endpoint, time.Now())
	if err != nil {
		return false, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sub.Endpoint, bytes.NewReader(body))
	if err != nil {
		return false, err
	}
	req.Header.Set("Authorization", auth)
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("TTL", ttl)
	req.Header.Set("Urgency", "high")
	req.Header.Set("Topic", "ripple-call")

	res, err := p.client.Do(req)
	if err != nil {
		return false, err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1024))
	if res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusGone {
		return true, errors.New("subscription expired")
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return false, errors.New("push rejected")
	}
	return false, nil
}
