package armada

import (
	"context"
	"net"
	"sync"
	"testing"
	"time"

	regattapb "github.com/armadakv/console/backend/armada/pb"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
	"go.uber.org/zap"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/status"
	"google.golang.org/grpc/test/bufconn"
)

type watchScript func(req *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error

type fakeWatchServer struct {
	regattapb.UnimplementedWatchServer
	mu       sync.Mutex
	scripts  []watchScript
	requests []*regattapb.WatchCreateRequest
}

func (s *fakeWatchServer) Watch(stream regattapb.Watch_WatchServer) error {
	req, err := stream.Recv()
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.requests = append(s.requests, req.GetCreateRequest())
	script := s.scripts[len(s.requests)-1]
	s.mu.Unlock()
	return script(req.GetCreateRequest(), stream)
}

func setupWatchTest(t *testing.T, scripts ...watchScript) (*Client, *fakeWatchServer) {
	t.Helper()
	l := bufconn.Listen(bufSize)
	srv := grpc.NewServer()
	fake := &fakeWatchServer{scripts: scripts}
	regattapb.RegisterWatchServer(srv, fake)
	go func() { _ = srv.Serve(l) }()

	conn, err := grpc.NewClient("passthrough:///bufnet",
		grpc.WithContextDialer(func(context.Context, string) (net.Conn, error) { return l.Dial() }),
		grpc.WithTransportCredentials(insecure.NewCredentials()))
	require.NoError(t, err)
	t.Cleanup(func() {
		conn.Close()
		srv.Stop()
	})

	mp := &mockConnectionPool{}
	mp.On("GetConnection", mock.Anything, mock.Anything).Return(createServerConnection(conn), nil)
	return &Client{address: "bufnet", logger: zap.NewNop(), connectionPool: mp}, fake
}

func put(key string, rev int64) *regattapb.Event {
	return &regattapb.Event{Kv: &regattapb.KeyValue{Key: []byte(key), Value: []byte("v"), CreateRevision: rev, ModRevision: rev}}
}

func resp(rev uint64, fragment bool, events ...*regattapb.Event) *regattapb.WatchResponse {
	return &regattapb.WatchResponse{Header: &regattapb.ResponseHeader{Revision: rev}, Fragment: fragment, Events: events}
}

func created() *regattapb.WatchResponse {
	return &regattapb.WatchResponse{Created: true, Header: &regattapb.ResponseHeader{Revision: 1}}
}

func sendAll(stream regattapb.Watch_WatchServer, responses ...*regattapb.WatchResponse) error {
	for _, r := range responses {
		if err := stream.Send(r); err != nil {
			return err
		}
	}
	return nil
}

func collect(t *testing.T, c *Client, opts WatchOptions) ([]WatchUpdate, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var updates []WatchUpdate
	err := c.Watch(ctx, opts, func(u WatchUpdate) error {
		updates = append(updates, u)
		return nil
	})
	require.NoError(t, ctx.Err())
	return updates, err
}

func TestWatchReassemblesFragments(t *testing.T) {
	c, fake := setupWatchTest(t, func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
		return sendAll(stream,
			created(),
			resp(5, true, put("a", 4), put("b", 5)),
			resp(5, true, put("c", 5)),
			resp(6, false, put("d", 5), put("e", 6)),
			resp(0, false),
			resp(8, false),
			&regattapb.WatchResponse{Canceled: true, CancelReason: "done"},
		)
	})

	updates, err := collect(t, c, WatchOptions{Table: "t", Prefix: "a", PrevKV: true, NoDelete: true})
	require.NoError(t, err)
	require.Len(t, updates, 4)
	assert.Equal(t, WatchCreated, updates[0].Kind)
	assert.Equal(t, WatchEvents, updates[1].Kind)
	assert.Equal(t, int64(6), updates[1].Revision)
	require.Len(t, updates[1].Events, 5)
	assert.Equal(t, "e", updates[1].Events[4].Key)
	assert.Equal(t, WatchUpdate{Kind: WatchProgress, Revision: 8}, updates[2])
	assert.Equal(t, WatchUpdate{Kind: WatchCanceled, CancelReason: "done"}, updates[3])

	req := fake.requests[0]
	assert.True(t, req.GetFragment())
	assert.True(t, req.GetProgressNotify())
	assert.True(t, req.GetPrevKv())
	assert.Equal(t, []byte("a"), req.GetKey())
	assert.Equal(t, []byte("b"), req.GetRangeEnd())
	assert.Equal(t, []regattapb.WatchCreateRequest_FilterType{regattapb.WatchCreateRequest_NODELETE}, req.GetFilters())
}

func TestWatchReconnectsOnUnavailable(t *testing.T) {
	c, fake := setupWatchTest(t,
		func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
			if err := sendAll(stream, created(), resp(3, false, put("a", 3)), resp(4, true, put("b", 4))); err != nil {
				return err
			}
			return status.Error(codes.Unavailable, "shutting down")
		},
		func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
			return sendAll(stream,
				created(),
				resp(4, false, put("b", 4), put("c", 4)),
				&regattapb.WatchResponse{Canceled: true},
			)
		},
	)

	updates, err := collect(t, c, WatchOptions{Table: "t", StartRevision: 2})
	require.NoError(t, err)
	require.Len(t, updates, 4)
	assert.Equal(t, WatchCreated, updates[0].Kind)
	assert.Equal(t, int64(3), updates[1].Revision)
	assert.Equal(t, int64(4), updates[2].Revision)
	assert.Len(t, updates[2].Events, 2)
	assert.Equal(t, WatchCanceled, updates[3].Kind)

	require.Len(t, fake.requests, 2)
	assert.Equal(t, int64(2), fake.requests[0].GetStartRevision())
	assert.Equal(t, int64(4), fake.requests[1].GetStartRevision())
	assert.Equal(t, []byte{0}, fake.requests[1].GetKey())
	assert.Equal(t, []byte{0}, fake.requests[1].GetRangeEnd())
}

func TestWatchResumesStartNowAfterCreated(t *testing.T) {
	c, fake := setupWatchTest(t,
		func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
			if err := stream.Send(&regattapb.WatchResponse{Created: true, Header: &regattapb.ResponseHeader{Revision: 7}}); err != nil {
				return err
			}
			return status.Error(codes.Unavailable, "shutting down")
		},
		func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
			return sendAll(stream, created(), resp(3, false), &regattapb.WatchResponse{Canceled: true})
		},
	)

	updates, err := collect(t, c, WatchOptions{Table: "t", Key: "k"})
	require.NoError(t, err)
	assert.Equal(t, WatchUpdate{Kind: WatchCreated, Revision: 7}, updates[0])
	require.Len(t, fake.requests, 2)
	assert.Equal(t, int64(0), fake.requests[0].GetStartRevision())
	assert.Equal(t, int64(8), fake.requests[1].GetStartRevision())
}

func TestWatchResumesAfterProgress(t *testing.T) {
	c, fake := setupWatchTest(t,
		func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
			if err := sendAll(stream, created(), resp(10, false)); err != nil {
				return err
			}
			return status.Error(codes.Unavailable, "shutting down")
		},
		func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
			return sendAll(stream, &regattapb.WatchResponse{Canceled: true})
		},
	)

	_, err := collect(t, c, WatchOptions{Table: "t", Key: "k"})
	require.NoError(t, err)
	require.Len(t, fake.requests, 2)
	assert.Equal(t, int64(11), fake.requests[1].GetStartRevision())
	assert.Empty(t, fake.requests[1].GetRangeEnd())
}

func TestWatchCompactionCancel(t *testing.T) {
	c, _ := setupWatchTest(t, func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
		if err := sendAll(stream, created(), &regattapb.WatchResponse{Canceled: true, CompactRevision: 10, CancelReason: "compacted"}); err != nil {
			return err
		}
		<-stream.Context().Done()
		return nil
	})

	updates, err := collect(t, c, WatchOptions{Table: "t", StartRevision: 1})
	require.NoError(t, err)
	require.Len(t, updates, 2)
	assert.Equal(t, WatchUpdate{Kind: WatchCanceled, CompactRevision: 10, CancelReason: "compacted"}, updates[1])
}

func TestWatchReturnsNonRetryableError(t *testing.T) {
	c, fake := setupWatchTest(t, func(_ *regattapb.WatchCreateRequest, _ regattapb.Watch_WatchServer) error {
		return status.Error(codes.NotFound, "table not found")
	})

	_, err := collect(t, c, WatchOptions{Table: "t"})
	assert.Equal(t, codes.NotFound, status.Code(err))
	assert.Len(t, fake.requests, 1)
}

func TestWatchContextCancelClosesStream(t *testing.T) {
	serverDone := make(chan struct{})
	c, _ := setupWatchTest(t, func(_ *regattapb.WatchCreateRequest, stream regattapb.Watch_WatchServer) error {
		defer close(serverDone)
		if err := stream.Send(created()); err != nil {
			return err
		}
		<-stream.Context().Done()
		return nil
	})

	ctx, cancel := context.WithCancel(context.Background())
	errc := make(chan error, 1)
	go func() {
		errc <- c.Watch(ctx, WatchOptions{Table: "t"}, func(u WatchUpdate) error {
			if u.Kind == WatchCreated {
				cancel()
			}
			return nil
		})
	}()

	select {
	case err := <-errc:
		require.NoError(t, err)
	case <-time.After(5 * time.Second):
		t.Fatal("Watch did not return after context cancel")
	}
	select {
	case <-serverDone:
	case <-time.After(5 * time.Second):
		t.Fatal("server stream was not canceled")
	}
}
