FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -o /out/time-service ./cmd/server
FROM alpine:3.20
RUN adduser -D -H app
WORKDIR /app
COPY --from=build /out/time-service /app/time-service
COPY migrations /app/migrations
USER app
EXPOSE 8081
ENTRYPOINT ["/app/time-service"]
