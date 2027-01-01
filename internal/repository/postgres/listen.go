package postgres

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
)

// Listener receives the NOTIFY messages of one channel on a connection of
// its own, outside the pool, and connects again after a failure.
type Listener struct {
	db      *DB
	channel string
	// MaxBackoff bounds the wait between two connection attempts.
	MaxBackoff time.Duration
	// Logger records a lost connection. Nil discards it.
	Logger *slog.Logger
}

// NewListener returns a listener for channel on db's database.
func NewListener(db *DB, channel string) *Listener {
	return &Listener{db: db, channel: channel, MaxBackoff: 10 * time.Second}
}

// Run listens until ctx is cancelled. handle gets each payload, in the order
// PostgreSQL delivers them. connected is called each time LISTEN succeeds:
// notices sent while no connection listened are lost, so after the first
// call it tells the caller to make its clients read their data again. Both
// functions must not block.
func (l *Listener) Run(ctx context.Context, connected func(), handle func(payload []byte)) error {
	backoff := 100 * time.Millisecond
	for {
		err := l.listen(ctx, func() {
			backoff = 100 * time.Millisecond
			connected()
		}, handle)
		if ctx.Err() != nil {
			return nil
		}
		if err != nil && l.Logger != nil {
			l.Logger.WarnContext(ctx, "live updates: the database connection stopped; connecting again", "error", err, "retry_in", backoff)
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(backoff):
		}
		backoff = min(backoff*2, l.MaxBackoff)
	}
}

func (l *Listener) listen(ctx context.Context, connected func(), handle func([]byte)) error {
	conn, err := pgx.ConnectConfig(ctx, l.db.Pool.Config().ConnConfig.Copy())
	if err != nil {
		return fmt.Errorf("listen: connect: %w", err)
	}
	defer func() { _ = conn.Close(context.WithoutCancel(ctx)) }()
	if _, err := conn.Exec(ctx, "LISTEN "+pgx.Identifier{l.channel}.Sanitize()); err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	connected()
	for {
		n, err := conn.WaitForNotification(ctx)
		if err != nil {
			if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
				return nil
			}
			return fmt.Errorf("listen: wait: %w", err)
		}
		handle([]byte(n.Payload))
	}
}
