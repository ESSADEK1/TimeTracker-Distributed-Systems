# Core service image. Build context is core-service/.
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM alpine:3.20
RUN adduser -D -H app && mkdir -p /app/uploads && chown app /app/uploads
WORKDIR /app
COPY --from=build /out/server /app/server
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
USER app
EXPOSE 8080
ENTRYPOINT ["/bin/sh", "/app/docker-entrypoint.sh"]
