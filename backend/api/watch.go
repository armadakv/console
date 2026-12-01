package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/armadakv/console/backend/armada"
	"github.com/go-chi/chi/v5"
	"go.uber.org/zap"
)

const (
	sseRetry          = 3 * time.Second
	sseHeartbeatEvery = 15 * time.Second
)

type watchEventsPayload struct {
	Revision int64               `json:"revision"`
	Events   []armada.WatchEvent `json:"events"`
}

type watchRevisionPayload struct {
	Revision int64 `json:"revision"`
}

type watchCanceledPayload struct {
	CompactRevision int64  `json:"compactRevision,omitempty"`
	Reason          string `json:"reason,omitempty"`
}

type watchErrorPayload struct {
	Message string `json:"message"`
}

// sseWriter serializes writes from the watch callback and the heartbeat.
type sseWriter struct {
	mu sync.Mutex
	w  http.ResponseWriter
	rc *http.ResponseController
}

func (s *sseWriter) write(chunk string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := fmt.Fprint(s.w, chunk); err != nil {
		return err
	}
	return s.rc.Flush()
}

func (s *sseWriter) event(name string, id int64, data any) error {
	b, err := json.Marshal(data)
	if err != nil {
		return err
	}
	var sb strings.Builder
	if id > 0 {
		fmt.Fprintf(&sb, "id: %d\n", id)
	}
	fmt.Fprintf(&sb, "event: %s\ndata: %s\n\n", name, b)
	return s.write(sb.String())
}

func parseWatchOptions(r *http.Request) (armada.WatchOptions, error) {
	q := r.URL.Query()
	opts := armada.WatchOptions{
		Table:  chi.URLParam(r, "table"),
		Key:    q.Get("key"),
		Prefix: q.Get("prefix"),
		Start:  q.Get("start"),
		End:    q.Get("end"),
	}
	if opts.Table == "" {
		return opts, fmt.Errorf("table is required")
	}
	modes := 0
	for _, set := range []bool{opts.Key != "", opts.Prefix != "", opts.Start != "" || opts.End != ""} {
		if set {
			modes++
		}
	}
	if modes > 1 {
		return opts, fmt.Errorf("only one of key, prefix, or start/end range may be specified")
	}
	if (opts.Start == "") != (opts.End == "") {
		return opts, fmt.Errorf("must provide both start and end for range filtering")
	}
	if v := q.Get("rev"); v != "" {
		rev, err := strconv.ParseInt(v, 10, 64)
		if err != nil || rev < 0 {
			return opts, fmt.Errorf("rev must be a non-negative integer")
		}
		opts.StartRevision = rev
	}
	if v := r.Header.Get("Last-Event-ID"); v != "" {
		if last, err := strconv.ParseInt(v, 10, 64); err == nil && last > 0 {
			opts.StartRevision = last + 1
		}
	}
	if v := q.Get("prevKv"); v != "" {
		prev, err := strconv.ParseBool(v)
		if err != nil {
			return opts, fmt.Errorf("prevKv must be a boolean")
		}
		opts.PrevKV = prev
	}
	for _, f := range q["filter"] {
		for _, name := range strings.Split(f, ",") {
			switch strings.ToLower(strings.TrimSpace(name)) {
			case "":
			case "noput":
				opts.NoPut = true
			case "nodelete":
				opts.NoDelete = true
			default:
				return opts, fmt.Errorf("unknown filter %q", name)
			}
		}
	}
	if opts.NoPut && opts.NoDelete {
		return opts, fmt.Errorf("noput and nodelete together filter out every event")
	}
	return opts, nil
}

// handleWatch streams changes of a table as Server-Sent Events.
func (h *Handler) handleWatch(w http.ResponseWriter, r *http.Request) {
	opts, err := parseWatchOptions(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	sse := &sseWriter{w: w, rc: http.NewResponseController(w)}
	if err := sse.write(fmt.Sprintf("retry: %d\n\n", sseRetry.Milliseconds())); err != nil {
		return
	}

	ctx, cancel := context.WithCancel(r.Context())
	var wg sync.WaitGroup
	defer func() {
		cancel()
		wg.Wait()
	}()
	wg.Go(func() {
		t := time.NewTicker(sseHeartbeatEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if sse.write(": heartbeat\n\n") != nil {
					cancel()
					return
				}
			}
		}
	})

	err = h.client.Watch(ctx, opts, func(u armada.WatchUpdate) error {
		switch u.Kind {
		case armada.WatchCreated:
			return sse.event("created", u.Revision, struct{}{})
		case armada.WatchEvents:
			return sse.event("events", u.Revision, watchEventsPayload{Revision: u.Revision, Events: u.Events})
		case armada.WatchProgress:
			return sse.event("progress", u.Revision, watchRevisionPayload{Revision: u.Revision})
		case armada.WatchCanceled:
			return sse.event("canceled", 0, watchCanceledPayload{CompactRevision: u.CompactRevision, Reason: u.CancelReason})
		}
		return nil
	})
	if err != nil && ctx.Err() == nil {
		h.logger.Error("Watch failed", zap.Error(err), zap.String("table", opts.Table))
		_ = sse.event("failed", 0, watchErrorPayload{Message: err.Error()})
	}
}
