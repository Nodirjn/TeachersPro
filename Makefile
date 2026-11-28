# Shortcuts for local development. Run `make help` to list them.
.PHONY: help setup db migrate content api web test lint format demo demo-seed

help:  ## Show this help
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

setup:  ## Install backend and Mini App dependencies
	cd backend && uv sync
	cd webapp && npm install

db:  ## Start local PostgreSQL in Docker
	docker compose -f docker-compose.dev.yml up -d

migrate:  ## Apply database migrations
	cd backend && uv run alembic upgrade head

content:  ## Load course content from content/courses
	cd backend && uv run python -m app.cli content load ../content/courses

api:  ## Run the API + bot (polling) with auto-reload
	cd backend && uv run uvicorn app.main:app --reload --port 8000

web:  ## Run the Mini App dev server
	cd webapp && npm run dev

test:  ## Run all tests and type checks
	cd backend && uv run pytest -q && uv run mypy app
	cd webapp && npm run build

lint:  ## Lint everything
	cd backend && uv run ruff check . && uv run ruff format --check .
	cd webapp && npm run lint && npm run format:check

format:  ## Auto-format everything
	cd backend && uv run ruff check --fix . && uv run ruff format .
	cd webapp && npm run format

demo-seed:  ## Local demo: fresh SQLite database with 4 schools (no Docker, no bots)
	cd backend && set -a && . ./.env.demo && set +a && uv run python -m app.cli demo seed

demo: demo-seed  ## Local demo: API + Mini App; then open http://localhost:5173/demo
	@echo "\n  Open http://localhost:5173/demo  (Ctrl+C stops both)\n"
	trap 'kill 0' INT TERM EXIT; \
	(cd backend && set -a && . ./.env.demo && set +a && uv run uvicorn app.main:app --port 8000) & \
	cd webapp && npm run dev
