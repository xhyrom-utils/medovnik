SHELL := /bin/bash
.DEFAULT_GOAL := help

.PHONY: help install dev test test-site test-mod typecheck build build-site build-mod art db-migrate clean

help: ## Show available targets
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Install workspace dependencies from the lockfile
	npm ci

dev: ## Run the local Cloudflare Worker site (wrangler dev on :8787)
	npm run dev

test: test-site test-mod ## Run site and mod test suites

test-site: ## Run site typecheck + Vitest suite
	npm run typecheck
	npm run test:site

test-mod: ## Run mod JUnit suite
	cd mod && ./gradlew test --console=plain

typecheck: ## Typecheck the Worker/site TypeScript
	npm run typecheck

build: build-site build-mod ## Dry-run site bundle + build mod jar

build-site: ## Wrangler deploy --dry-run
	npm run build:site

build-mod: ## Build mod jar (runs tests)
	cd mod && ./gradlew build --console=plain

art: ## Regenerate the pixel-art SVGs
	npm run art

db-migrate: ## Apply D1 migrations locally
	npm run db:migrate:local

clean: ## Remove local build/test artifacts (keeps node_modules)
	rm -rf site/dist site/.wrangler mod/build
