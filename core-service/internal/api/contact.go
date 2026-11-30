package api

import (
	"net/http"
	"time"

	"timetracker/internal/httpx"
)

var contactTopics = map[string]bool{"general": true, "sales": true, "support": true, "partnership": true, "press": true}

// contact stores a message from the public contact form. It is rate-limited per IP
// (via the auth limiter group) and every field is length-checked.
func (s *Server) contact(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Company  string `json:"company"`
		Topic    string `json:"topic"`
		TeamSize string `json:"teamSize"`
		Message  string `json:"message"`
		Website  string `json:"website"` // honeypot: real people leave it empty
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if in.Website != "" {
		httpx.OK(w, map[string]bool{"ok": true}) // silently drop bots
		return nil
	}
	in.Name, in.Company, in.Message = httpx.Trim(in.Name), httpx.Trim(in.Company), httpx.Trim(in.Message)
	if in.Name == "" || len(in.Name) > 120 {
		return httpx.BadRequest("Please tell us your name")
	}
	email, err := normalizeEmail(in.Email)
	if err != nil {
		return err
	}
	if len(in.Company) > 120 || len(in.TeamSize) > 20 {
		return httpx.BadRequest("Company or team size is too long")
	}
	if !contactTopics[in.Topic] {
		in.Topic = "general"
	}
	if len(in.Message) < 10 || len(in.Message) > 5000 {
		return httpx.BadRequest("Your message should be 10-5000 characters")
	}
	if _, err := s.DB.ExecContext(r.Context(), `INSERT INTO contact_messages (name, email, company, topic, team_size, message, ip) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		in.Name, email, in.Company, in.Topic, in.TeamSize, in.Message, httpx.ClientIP(r)); err != nil {
		return err
	}
	httpx.JSON(w, http.StatusCreated, map[string]bool{"ok": true})
	return nil
}

func (s *Server) adminMessages(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.DB.QueryContext(r.Context(), `SELECT id, name, email, company, topic, team_size, message, handled, created_at
		FROM contact_messages ORDER BY handled, created_at DESC LIMIT 200`)
	if err != nil {
		return err
	}
	defer rows.Close()
	type msg struct {
		ID        int64     `json:"id"`
		Name      string    `json:"name"`
		Email     string    `json:"email"`
		Company   string    `json:"company"`
		Topic     string    `json:"topic"`
		TeamSize  string    `json:"teamSize"`
		Message   string    `json:"message"`
		Handled   bool      `json:"handled"`
		CreatedAt time.Time `json:"createdAt"`
	}
	out := []msg{}
	for rows.Next() {
		var m msg
		if err := rows.Scan(&m.ID, &m.Name, &m.Email, &m.Company, &m.Topic, &m.TeamSize, &m.Message, &m.Handled, &m.CreatedAt); err != nil {
			return err
		}
		out = append(out, m)
	}
	httpx.OK(w, map[string]any{"messages": out})
	return rows.Err()
}

func (s *Server) adminMarkMessage(w http.ResponseWriter, r *http.Request) error {
	id, err := idParam(r, "messageID")
	if err != nil {
		return err
	}
	var in struct {
		Handled bool `json:"handled"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE contact_messages SET handled = ? WHERE id = ?`, in.Handled, id); err != nil {
		return err
	}
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}
