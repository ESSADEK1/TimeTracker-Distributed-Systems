FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/gateway .

FROM alpine:3.20
RUN adduser -D -H app
COPY --from=build /out/gateway /app/gateway
USER app
EXPOSE 9090
ENTRYPOINT ["/app/gateway"]