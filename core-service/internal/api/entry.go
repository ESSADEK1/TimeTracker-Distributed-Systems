package api

import (
	"net/http"
	"time"

	"timetracker/internal/httpx"
)

type entry struct {
	ID              int64      `json:"id"`
	WorkspaceID     int64      `json:"workspaceId"`
	UserID          int64      `json:"userId"`
	UserName        string     `json:"userName"`
	UserColor       string     `json:"userColor"`
	ProjectID       *int64     `json:"projectId"`
	ProjectName     *string    `json:"projectName"`
	ProjectColor    *string    `json:"projectColor"`
	ClientName      *string    `json:"clientName"`
	TaskID          *int64     `json:"taskId"`
	TaskTitle       *string    `json:"taskTitle"`
	Description     string     `json:"description"`
	StartAt         time.Time  `json:"startAt"`
	EndAt           *time.Time `json:"endAt"`
	DurationSeconds int64      `json:"durationSeconds"`
	Billable        bool       `json:"billable"`
	Tags            []string   `json:"tags"`
	HourlyRateCents *int       `json:"hourlyRateCents"`
	UserAvatar      *string    `json:"userAvatar"`
}

func parseRange(r *http.Request, defFrom, defTo time.Time) (time.Time, time.Time, error) {
	from, to := defFrom, defTo
	if value := r.URL.Query().Get("from"); value != "" {
		parsed, err := time.Parse(time.RFC3339, value)
		if err != nil {
			return from, to, httpx.BadRequest("from must be an RFC3339 timestamp")
		}
		from = parsed.UTC()
	}
	if value := r.URL.Query().Get("to"); value != "" {
		parsed, err := time.Parse(time.RFC3339, value)
		if err != nil {
			return from, to, httpx.BadRequest("to must be an RFC3339 timestamp")
		}
		to = parsed.UTC()
	}
	if !to.After(from) {
		return from, to, httpx.BadRequest("to must be after from")
	}
	return from, to, nil
}
