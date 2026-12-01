package api

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/armadakv/console/backend/armada"
	"github.com/go-chi/chi/v5"
	"github.com/libtnb/chix/v2"
	"go.uber.org/zap"
)

// ArmadaClient is the interface for interacting with the Armada server.
// It provides methods for retrieving server status, cluster information,
// and performing key-value operations.
type ArmadaClient interface {
	// GetStatus retrieves the current status of the Armada server.
	// If serverAddress is provided, it will connect to that server to get the status.
	// Otherwise, it will use the client's default server address.
	// It returns a Status object containing the status and a message.
	GetStatus(ctx context.Context, serverAddress string) (*armada.Status, error)

	// GetClusterInfo retrieves information about the Armada cluster.
	// It returns a ClusterInfo object containing node IDs, addresses, and raft information.
	GetClusterInfo(ctx context.Context) (*armada.ClusterInfo, error)

	// GetAllServers retrieves information about all servers in the Armada cluster.
	// It returns a slice of Server objects containing server IDs, names, and URLs.
	GetAllServers(ctx context.Context) ([]armada.Server, error)

	// GetTables retrieves a list of all tables in the Armada server.
	// It returns a slice of Table objects.
	GetTables(ctx context.Context) ([]armada.Table, error)

	// CreateTable creates a new table in the Armada server.
	// It returns the ID of the newly created table.
	CreateTable(ctx context.Context, tableName string) (string, error)

	// DeleteTable deletes a table from the Armada server.
	// It returns an error if the operation fails.
	DeleteTable(ctx context.Context, tableName string) error

	// GetKeyValuePairs retrieves key-value pairs from the specified table.
	// The filtering can be done in two ways:
	// 1. By prefix: if prefix is non-empty, returns all key-value pairs with keys starting with prefix
	// 2. By range: if start and end are non-empty, returns all key-value pairs with keys in [start, end)
	// The limit parameter controls the maximum number of pairs to return.
	// It returns a slice of KeyValuePair objects.
	GetKeyValuePairs(ctx context.Context, table string, prefix string, start string, end string, cursor string, limit int) (armada.ScanResult, error)

	// GetKeyValue retrieves a specific key-value pair from the specified table.
	// It returns the key-value pair if found, or an error if not found or if the operation fails.
	GetKeyValue(ctx context.Context, table string, key string) (*armada.KeyValuePair, int64, error)

	// PutKeyValue stores a key-value pair in the Armada server.
	// The table parameter specifies which table to store the key-value pair in.
	// It returns an error if the operation fails.
	PutKeyValue(ctx context.Context, table, key, value string) (int64, error)

	// DeleteKey deletes a key from the Armada server.
	// The table parameter specifies which table to delete the key from.
	// It returns an error if the operation fails.
	DeleteKey(ctx context.Context, table, key string) (int64, error)

	// GetMetrics retrieves all Prometheus metrics from the Armada server.
	// The format parameter can specify the desired output format.
	// It returns metrics data and collection timestamp.
	GetMetrics(ctx context.Context, format string) (*armada.MetricsData, error)

	// Watch streams complete revisions of changes to fn until ctx is done or the watch ends.
	Watch(ctx context.Context, opts armada.WatchOptions, fn func(armada.WatchUpdate) error) error

	// Close closes the connection to the Armada server.
	// It should be called when the client is no longer needed.
	Close() error
}

// ServerStatus represents the status of a single server.
type ServerStatus struct {
	ID      string                        `json:"id"`
	Name    string                        `json:"name"`
	Status  string                        `json:"status"`
	Message string                        `json:"message"`
	Config  map[string]interface{}        `json:"config,omitempty"`
	Tables  map[string]armada.TableStatus `json:"tables,omitempty"`
	Errors  []string                      `json:"errors,omitempty"`
}

// StatusResponse represents the response for the status API endpoint.
type StatusResponse struct {
	Servers []ServerStatus `json:"servers"`
}

// CreateTableRequest represents the request for the create table API endpoint.
type CreateTableRequest struct {
	Name string `json:"name"`
}

// CreateTableResponse represents the response for the create table API endpoint.
type CreateTableResponse struct {
	ID string `json:"id"`
}

// Handler is the main API handler that registers all API routes.
type Handler struct {
	client ArmadaClient
	logger *zap.Logger
}

// NewHandler creates a new API handler.
func NewHandler(client *armada.Client, logger *zap.Logger) *Handler {
	return &Handler{
		client: client,
		logger: logger,
	}
}

// RegisterRoutes registers all API routes with the provided router
// It supports both standard http.ServeMux and Chi router
//
// Chi Router Benefits:
// - More expressive and flexible routing patterns
// - Built-in middleware support
// - Better request context management
// - Method-specific routing (GET, POST, PUT, DELETE, etc.)
// - Nested routes and subrouters
// - URL parameter extraction
// - Middleware scoping
//
// For more information on Chi, see: https://github.com/go-chi/chi
func (h *Handler) RegisterRoutes(r chi.Router) {
	// Create a subrouter with the Armada client middleware
	apiRouter := chi.NewRouter()

	// Register API routes
	apiRouter.Get("/status", h.handleStatus)
	apiRouter.Get("/cluster", h.handleCluster)
	apiRouter.Get("/servers", h.handleServers)

	// Tables management
	apiRouter.Route("/tables", func(r chi.Router) {
		r.Get("/", h.handleTables)
		r.Post("/", h.handleCreateTable)
		r.Delete("/{name}", h.handleDeleteTable)
	})

	// Group related KV routes
	apiRouter.Route("/kv", func(r chi.Router) {
		// URL parameter extraction for table
		r.Route("/{table}", func(r chi.Router) {
			r.Get("/", h.handleGetKeyValue)
			r.Put("/", h.handlePutKeyValue)
			// URL parameter extraction for key
			r.Delete("/", h.handleDeleteKey)
		})
	})

	apiRouter.Get("/watch/{table}", h.handleWatch)

	// Mount the API router under /api
	r.Mount("/api", apiRouter)
}

// handleStatus handles the status API endpoint.
func (h *Handler) handleStatus(w http.ResponseWriter, r *http.Request) {
	// Get the Armada client from the request context
	render := chix.NewRender(w)

	// Get all servers from the Armada cluster
	servers, err := h.client.GetAllServers(r.Context())
	if err != nil {
		h.logger.Error("Failed to get servers from Armada cluster", zap.Error(err))
		http.Error(w, "Failed to get servers", http.StatusInternalServerError)
		return
	}

	// Create a response with statuses of all servers
	response := StatusResponse{
		Servers: make([]ServerStatus, 0, len(servers)),
	}

	// Get the status of each server concurrently.
	type serverStatusResult struct {
		status ServerStatus
		index  int
	}
	results := make([]serverStatusResult, len(servers))
	var wg sync.WaitGroup
	for i, server := range servers {
		wg.Add(1)
		go func(i int, server armada.Server) {
			defer wg.Done()

			// Prefer ClientURLs; fall back to PeerURLs if ClientURLs is not populated.
			// Without a fallback the handler would silently query the seed node for every
			// cluster member, producing identical (and incorrect) status data for all nodes.
			var serverAddress string
			if len(server.ClientURLs) > 0 {
				serverAddress = server.ClientURLs[0]
			} else if len(server.PeerURLs) > 0 {
				serverAddress = server.PeerURLs[0]
			}

			// Get the status of this server
			status, err := h.client.GetStatus(r.Context(), serverAddress)
			if err != nil {
				h.logger.Error("Failed to get status from Armada server",
					zap.Error(err),
					zap.String("serverID", server.ID),
					zap.String("serverAddress", serverAddress))

				results[i] = serverStatusResult{
					index: i,
					status: ServerStatus{
						ID:      server.ID,
						Name:    server.Name,
						Status:  "error",
						Message: "Failed to connect to Armada server: " + err.Error(),
					},
				}
			} else {
				results[i] = serverStatusResult{
					index: i,
					status: ServerStatus{
						ID:      server.ID,
						Name:    server.Name,
						Status:  status.Status,
						Message: status.Message,
						Config:  status.Config,
						Tables:  status.Tables,
						Errors:  status.Errors,
					},
				}
			}
		}(i, server)
	}
	wg.Wait()

	for _, r := range results {
		response.Servers = append(response.Servers, r.status)
	}
	slices.SortFunc(response.Servers, func(e ServerStatus, e2 ServerStatus) int {
		return cmp.Compare(e.Name, e2.Name)
	})
	render.JSON(response)
}

// handleTables handles the tables API endpoint.
func (h *Handler) handleTables(w http.ResponseWriter, r *http.Request) {
	render := chix.NewRender(w)
	// Get the tables from the Armada server
	tables, err := h.client.GetTables(r.Context())
	if err != nil {
		h.logger.Error("Failed to get tables from Armada server", zap.Error(err))
		http.Error(w, "Failed to get tables", http.StatusInternalServerError)
		return
	}

	render.JSON(tables)
}

// handleCreateTable handles the create table API endpoint.
func (h *Handler) handleCreateTable(w http.ResponseWriter, r *http.Request) {
	render := chix.NewRender(w)

	// Parse the request body
	var req CreateTableRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	// Validate the table name
	if req.Name == "" {
		http.Error(w, "Table name is required", http.StatusBadRequest)
		return
	}

	// Create the table
	tableID, err := h.client.CreateTable(r.Context(), req.Name)
	if err != nil {
		h.logger.Error("Failed to create table",
			zap.Error(err),
			zap.String("tableName", req.Name))
		http.Error(w, "Failed to create table: "+err.Error(), http.StatusInternalServerError)
		return
	}

	// Return the table ID
	render.JSON(CreateTableResponse{ID: tableID})
}

// handleDeleteTable handles the delete table API endpoint.
func (h *Handler) handleDeleteTable(w http.ResponseWriter, r *http.Request) {
	render := chix.NewRender(w)

	// Get the table name from the URL parameters
	tableName := chi.URLParam(r, "name")
	if tableName == "" {
		http.Error(w, "Table name is required", http.StatusBadRequest)
		return
	}

	// Delete the table
	err := h.client.DeleteTable(r.Context(), tableName)
	if err != nil {
		h.logger.Error("Failed to delete table",
			zap.Error(err),
			zap.String("tableName", tableName))
		http.Error(w, "Failed to delete table: "+err.Error(), http.StatusInternalServerError)
		return
	}

	// Return an empty response
	render.JSON(make(map[string]any))
}

// handleGetKeyValue reads one key (key), a prefix (prefix), a range (start and end), or the whole table.
// Keys are passed as query parameters so they may contain slashes.
func (h *Handler) handleGetKeyValue(w http.ResponseWriter, r *http.Request) {
	render := chix.NewRender(w, r)
	// Get the table from the URL parameters
	table := chi.URLParam(r, "table")
	if table == "" {
		http.Error(w, "Table is required", http.StatusBadRequest)
		return
	}

	// Get filtering parameters from query
	key := r.URL.Query().Get("key")
	prefix := r.URL.Query().Get("prefix")
	start := r.URL.Query().Get("start")
	end := r.URL.Query().Get("end")
	cursor := r.URL.Query().Get("cursor")
	limit := 100 // Default limit

	if key != "" {
		if prefix != "" || start != "" || end != "" || cursor != "" {
			http.Error(w, "Cannot combine key with prefix, start/end or cursor", http.StatusBadRequest)
			return
		}
		h.getSingleKey(w, r, table, key)
		return
	}

	// Validate parameters - we either need a prefix OR a start-end range (or neither for all keys)
	if prefix != "" && (start != "" || end != "") {
		http.Error(w, "Cannot specify both prefix and start/end range", http.StatusBadRequest)
		return
	}

	// If start is specified but end is not, return an error
	if start != "" && end == "" {
		http.Error(w, "Must provide both start and end for range filtering", http.StatusBadRequest)
		return
	}

	// If end is specified but start is not, return an error
	if end != "" && start == "" {
		http.Error(w, "Must provide both start and end for range filtering", http.StatusBadRequest)
		return
	}

	// Get key-value pairs with the specified filtering
	queryStart := time.Now()
	result, err := h.client.GetKeyValuePairs(r.Context(), table, prefix, start, end, cursor, limit)
	queryDuration := time.Since(queryStart)
	if err != nil {
		h.logger.Error("Failed to get key-value pairs",
			zap.Error(err),
			zap.String("table", table),
			zap.String("prefix", prefix),
			zap.String("start", start),
			zap.String("end", end))
		http.Error(w, "Failed to get key-value pairs", http.StatusInternalServerError)
		return
	}

	setRevision(w, result.Revision)
	w.Header().Set("X-Query-Duration-Ms", fmt.Sprintf("%.3f", float64(queryDuration.Nanoseconds())/1e6))
	render.JSON(result)
}

// handlePutKeyValue handles the PUT method for the key-value API endpoint.
func (h *Handler) handlePutKeyValue(w http.ResponseWriter, r *http.Request) {
	render := chix.NewRender(w)
	// Get the table from the URL parameters
	table := chi.URLParam(r, "table")
	if table == "" {
		http.Error(w, "Table is required", http.StatusBadRequest)
		return
	}

	// Put a key-value pair
	var pair armada.KeyValuePair
	if err := json.NewDecoder(r.Body).Decode(&pair); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	queryStart := time.Now()
	rev, err := h.client.PutKeyValue(r.Context(), table, pair.Key, pair.Value)
	if err != nil {
		h.logger.Error("Failed to put key-value pair",
			zap.Error(err),
			zap.String("table", table),
			zap.String("key", pair.Key))
		http.Error(w, "Failed to put key-value pair", http.StatusInternalServerError)
		return
	}
	queryDuration := time.Since(queryStart)
	setRevision(w, rev)
	w.Header().Set("X-Query-Duration-Ms", fmt.Sprintf("%.3f", float64(queryDuration.Nanoseconds())/1e6))
	render.JSON(make(map[string]any))
}

// handleDeleteKey handles the DELETE method for the key-value API endpoint.
func (h *Handler) handleDeleteKey(w http.ResponseWriter, r *http.Request) {
	render := chix.NewRender(w)
	// Get the table and key from the URL parameters
	table := chi.URLParam(r, "table")
	if table == "" {
		http.Error(w, "Table is required", http.StatusBadRequest)
		return
	}

	key := r.URL.Query().Get("key")
	if key == "" {
		http.Error(w, "Key is required", http.StatusBadRequest)
		return
	}

	queryStart := time.Now()
	rev, err := h.client.DeleteKey(r.Context(), table, key)
	if err != nil {
		h.logger.Error("Failed to delete key",
			zap.Error(err),
			zap.String("table", table),
			zap.String("key", key))
		http.Error(w, "Failed to delete key", http.StatusInternalServerError)
		return
	}
	queryDuration := time.Since(queryStart)
	setRevision(w, rev)
	w.Header().Set("X-Query-Duration-Ms", fmt.Sprintf("%.3f", float64(queryDuration.Nanoseconds())/1e6))
	render.JSON(make(map[string]any))
}

// getSingleKey writes a scan result with the key's pair, or no pairs if it doesn't exist.
func (h *Handler) getSingleKey(w http.ResponseWriter, r *http.Request, table, key string) {
	queryStart := time.Now()
	pair, rev, err := h.client.GetKeyValue(r.Context(), table, key)
	queryDuration := time.Since(queryStart)
	if err != nil {
		h.logger.Error("Failed to get key-value pair",
			zap.Error(err),
			zap.String("table", table),
			zap.String("key", key))
		http.Error(w, "Failed to get key-value pair: "+err.Error(), http.StatusInternalServerError)
		return
	}

	result := armada.ScanResult{Pairs: []armada.KeyValuePair{}}
	if pair != nil {
		result.Pairs = append(result.Pairs, *pair)
	}
	setRevision(w, rev)
	w.Header().Set("X-Query-Duration-Ms", fmt.Sprintf("%.3f", float64(queryDuration.Nanoseconds())/1e6))
	chix.NewRender(w).JSON(result)
}

// setRevision reports the table revision a KV request was served at.
func setRevision(w http.ResponseWriter, rev int64) {
	if rev > 0 {
		w.Header().Set("X-Revision", strconv.FormatInt(rev, 10))
	}
}

// handleCluster handles the cluster API endpoint.
func (h *Handler) handleCluster(w http.ResponseWriter, r *http.Request) {
	render := chix.NewRender(w)
	// Get the cluster info from the Armada server
	clusterInfo, err := h.client.GetClusterInfo(r.Context())
	if err != nil {
		h.logger.Error("Failed to get cluster info from Armada server", zap.Error(err))
		http.Error(w, "Failed to get cluster info", http.StatusInternalServerError)
		return
	}

	render.JSON(clusterInfo)
}

// handleServers handles the servers API endpoint.
func (h *Handler) handleServers(w http.ResponseWriter, r *http.Request) {
	render := chix.NewRender(w)
	// Get all servers from the Armada cluster
	servers, err := h.client.GetAllServers(r.Context())
	if err != nil {
		h.logger.Error("Failed to get servers from Armada cluster", zap.Error(err))
		http.Error(w, "Failed to get servers", http.StatusInternalServerError)
		return
	}

	render.JSON(servers)
}
