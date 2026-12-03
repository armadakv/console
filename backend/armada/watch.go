package armada

import (
	"context"
	"errors"
	"fmt"
	"io"
	"time"

	regattapb "github.com/armadakv/console/backend/armada/pb"
	"go.uber.org/zap"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

const (
	watchRetryBaseDelay = 250 * time.Millisecond
	watchRetryMaxDelay  = 5 * time.Second
	watchMaxRetries     = 8
)

// WatchOptions selects the keys and events of a watch. Key, Prefix and Start/End are exclusive; none watches the whole table.
type WatchOptions struct {
	Table         string
	Key           string
	Prefix        string
	Start         string
	End           string
	StartRevision int64
	PrevKV        bool
	NoPut         bool
	NoDelete      bool
}

// WatchUpdateKind is the kind of a WatchUpdate.
type WatchUpdateKind string

const (
	WatchCreated  WatchUpdateKind = "created"
	WatchEvents   WatchUpdateKind = "events"
	WatchProgress WatchUpdateKind = "progress"
	WatchCanceled WatchUpdateKind = "canceled"
)

// WatchUpdate is one complete step of a watch: never part of a revision.
type WatchUpdate struct {
	Kind WatchUpdateKind
	// Revision is the last revision fully delivered so far, zero if unknown.
	Revision        int64
	Events          []WatchEvent
	CompactRevision int64
	CancelReason    string
}

// WatchEvent is a single change of one key.
type WatchEvent struct {
	Type           string        `json:"type"`
	Key            string        `json:"key"`
	Value          string        `json:"value,omitempty"`
	CreateRevision int64         `json:"createRevision"`
	ModRevision    int64         `json:"modRevision"`
	PrevKV         *KeyValuePair `json:"prevKv,omitempty"`
}

// Watch streams changes to fn until ctx is done, the watch is canceled, or fn or the stream fails.
// The stream is reopened on Unavailable from the revision after the last complete one.
func (c *Client) Watch(ctx context.Context, opts WatchOptions, fn func(WatchUpdate) error) error {
	next := opts.StartRevision
	created := false
	failures := 0
	for {
		progressed, err := c.watchOnce(ctx, opts, next, &created, func(u WatchUpdate) error {
			if u.Revision > 0 {
				next = max(next, u.Revision+1)
			}
			return fn(u)
		})
		if ctx.Err() != nil {
			return nil
		}
		if err == nil || !isWatchRetryable(err) {
			return err
		}
		if progressed {
			failures = 0
		}
		failures++
		if failures > watchMaxRetries {
			return err
		}
		delay := min(watchRetryBaseDelay<<(failures-1), watchRetryMaxDelay)
		c.logger.Warn("Watch stream interrupted, reconnecting",
			zap.String("table", opts.Table), zap.Int64("revision", next), zap.Duration("delay", delay), zap.Error(err))
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(delay):
		}
	}
}

// watchOnce runs one gRPC stream. A nil error means the watch was canceled by the server.
func (c *Client) watchOnce(ctx context.Context, opts WatchOptions, rev int64, created *bool, fn func(WatchUpdate) error) (bool, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	serverConn, err := c.connectionPool.GetConnection(ctx, c.address)
	if err != nil {
		return false, status.Error(codes.Unavailable, fmt.Sprintf("failed to connect to Armada server: %v", err))
	}
	stream, err := serverConn.WatchClient.Watch(ctx)
	if err != nil {
		return false, err
	}
	req := watchCreateRequest(opts)
	req.StartRevision = rev
	if err := stream.Send(&regattapb.WatchRequest{RequestUnion: &regattapb.WatchRequest_CreateRequest{CreateRequest: req}}); err != nil {
		return false, err
	}

	progressed := false
	var pending []*regattapb.Event
	for {
		resp, err := stream.Recv()
		if err != nil {
			return progressed, err
		}
		progressed = true
		switch {
		case resp.GetCanceled():
			return progressed, fn(WatchUpdate{
				Kind:            WatchCanceled,
				CompactRevision: resp.GetCompactRevision(),
				CancelReason:    resp.GetCancelReason(),
			})
		case resp.GetCreated():
			if *created {
				continue
			}
			*created = true
			u := WatchUpdate{Kind: WatchCreated}
			// A start-now watch has seen everything up to the created revision.
			if rev == 0 {
				u.Revision = int64(resp.GetHeader().GetRevision())
			}
			if err := fn(u); err != nil {
				return progressed, err
			}
		case resp.GetFragment():
			pending = append(pending, resp.GetEvents()...)
		case len(pending) == 0 && len(resp.GetEvents()) == 0:
			rev := int64(resp.GetHeader().GetRevision())
			// Skip progress without a revision.
			if rev == 0 {
				continue
			}
			if err := fn(WatchUpdate{Kind: WatchProgress, Revision: rev}); err != nil {
				return progressed, err
			}
		default:
			events := append(pending, resp.GetEvents()...)
			pending = nil
			if err := fn(WatchUpdate{
				Kind:     WatchEvents,
				Revision: events[len(events)-1].GetKv().GetModRevision(),
				Events:   convertEvents(events),
			}); err != nil {
				return progressed, err
			}
		}
	}
}

func isWatchRetryable(err error) bool {
	return errors.Is(err, io.EOF) || status.Code(err) == codes.Unavailable
}

func watchCreateRequest(opts WatchOptions) *regattapb.WatchCreateRequest {
	req := &regattapb.WatchCreateRequest{
		Table:          []byte(opts.Table),
		PrevKv:         opts.PrevKV,
		ProgressNotify: true,
		Fragment:       true,
	}
	switch {
	case opts.Key != "":
		req.Key = []byte(opts.Key)
	case opts.Prefix != "":
		req.Key = []byte(opts.Prefix)
		req.RangeEnd = []byte(incrementLastByte(opts.Prefix))
	case opts.Start != "":
		req.Key = []byte(opts.Start)
		req.RangeEnd = []byte(opts.End)
	default:
		req.Key = []byte{0}
		req.RangeEnd = []byte{0}
	}
	if opts.NoPut {
		req.Filters = append(req.Filters, regattapb.WatchCreateRequest_NOPUT)
	}
	if opts.NoDelete {
		req.Filters = append(req.Filters, regattapb.WatchCreateRequest_NODELETE)
	}
	return req
}

func convertEvents(events []*regattapb.Event) []WatchEvent {
	out := make([]WatchEvent, 0, len(events))
	for _, ev := range events {
		e := WatchEvent{
			Type:           ev.GetType().String(),
			Key:            string(ev.GetKv().GetKey()),
			CreateRevision: ev.GetKv().GetCreateRevision(),
			ModRevision:    ev.GetKv().GetModRevision(),
		}
		if ev.GetType() == regattapb.Event_PUT {
			e.Value = string(ev.GetKv().GetValue())
		}
		if prev := ev.GetPrevKv(); prev != nil {
			e.PrevKV = &KeyValuePair{Key: string(prev.GetKey()), Value: string(prev.GetValue())}
		}
		out = append(out, e)
	}
	return out
}
