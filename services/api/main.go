package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	dsn := os.Getenv("SHOPPING_DATABASE_URL")
	if dsn == "" {
		return errors.New("SHOPPING_DATABASE_URL is required")
	}
	address := os.Getenv("SHOPPING_API_ADDR")
	if address == "" {
		address = "127.0.0.1:8080"
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return errors.New("invalid database configuration")
	}
	defer db.Close()
	ping, stopPing := context.WithTimeout(ctx, 5*time.Second)
	defer stopPing()
	if err := db.Ping(ping); err != nil {
		return errors.New("database connection failed")
	}
	server := &http.Server{
		Addr: address, Handler: newHandler(db),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second,
		WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second,
	}
	done := make(chan error, 1)
	go func() { done <- server.ListenAndServe() }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		shutdown, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		return server.Shutdown(shutdown)
	}
}
