FROM --platform=$BUILDPLATFORM golang:1.27-alpine@sha256:5f45016684b61f62471a0fb44e9f5db16a4583df2cd2897c8e601123415c124d AS build
WORKDIR /build
COPY go.mod go.sum ./
RUN go mod download && go mod verify
COPY main.go lines.go nearby.go push.go turn.go moderation.go webhook.go ./
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=linux GOARCH=$TARGETARCH go build -trimpath -buildvcs=false -ldflags="-s -w" -o /ripple .

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /ripple /ripple
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/ripple", "-addr=0.0.0.0:8080", "-dir="]
