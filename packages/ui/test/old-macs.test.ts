import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

// Safari before 16.4, which an older Mac may still have, cannot read a pattern that looks behind.
// One such pattern anywhere in the app's code leaves the whole window blank.
const LOOKS_BEHIND = /\(\?<[=!]/

const sources = (folder: string) =>
	readdirSync(new URL(folder, import.meta.url), { recursive: true, encoding: 'utf8' })
		.filter((name) => /\.tsx?$/.test(name))
		.map((name) => new URL(`${folder}${name}`, import.meta.url))

describe('older Macs', () => {
	it('can read every pattern in the app', () => {
		const files = ['../src/', '../../core/src/', '../../tauri/src/'].flatMap(sources)
		expect(files.length).toBeGreaterThan(40)
		const bad = files.filter((file) => LOOKS_BEHIND.test(readFileSync(file, 'utf8')))
		expect(bad.map((file) => file.pathname)).toEqual([])
	})

	it('can read the email pattern of the Markdown library, which is patched for this', () => {
		const require = createRequire(import.meta.url)
		const gfm = createRequire(require.resolve('remark-gfm'))
		const mdast = createRequire(gfm.resolve('mdast-util-gfm'))
		const file = mdast.resolve('mdast-util-gfm-autolink-literal')
		const code = readFileSync(file.replace(/index\.js$/, 'lib/index.js'), 'utf8')
		expect(code).toContain('findEmail')
		expect(LOOKS_BEHIND.test(code)).toBe(false)
	})
})
