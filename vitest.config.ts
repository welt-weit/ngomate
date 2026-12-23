import { defineConfig } from 'vitest/config'

// Several suites drive the whole app in a fake browser. On a busy computer a screen can take longer than
// the defaults to appear, which is a slow run, not a broken one.
export default defineConfig({
	test: {
		exclude: ['**/node_modules/**', '**/dist/**', '**/storybook-static/**'],
		testTimeout: 20_000,
		hookTimeout: 20_000,
		setupFiles: ['./packages/ui/test/setup.ts'],
	},
})
