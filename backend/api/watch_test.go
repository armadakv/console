package api

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/armadakv/console/backend/armada"
	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.uber.org/zap"
)

type sseMessage struct {
	id    string
	event string
	data  string
}

func newWatchServer(t *testing.T, client *mockArmadaClient) *httptest.Server {
	t.Helper()
	h := NewHandler(nil, zap.NewNop())
	h.client = client
	r := chi.NewRouter()
	h.RegisterRoutes(r)
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	return srv
}

func readSSE(t *testing.T, resp *http.Response) []sseMessage {
	t.Helper()
	var msgs []sseMessage
	var cur sseMessage
	sc := bufio.NewScanner(resp.Body)
	for sc.Scan() {
		line := sc.Text()
		switch {
		case line == "":
			if cur.event != "" || cur.data != "" {
				msgs = append(msgs, cur)
			}
			cur = sseMessage{}
		case strings.HasPrefix(line, "id: "):
			cur.id = strings.TrimPrefix(line, "id: ")
		case strings.HasPrefix(line, "event: "):
			cur.event = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: "):
			cur.data = strings.TrimPrefix(line, "data: ")
		}
	}
	require.NoError(t, sc.Err())
	return msgs
}

func TestHandleWatchStreamsEvents(t *testing.T) {
	var got armada.WatchOptions
	client := &mockArmadaClient{watch: func(ctx context.Context, opts armada.WatchOptions, fn func(armada.WatchUpdate) error) error {
		got = opts
		for _, u := range []armada.WatchUpdate{
			{Kind: armada.WatchCreated},
			{Kind: armada.WatchEvents, Revision: 7, Events: []armada.WatchEvent{
				{Type: "PUT", Key: "k1", Value: "v1", CreateRevision: 7, ModRevision: 7},
				{Type: "DELETE", Key: "k2", CreateRevision: 3, ModRevision: 7, PrevKV: &armada.KeyValuePair{Key: "k2", Value: "old"}},
			}},
			{Kind: armada.WatchProgress, Revision: 9},
			{Kind: armada.WatchCanceled, CompactRevision: 5, CancelReason: "compacted"},
		} {
			if err := fn(u); err != nil {
				return err
			}
		}
		return nil
	}}
	srv := newWatchServer(t, client)

	resp, err := http.Get(srv.URL + "/api/watch/t1?prefix=k&rev=4&prevKv=true&filter=nodelete")
	require.NoError(t, err)
	defer resp.Body.Close()
	assert.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Equal(t, "text/event-stream", resp.Header.Get("Content-Type"))

	msgs := readSSE(t, resp)
	require.Len(t, msgs, 4)
	assert.Equal(t, sseMessage{event: "created", data: "{}"}, msgs[0])

	assert.Equal(t, "events", msgs[1].event)
	assert.Equal(t, "7", msgs[1].id)
	var events watchEventsPayload
	require.NoError(t, json.Unmarshal([]byte(msgs[1].data), &events))
	assert.Equal(t, int64(7), events.Revision)
	require.Len(t, events.Events, 2)
	assert.Equal(t, "old", events.Events[1].PrevKV.Value)

	assert.Equal(t, sseMessage{id: "9", event: "progress", data: `{"revision":9}`}, msgs[2])
	assert.Equal(t, sseMessage{event: "canceled", data: `{"compactRevision":5,"reason":"compacted"}`}, msgs[3])

	assert.Equal(t, armada.WatchOptions{Table: "t1", Prefix: "k", StartRevision: 4, PrevKV: true, NoDelete: true}, got)
}

func TestHandleWatchResumesFromLastEventID(t *testing.T) {
	var got armada.WatchOptions
	client := &mockArmadaClient{watch: func(ctx context.Context, opts armada.WatchOptions, fn func(armada.WatchUpdate) error) error {
		got = opts
		return nil
	}}
	srv := newWatchServer(t, client)

	req, err := http.NewRequest(http.MethodGet, srv.URL+"/api/watch/t1?key=a&rev=2", nil)
	require.NoError(t, err)
	req.Header.Set("Last-Event-ID", "41")
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	readSSE(t, resp)

	assert.Equal(t, int64(42), got.StartRevision)
	assert.Equal(t, "a", got.Key)
}

func TestHandleWatchError(t *testing.T) {
	client := &mockArmadaClient{watch: func(ctx context.Context, opts armada.WatchOptions, fn func(armada.WatchUpdate) error) error {
		return errors.New("table not found")
	}}
	srv := newWatchServer(t, client)

	resp, err := http.Get(srv.URL + "/api/watch/t1")
	require.NoError(t, err)
	defer resp.Body.Close()
	msgs := readSSE(t, resp)
	require.Len(t, msgs, 1)
	assert.Equal(t, sseMessage{event: "failed", data: `{"message":"table not found"}`}, msgs[0])
}

func TestHandleWatchClientDisconnectCancelsWatch(t *testing.T) {
	done := make(chan struct{})
	client := &mockArmadaClient{watch: func(ctx context.Context, opts armada.WatchOptions, fn func(armada.WatchUpdate) error) error {
		defer close(done)
		if err := fn(armada.WatchUpdate{Kind: armada.WatchCreated}); err != nil {
			return err
		}
		<-ctx.Done()
		return nil
	}}
	srv := newWatchServer(t, client)

	ctx, cancel := context.WithCancel(context.Background())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/watch/t1", nil)
	require.NoError(t, err)
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	line, err := bufio.NewReader(resp.Body).ReadString('}')
	require.NoError(t, err)
	assert.Contains(t, line, "event: created")
	cancel()

	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("watch was not canceled after client disconnect")
	}
}

func TestHandleWatchBadRequest(t *testing.T) {
	srv := newWatchServer(t, &mockArmadaClient{})
	for _, q := range []string{
		"key=a&prefix=b",
		"start=a",
		"rev=-1",
		"rev=x",
		"prevKv=maybe",
		"filter=noput,nodelete",
		"filter=bogus",
	} {
		t.Run(q, func(t *testing.T) {
			resp, err := http.Get(srv.URL + "/api/watch/t1?" + q)
			require.NoError(t, err)
			defer resp.Body.Close()
			assert.Equal(t, http.StatusBadRequest, resp.StatusCode)
		})
	}
}
