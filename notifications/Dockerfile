FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/notifications .

FROM alpine:3.20
RUN adduser -D -H app && mkdir /data && chown app /data
COPY --from=build /out/notifications /app/notifications
USER app
EXPOSE 9100
ENTRYPOINT ["/app/notifications"]
