import { readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))

/** Every page: the home page and the ones `scripts/pages.mjs` wrote (skills and connectors, in each language). */
function pages(folder = here, found: string[] = []): string[] {
	for (const name of readdirSync(folder)) {
		if (['node_modules', 'dist', 'public', 'src', 'scripts'].includes(name)) continue
		const path = join(folder, name)
		if (statSync(path).isDirectory()) pages(path, found)
		else if (name === 'index.html') found.push(path)
	}
	return found
}

// Relative links, so the page works both at ngomate.org and under the repository's GitHub Pages address.
export default defineConfig({
	base: './',
	build: {
		rollupOptions: {
			input: Object.fromEntries(
				pages().map((path) => [
					path.slice(here.length + 1).replace(/\/?index\.html$/, '') || 'index',
					resolve(path),
				]),
			),
		},
	},
})
