// Package app assembles Taskify from its configuration: repositories,
// services, the HTTP router, and the background workers. cmd/taskify and the
// end-to-end tests both build the service through New, so they run the same
// wiring.
package app

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/rtrtarun/taskify/internal/agent"
	"github.com/rtrtarun/taskify/internal/agent/llm"
	"github.com/rtrtarun/taskify/internal/agent/tools"
	"github.com/rtrtarun/taskify/internal/agentpulse"
	"github.com/rtrtarun/taskify/internal/api"
	"github.com/rtrtarun/taskify/internal/config"
	"github.com/rtrtarun/taskify/internal/domain"
	"github.com/rtrtarun/taskify/internal/live"
	"github.com/rtrtarun/taskify/internal/observability"
	"github.com/rtrtarun/taskify/internal/repository/postgres"
	"github.com/rtrtarun/taskify/internal/service"
	"github.com/rtrtarun/taskify/internal/worker"
	"github.com/rtrtarun/taskify/web"
)

const shutdownTimeout = 15 * time.Second

// App is a configured Taskify instance.
type App struct {
	// Handler serves the HTTP API.
	Handler http.Handler

	cfg        config.Config
	logger     *slog.Logger
	db         *postgres.DB
	borrowedDB bool
	relay      *worker.Relay
	scheduler  *worker.Scheduler
	cleanup    *worker.Cleanup
	// agents is nil unless AGENTS_ENABLED is true.
	agents *agent.Runtime
	// hub feeds the event streams; listener fills it from PostgreSQL.
	hub      *live.Hub
	listener *postgres.Listener
}

// New builds the service. It connects lazily, so it does not fail when
// PostgreSQL is briefly unavailable.
func New(ctx context.Context, cfg config.Config, logger *slog.Logger, version string) (*App, error) {
	db, err := postgres.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, fmt.Errorf("database pool: %w", err)
	}
	a, err := assemble(db, cfg, logger, version)
	if err != nil {
		db.Close()
		return nil, err
	}
	return a, nil
}

// NewWithDB builds the service on an existing pool. Close does not close it.
// Tests use it to run the service against a throwaway database.
func NewWithDB(db *postgres.DB, cfg config.Config, logger *slog.Logger, version string) (*App, error) {
	a, err := assemble(db, cfg, logger, version)
	if err != nil {
		return nil, err
	}
	a.borrowedDB = true
	return a, nil
}

func assemble(db *postgres.DB, cfg config.Config, logger *slog.Logger, version string) (*App, error) {
	tasks := postgres.NewTaskRepo(db)
	outbox := postgres.NewOutboxRepo(db)
	deliveries := postgres.NewDeliveryRepo(db)
	client := agentpulse.New(cfg.AgentPulseBaseURL, cfg.AgentPulseAPIKey)
	metrics := observability.NewMetrics(func(ctx context.Context) (int, error) {
		return outbox.CountByStatus(ctx, domain.OutboxPending)
	})

	relay := worker.NewRelay(outbox, client, worker.RelayConfig{
		Workers:      cfg.OutboxWorkers,
		BatchSize:    cfg.OutboxBatchSize,
		PollInterval: cfg.OutboxPollInterval,
		Lease:        cfg.OutboxLease,
		Backoff:      worker.FullJitterUpTo(cfg.OutboxRetryMaxDelay),
		Logger:       logger,
		Metrics:      metrics,
	})
	taskSvc := service.NewTaskService(service.Deps{
		Tx: db, Tasks: tasks, Workspaces: postgres.NewWorkspaceRepo(db),
		Comments: postgres.NewCommentRepo(db), Outbox: outbox, Dependencies: postgres.NewDependencyRepo(db),
		AgentJobs: postgres.NewAgentJobRepo(db),
	}, service.Config{
		PublicBaseURL:       cfg.PublicBaseURL,
		AppBaseURL:          cfg.AppBaseURL,
		OutboxMaxAttempts:   cfg.OutboxMaxAttempts,
		DigestLoadThreshold: cfg.DigestLoadThreshold,
	}, service.WithWake(relay.Wake), service.WithMetrics(metrics))
	feedback := service.NewFeedbackService(tasks, client, metrics)
	learningRepo := postgres.NewLearningRepo(db)
	learning := service.NewLearningService(db, learningRepo, outbox, cfg.OutboxMaxAttempts, nil, relay.Wake)
	// One registry for the runtime and for applying approved proposals, so a
	// proposal is applied by the same tool that proposed it. The tools are
	// registered even with agents off, so earlier proposals can be approved.
	registry := tools.NewRegistry(tasks)
	for _, tool := range []tools.Tool{
		tools.UpdateTaskAttributes{Tasks: taskSvc},
		tools.LinkDependencies{Tasks: taskSvc},
		tools.CreateSubtaskDAG{Tasks: taskSvc},
		tools.DraftResolutionComment{Tasks: taskSvc},
		tools.ReassignTask{Tasks: taskSvc},
		tools.ShiftDueDate{Tasks: taskSvc},
		tools.ArchiveTask{Tasks: taskSvc},
		tools.ProposeNotificationRule{Suggestions: learning},
	} {
		if err := registry.Register(tool); err != nil {
			return nil, err
		}
	}
	agentJobs := service.NewAgentJobService(db, postgres.NewAgentJobRepo(db), tasks, registry, metrics, nil)

	var spa fs.FS
	if cfg.ServeEmbeddedSPA {
		var ok bool
		if spa, ok = web.Dist(); !ok {
			return nil, errors.New("SERVE_EMBEDDED_SPA is true, but this binary was built without the frontend (build web/ and use -tags webembed)")
		}
	}

	hub := live.NewHub()
	listener := postgres.NewListener(db, live.Channel)
	listener.Logger = logger

	handler, err := api.NewRouter(api.Deps{
		Live:       hub,
		SPA:        spa,
		Tasks:      taskSvc,
		Workspaces: service.NewWorkspaceService(db, postgres.NewWorkspaceRepo(db), postgres.NewRuleRepo(db), client, nil),
		Feedback:   feedback,
		Webhooks:   service.NewWebhookService(db, deliveries, taskSvc, feedback, logger, nil).WithAgentJobs(agentJobs),
		AgentJobs:  agentJobs,
		Outbox:     service.NewOutboxService(outbox, nil, relay.Wake),
		Notifications: service.NewNotificationService(db, client, tasks, postgres.NewNotificationAckRepo(db), outbox,
			cfg.OutboxMaxAttempts, nil, relay.Wake, metrics),
		Contacts: service.NewContactService(db, postgres.NewContactRepo(db), outbox, cfg.OutboxMaxAttempts, nil, relay.Wake),
		Learning: client,
		Auth: api.AuthConfig{
			Development:         cfg.IsDevelopment(),
			Algorithm:           cfg.JWTAlgorithm,
			Secret:              cfg.JWTSecret,
			PublicKey:           cfg.JWTPublicKey,
			TrustedGatewayCIDRs: cfg.TrustedGatewayCIDRs,
		},
		CORSAllowedOrigins: cfg.CORSAllowedOrigins,
		WebhookSecret:      cfg.AgentPulseWebhookSecret,
		RateLimit:          api.RateLimitConfig{RPS: cfg.RateLimitRPS, Burst: cfg.RateLimitBurst},
		Version:            version,
		Logger:             logger,
		Metrics:            metrics,
		Ready:              db.Ping,
	})
	if err != nil {
		return nil, err
	}

	runtime, err := newAgentRuntime(cfg, db, tasks, registry, logger, metrics, relay.Wake,
		agent.Learning{Source: agent.AgentPulseLearning{Client: client}, Record: learningRepo})
	if err != nil {
		return nil, err
	}

	return &App{
		hub:      hub,
		listener: listener,
		agents:   runtime,
		Handler:  handler,
		cfg:      cfg,
		logger:   logger,
		db:       db,
		relay:    relay,
		scheduler: worker.NewScheduler(db, tasks, outbox, worker.SchedulerConfig{
			Interval:          cfg.SchedulerInterval,
			PublicBaseURL:     cfg.PublicBaseURL,
			AppBaseURL:        cfg.AppBaseURL,
			OutboxMaxAttempts: cfg.OutboxMaxAttempts,
			Logger:            logger,
			Wake:              relay.Wake,
			Jobs:              postgres.NewAgentJobRepo(db),
			Briefs:            true,
			BriefHourUTC:      cfg.DigestBriefHourUTC,
			Learning:          true,
			Workspaces:        postgres.NewWorkspaceRepo(db),
		}),
		cleanup: worker.NewCleanup(outbox, worker.CleanupConfig{Deliveries: deliveries, Logger: logger}),
	}, nil
}

// newAgentRuntime builds the agent runtime, or returns nil when
// AGENTS_ENABLED is false: then no job is ever claimed.
func newAgentRuntime(cfg config.Config, db *postgres.DB, tasks *postgres.TaskRepo, registry *tools.Registry, logger *slog.Logger,
	metrics *observability.Metrics, wake func(), learning agent.Learning) (*agent.Runtime, error) {
	if !cfg.AgentsEnabled {
		return nil, nil
	}
	client, err := llm.NewOpenAICompat(llm.Config{
		BaseURL: cfg.LLMBaseURL, APIKey: cfg.LLMAPIKey, Model: cfg.LLMModel, Timeout: cfg.LLMTimeout,
	})
	if err != nil {
		return nil, err
	}
	comments, workspaces := postgres.NewCommentRepo(db), postgres.NewWorkspaceRepo(db)
	triage := agent.Triage{Tasks: tasks, Comments: comments}
	decomposer := agent.Decomposer{Tasks: tasks, Comments: comments, Workspaces: workspaces}
	blocker := agent.Blocker{Tasks: tasks, Comments: comments, Dependencies: postgres.NewDependencyRepo(db)}
	jobs := postgres.NewAgentJobRepo(db)
	digest := agent.Digest{Tasks: tasks, Jobs: jobs, Workspaces: workspaces}
	return agent.New(agent.Deps{
		Tx:         db,
		Outbox:     postgres.NewOutboxRepo(db),
		Jobs:       jobs,
		Tasks:      tasks,
		Workspaces: workspaces,
		LLM:        client,
		Tools:      registry,
	}, agent.Config{
		Workers:     cfg.AgentWorkers,
		MaxTurns:    cfg.AgentMaxTurns,
		MaxAttempts: cfg.AgentMaxAttempts,
		Logger:      logger,
		Metrics:     metrics,

		PublicBaseURL:     cfg.PublicBaseURL,
		AppBaseURL:        cfg.AppBaseURL,
		OutboxMaxAttempts: cfg.OutboxMaxAttempts,
		Wake:              wake,
	}, triage, decomposer, blocker, digest, learning)
}

// AgentsRunning reports whether the agent runtime is part of this instance.
func (a *App) AgentsRunning() bool { return a.agents != nil }

// RunWorkers runs the relay, scheduler, cleanup, and, when AGENTS_ENABLED
// is true, the agent runtime, until ctx is cancelled.
func (a *App) RunWorkers(ctx context.Context) error {
	g, ctx := errgroup.WithContext(ctx)
	g.Go(func() error { return a.relay.Run(ctx) })
	g.Go(func() error { return a.scheduler.Run(ctx) })
	g.Go(func() error { return a.cleanup.Run(ctx) })
	g.Go(func() error { return a.runLive(ctx) })
	if a.agents != nil {
		g.Go(func() error { return a.agents.Run(ctx) })
	}
	return g.Wait()
}

// runLive passes the database's change notices to the event streams until
// ctx is cancelled, then ends every stream, so that a shutdown does not wait
// for them. After a lost connection it ends the open streams too: notices
// sent meanwhile are lost, and a client that connects again reads its data
// again.
func (a *App) runLive(ctx context.Context) error {
	err := a.listener.Run(ctx, a.liveConnected(), func(payload []byte) { a.liveNotice(ctx, payload) })
	a.hub.Close()
	return err
}

// liveConnected returns the listener's connected callback: each connection
// after the first ends the open streams, because notices were lost between.
func (a *App) liveConnected() func() {
	first := true
	return func() {
		if !first {
			a.hub.Reset(live.ReasonLagging)
		}
		first = false
	}
}

// liveNotice gives one database notice to the event streams.
func (a *App) liveNotice(ctx context.Context, payload []byte) {
	e, err := live.Parse(payload)
	if err != nil {
		a.logger.WarnContext(ctx, "live updates: a notice could not be read", "error", err)
		return
	}
	a.hub.Publish(e)
}

// Run serves HTTP on the configured port and runs the workers until ctx is
// cancelled, then shuts down: it stops accepting requests and lets in-flight
// requests and sends finish.
func (a *App) Run(ctx context.Context, version string) error {
	srv := &http.Server{
		Addr:              fmt.Sprintf(":%d", a.cfg.Port),
		Handler:           a.Handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	g, gctx := errgroup.WithContext(ctx)
	g.Go(func() error { return a.RunWorkers(gctx) })
	g.Go(func() error {
		a.logger.Info("taskify listening", "addr", srv.Addr, "version", version, "config", a.cfg.String())
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			return fmt.Errorf("http server: %w", err)
		}
		return nil
	})
	g.Go(func() error {
		<-gctx.Done()
		a.logger.Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	})
	return g.Wait()
}

// Close releases the database pool, unless it was passed to NewWithDB.
func (a *App) Close() {
	if !a.borrowedDB {
		a.db.Close()
	}
}
