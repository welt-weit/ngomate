# Shortcuts for the yarn and cargo commands.

# Outside the checkout, so a build survives a fresh clone and does not fill the folder. Override to taste.
CARGO_TARGET_DIR ?= $(HOME)/.cache/ngomate-target
export CARGO_TARGET_DIR

.DEFAULT_GOAL := help
.PHONY: help install desktop storybook check

help: ## List the commands
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-10s %s\n", $$1, $$2}'

install: ## Install dependencies
	yarn install

# The app loads the built packages, not their sources, so build first.
desktop: ## Build the packages and start the desktop app
	yarn build
	yarn desktop

storybook: ## Show every screen at http://localhost:6006, with made-up data
	yarn storybook

check: ## Lint, typecheck and all tests
	yarn lint
	yarn typecheck
	yarn test
	cd packages/tauri && cargo test
