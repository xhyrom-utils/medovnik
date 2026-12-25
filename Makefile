SHELL := /bin/bash
.DEFAULT_GOAL := help

.PHONY: help install dev test test-www test-mod typecheck build build-www build-mod art db-migrate clean

help: ## Show available targets
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Install workspace dependencies from the lockfile
	npm ci

dev: ## Run the local Cloudflare Worker site (wrangler dev on :8787)
	npm run dev

test: test-www test-mod ## Run www and mod test suites

test-www: ## Run www typecheck + Vitest suite
	npm run typecheck
	npm run test:www

test-mod: ## Run mod JUnit suite
	cd mod && ./gradlew test --console=plain

typecheck: ## Typecheck the Worker/www TypeScript
	npm run typecheck

build: build-www build-mod ## Dry-run www bundle + build mod jar

build-www: ## Wrangler deploy --dry-run
	npm run build:www

build-mod: ## Build mod jar (runs tests)
	cd mod && ./gradlew build --console=plain

art: ## Regenerate the pixel-art SVGs
	npm run art

db-migrate: ## Apply D1 migrations locally
	npm run db:migrate:local

clean: ## Remove local build/test artifacts (keeps node_modules)
	rm -rf www/dist www/.wrangler mod/build
