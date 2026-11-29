FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/reporting .

FROM alpine:3.20
RUN adduser -D -H app
COPY --from=build /out/reporting /app/reporting
COPY migrations /app/migrations
USER app
EXPOSE 9200
ENTRYPOINT ["/app/reporting"]
