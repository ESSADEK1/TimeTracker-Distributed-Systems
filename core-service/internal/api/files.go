package api

import (
	"bytes"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"

	"timetracker/internal/httpx"
	"timetracker/internal/plans"
)

// Only these raster types are ever served inline. Everything else (including SVG,
// HTML and PDF) is served as a download so uploaded files can't run script.
var inlineImageTypes = map[string]bool{"image/png": true, "image/jpeg": true, "image/gif": true, "image/webp": true}

func avatarURL(userID int64, file sql.NullString, version int) *string {
	if !file.Valid || file.String == "" {
		return nil
	}
	u := fmt.Sprintf("/api/users/%d/avatar?v=%d", userID, version)
	return &u
}

func randomName() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func (s *Server) uploadPath(kind, name string) string {
	return filepath.Join(s.Cfg.UploadDir, kind, filepath.Base(name))
}

func cleanFilename(name string) string {
	name = filepath.Base(strings.ReplaceAll(name, "\\", "/"))
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, name)
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == ".." {
		name = "file"
	}
	if len(name) > 200 {
		ext := filepath.Ext(name)
		if len(ext) > 20 {
			ext = ""
		}
		name = name[:200-len(ext)] + ext
	}
	return name
}

// saveUpload streams the multipart "file" field to disk under kind/, enforcing maxBytes.
// It returns the original name, stored name, sniffed MIME type and size.
func (s *Server) saveUpload(w http.ResponseWriter, r *http.Request, kind string, maxBytes int64, tooBig func() error) (orig, stored, mime string, size int64, err error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes+(1<<20))
	mr, err := r.MultipartReader()
	if err != nil {
		return "", "", "", 0, httpx.BadRequest("Expected a multipart file upload")
	}
	for {
		part, perr := mr.NextPart()
		if perr == io.EOF {
			return "", "", "", 0, httpx.BadRequest("No file was uploaded")
		}
		if perr != nil {
			var mbe *http.MaxBytesError
			if errors.As(perr, &mbe) {
				return "", "", "", 0, tooBig()
			}
			return "", "", "", 0, httpx.BadRequest("Upload failed")
		}
		if part.FormName() != "file" || part.FileName() == "" {
			part.Close()
			continue
		}
		head := make([]byte, 512)
		n, _ := io.ReadFull(part, head)
		head = head[:n]
		mime = http.DetectContentType(head)
		if err := os.MkdirAll(filepath.Join(s.Cfg.UploadDir, kind), 0o750); err != nil {
			return "", "", "", 0, err
		}
		stored = randomName()
		dst := s.uploadPath(kind, stored)
		f, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o640)
		if err != nil {
			return "", "", "", 0, err
		}
		size, err = io.Copy(f, io.LimitReader(io.MultiReader(bytes.NewReader(head), part), maxBytes+1))
		f.Close()
		if err == nil && size > maxBytes {
			err = tooBig()
		}
		if err != nil {
			os.Remove(dst)
			var mbe *http.MaxBytesError
			if errors.As(err, &mbe) {
				err = tooBig()
			}
			return "", "", "", 0, err
		}
		if size == 0 {
			os.Remove(dst)
			return "", "", "", 0, httpx.BadRequest("The file is empty")
		}
		return cleanFilename(part.FileName()), stored, mime, size, nil
	}
}

type attachment struct {
	ID        int64     `json:"id"`
	Filename  string    `json:"filename"`
	Mime      string    `json:"mime"`
	Size      int64     `json:"size"`
	IsImage   bool      `json:"isImage"`
	URL       string    `json:"url"`
	UserID    int64     `json:"userId"`
	UserName  string    `json:"userName"`
	CreatedAt time.Time `json:"createdAt"`
}

func attachmentURL(wsID, id int64) string { return fmt.Sprintf("/api/w/%d/attachments/%d", wsID, id) }

func (s *Server) listAttachments(r *http.Request, taskID int64) ([]attachment, error) {
	wsID := wsFrom(r).ID
	rows, err := s.DB.QueryContext(r.Context(), `SELECT a.id, a.filename, a.mime, a.size_bytes, a.is_image, a.user_id, u.name, a.created_at
		FROM task_attachments a JOIN users u ON u.id = a.user_id WHERE a.task_id = ? AND a.workspace_id = ? ORDER BY a.created_at DESC`, taskID, wsID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []attachment{}
	for rows.Next() {
		var a attachment
		if err := rows.Scan(&a.ID, &a.Filename, &a.Mime, &a.Size, &a.IsImage, &a.UserID, &a.UserName, &a.CreatedAt); err != nil {
			return nil, err
		}
		a.URL = attachmentURL(wsID, a.ID)
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Server) uploadAttachment(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	taskID, err := idParam(r, "taskID")
	if err != nil {
		return err
	}
	t, err := s.loadTask(r, taskID)
	if err != nil {
		return err
	}
	ws := wsFrom(r)
	limit := int64(ws.Plan.MaxUploadMB) << 20
	tooBig := func() error {
		if ws.Plan.ID == plans.Enterprise {
			return httpx.E(http.StatusRequestEntityTooLarge, "too_large", fmt.Sprintf("Files can be at most %d MB", ws.Plan.MaxUploadMB))
		}
		return httpx.UpgradeRequired(fmt.Sprintf("Files on the %s plan can be up to %d MB. Upgrade for bigger attachments.", ws.Plan.Name, ws.Plan.MaxUploadMB), "upload_size")
	}
	name, stored, mime, size, err := s.saveUpload(w, r, "attachments", limit, tooBig)
	if err != nil {
		return err
	}
	isImage := inlineImageTypes[mime]
	u := userFrom(r)
	res, err := s.DB.ExecContext(r.Context(), `INSERT INTO task_attachments (workspace_id, task_id, user_id, filename, stored_name, mime, size_bytes, is_image)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, ws.ID, taskID, u.ID, name, stored, mime, size, isImage)
	if err != nil {
		os.Remove(s.uploadPath("attachments", stored))
		return err
	}
	id, _ := res.LastInsertId()
	// The first image becomes the card cover automatically.
	if isImage {
		_, _ = s.DB.ExecContext(r.Context(), `UPDATE tasks SET cover_attachment_id = ? WHERE id = ? AND cover_attachment_id IS NULL AND cover_color IS NULL`, id, t.ID)
	}
	s.taskActivity(r, taskID, "attached", name)
	httpx.JSON(w, http.StatusCreated, attachment{ID: id, Filename: name, Mime: mime, Size: size, IsImage: isImage, URL: attachmentURL(ws.ID, id), UserID: u.ID, UserName: u.Name, CreatedAt: s.Now()})
	return nil
}

func (s *Server) serveFile(w http.ResponseWriter, r *http.Request, path, filename, mime string, inline bool) error {
	f, err := os.Open(path)
	if err != nil {
		return httpx.ErrNotFound
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return err
	}
	h := w.Header()
	disp := "attachment"
	if inline && inlineImageTypes[mime] {
		disp = "inline"
		h.Set("Content-Type", mime)
	} else {
		h.Set("Content-Type", "application/octet-stream")
	}
	h.Set("Content-Disposition", fmt.Sprintf(`%s; filename="%s"; filename*=UTF-8''%s`, disp, asciiName(filename), url.PathEscape(filename)))
	h.Set("Content-Security-Policy", "default-src 'none'; img-src 'self'; sandbox")
	h.Set("Cache-Control", "private, max-age=86400")
	http.ServeContent(w, r, "", info.ModTime(), f)
	return nil
}

func asciiName(s string) string {
	return strings.Map(func(r rune) rune {
		if r < 32 || r > 126 || r == '"' || r == '\\' {
			return '_'
		}
		return r
	}, s)
}

func (s *Server) downloadAttachment(w http.ResponseWriter, r *http.Request) error {
	id, err := idParam(r, "attachmentID")
	if err != nil {
		return err
	}
	var filename, stored, mime string
	err = s.DB.QueryRowContext(r.Context(), `SELECT filename, stored_name, mime FROM task_attachments WHERE id = ? AND workspace_id = ?`, id, wsFrom(r).ID).
		Scan(&filename, &stored, &mime)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.ErrNotFound
	} else if err != nil {
		return err
	}
	return s.serveFile(w, r, s.uploadPath("attachments", stored), filename, mime, r.URL.Query().Get("download") != "1")
}

func (s *Server) deleteAttachment(w http.ResponseWriter, r *http.Request) error {
	if err := requireRole(r, "member"); err != nil {
		return err
	}
	id, err := idParam(r, "attachmentID")
	if err != nil {
		return err
	}
	var taskID, ownerID int64
	var stored, filename string
	err = s.DB.QueryRowContext(r.Context(), `SELECT task_id, user_id, stored_name, filename FROM task_attachments WHERE id = ? AND workspace_id = ?`, id, wsFrom(r).ID).
		Scan(&taskID, &ownerID, &stored, &filename)
	if errors.Is(err, sql.ErrNoRows) {
		return httpx.ErrNotFound
	} else if err != nil {
		return err
	}
	if ownerID != userFrom(r).ID {
		if err := requireRole(r, "admin"); err != nil {
			return httpx.E(http.StatusForbidden, "forbidden", "Only the uploader or a workspace admin can delete this file")
		}
	}
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE tasks SET cover_attachment_id = NULL WHERE cover_attachment_id = ?`, id); err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(r.Context(), `DELETE FROM task_attachments WHERE id = ?`, id); err != nil {
		return err
	}
	os.Remove(s.uploadPath("attachments", stored))
	s.taskActivity(r, taskID, "detached", filename)
	httpx.OK(w, map[string]bool{"ok": true})
	return nil
}

// ---- Avatars ----

func (s *Server) uploadAvatar(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	_, stored, mime, _, err := s.saveUpload(w, r, "avatars", 2<<20, func() error {
		return httpx.E(http.StatusRequestEntityTooLarge, "too_large", "Avatars can be at most 2 MB")
	})
	if err != nil {
		return err
	}
	if !inlineImageTypes[mime] {
		os.Remove(s.uploadPath("avatars", stored))
		return httpx.BadRequest("Please upload a PNG, JPEG, GIF or WebP image")
	}
	var old sql.NullString
	_ = s.DB.QueryRowContext(r.Context(), `SELECT avatar_file FROM users WHERE id = ?`, u.ID).Scan(&old)
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE users SET avatar_file = ?, avatar_version = avatar_version + 1 WHERE id = ?`, stored+"|"+mime, u.ID); err != nil {
		return err
	}
	if old.Valid && old.String != "" {
		os.Remove(s.uploadPath("avatars", strings.SplitN(old.String, "|", 2)[0]))
	}
	return s.me(w, r)
}

func (s *Server) deleteAvatar(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	var old sql.NullString
	_ = s.DB.QueryRowContext(r.Context(), `SELECT avatar_file FROM users WHERE id = ?`, u.ID).Scan(&old)
	if _, err := s.DB.ExecContext(r.Context(), `UPDATE users SET avatar_file = NULL, avatar_version = avatar_version + 1 WHERE id = ?`, u.ID); err != nil {
		return err
	}
	if old.Valid && old.String != "" {
		os.Remove(s.uploadPath("avatars", strings.SplitN(old.String, "|", 2)[0]))
	}
	return s.me(w, r)
}

// getAvatar serves a user's avatar to themselves or to anyone sharing a workspace with them.
func (s *Server) getAvatar(w http.ResponseWriter, r *http.Request) error {
	id, err := idParam(r, "userID")
	if err != nil {
		return err
	}
	me := userFrom(r)
	if id != me.ID {
		var n int
		if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM workspace_members a JOIN workspace_members b ON a.workspace_id = b.workspace_id
			WHERE a.user_id = ? AND b.user_id = ?`, me.ID, id).Scan(&n); err != nil {
			return err
		}
		if n == 0 && !me.IsPlatformAdmin {
			return httpx.ErrNotFound
		}
	}
	var file sql.NullString
	if err := s.DB.QueryRowContext(r.Context(), `SELECT avatar_file FROM users WHERE id = ?`, id).Scan(&file); err != nil || !file.Valid {
		return httpx.ErrNotFound
	}
	parts := strings.SplitN(file.String, "|", 2)
	mime := "image/png"
	if len(parts) == 2 {
		mime = parts[1]
	}
	return s.serveFile(w, r, s.uploadPath("avatars", parts[0]), "avatar", mime, true)
}
