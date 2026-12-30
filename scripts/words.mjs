// The interface's words, kept as gettext files that translators open in Poedit, Weblate or any text editor.
//
//   yarn words:new <code>    start a language: every sentence, not translated yet
//   yarn words:extract       find the sentences in the code, and add the new ones to the template and each language
//   yarn words:build         turn the language files into the table the app reads
//   yarn words:check         look for what is missing, what is wrong, and a table that is out of date
//
// A sentence is its own key: the English text in the code is the `msgid`. A translation that has not yet
// been read by a native speaker carries the `fuzzy` flag; the app uses it all the same.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const LOCALES = join(root, 'packages/ui/locales')
export const SOURCE = join(root, 'packages/ui/src')
export const GENERATED = join(SOURCE, 'words/generated.ts')
const TEMPLATE = join(LOCALES, 'template.pot')

const PLURALS = {
	default: 'nplurals=2; plural=(n != 1);',
	fr: 'nplurals=2; plural=(n > 1);',
	pt: 'nplurals=2; plural=(n != 1);',
}

const unescapeText = (text) =>
	text.replace(/\\(["\\nrt])/g, (_, c) =>
		c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c,
	)
const escapeText = (text) =>
	text
		.replace(/\\/g, '\\\\')
		.replace(/"/g, '\\"')
		.replace(/\n/g, '\\n')
		.replace(/\r/g, '\\r')
		.replace(/\t/g, '\\t')
/** Where a context and a sentence meet in the key: the same character gettext uses. */
export const CONTEXT = '\u0004'
export const keyOf = (entry) =>
	entry.msgctxt ? `${entry.msgctxt}${CONTEXT}${entry.msgid}` : entry.msgid
const entryOf = (key) => {
	const at = key.indexOf(CONTEXT)
	return at < 0 ? { msgid: key } : { msgctxt: key.slice(0, at), msgid: key.slice(at + 1) }
}
const shown = (key) => key.replace(CONTEXT, ' / ')
const quote = (text) => `"${escapeText(text)}"`

/** A .po file as entries, in order. The header is the entry with an empty msgid. */
export function parsePo(text) {
	const entries = []
	let current = null
	let field = null
	const push = () => {
		if (current && (current.msgid !== undefined || current.msgstr !== undefined))
			entries.push(current)
		current = null
		field = null
	}
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim()
		if (!line) {
			push()
			continue
		}
		current ??= {
			msgctxt: undefined,
			msgid: undefined,
			msgstr: undefined,
			flags: [],
			references: [],
			notes: [],
		}
		if (line.startsWith('#,'))
			current.flags.push(
				...line
					.slice(2)
					.split(',')
					.map((flag) => flag.trim())
					.filter(Boolean),
			)
		else if (line.startsWith('#:')) current.references.push(line.slice(2).trim())
		else if (line.startsWith('#.')) current.notes.push(line.slice(2).trim())
		else if (line.startsWith('#')) continue
		else if (line.startsWith('msgctxt ')) {
			if (current.msgid !== undefined) {
				// A new entry that follows without a blank line.
				push()
				current = {
					msgctxt: undefined,
					msgid: undefined,
					msgstr: undefined,
					flags: [],
					references: [],
					notes: [],
				}
			}
			field = 'msgctxt'
			current.msgctxt = unescapeText(line.slice(8).trim().replace(/^"|"$/g, ''))
		} else if (line.startsWith('msgid ')) {
			if (current.msgid !== undefined) {
				// A new entry that follows without a blank line.
				push()
				current = {
					msgctxt: undefined,
					msgid: undefined,
					msgstr: undefined,
					flags: [],
					references: [],
					notes: [],
				}
			}
			field = 'msgid'
			current.msgid = unescapeText(line.slice(6).trim().replace(/^"|"$/g, ''))
		} else if (line.startsWith('msgid_plural') || line.startsWith('msgstr[')) {
			throw new Error(
				'A plural form (msgid_plural, msgstr[n]) is not used here: write one sentence for one and another for many, such as "{count} tool" and "{count} tools".',
			)
		} else if (line.startsWith('msgstr ')) {
			field = 'msgstr'
			current.msgstr = unescapeText(line.slice(7).trim().replace(/^"|"$/g, ''))
		} else if (line.startsWith('"') && field) {
			current[field] += unescapeText(line.replace(/^"|"$/g, ''))
		}
	}
	push()
	return entries.filter((entry) => entry.msgid !== undefined)
}

const HEADER_TEXT = (code, name, direction) =>
	[
		'Project-Id-Version: NGOmate',
		code ? `Language: ${code}` : '',
		name ? `X-Native-Name: ${name}` : '',
		direction === 'rtl' ? 'X-Direction: rtl' : '',
		'MIME-Version: 1.0',
		'Content-Type: text/plain; charset=UTF-8',
		'Content-Transfer-Encoding: 8bit',
		`Plural-Forms: ${PLURALS[code] ?? PLURALS.default}`,
	]
		.filter(Boolean)
		.map((line) => `${line}\n`)
		.join('')

/** Entries as a .po file. Keeps the header of an existing file when given one. */
export function writePo(entries, code, header, name, direction) {
	const out = [
		`# NGOmate interface words${code ? `, ${code}` : ''}.`,
		'# Translate each msgstr. Keep every {placeholder} exactly as written.',
		'# "fuzzy" means a native speaker has not read the line yet: clear it when you have.',
		'msgid ""',
		`msgstr ${quote(header ?? HEADER_TEXT(code, name, direction))}`,
		'',
	]
	for (const entry of entries) {
		for (const note of entry.notes ?? []) out.push(`#. ${note}`)
		for (const reference of entry.references ?? []) out.push(`#: ${reference}`)
		if (entry.flags?.length) out.push(`#, ${entry.flags.join(', ')}`)
		if (entry.msgctxt) out.push(`msgctxt ${quote(entry.msgctxt)}`)
		out.push(`msgid ${quote(entry.msgid)}`, `msgstr ${quote(entry.msgstr ?? '')}`, '')
	}
	return out.join('\n')
}

const without = (entries) => entries.filter((entry) => entry.msgid !== '')
const headerOf = (entries) => entries.find((entry) => entry.msgid === '')?.msgstr

export function readLanguage(code) {
	return parsePo(readFileSync(join(LOCALES, `${code}.po`), 'utf8'))
}

export function languageCodes() {
	return readdirSync(LOCALES)
		.filter((name) => name.endsWith('.po'))
		.map((name) => name.slice(0, -3))
		.sort()
}

const withContext = /\binContext\(\s*'([^'\n]*)'\s*,\s*'((?:[^'\\\n]|\\.)*)'/g

/** Every sentence the code asks to have translated, with the files that ask. */
export function sentencesInCode() {
	const found = new Map()
	const walk = (dir) => {
		for (const name of readdirSync(dir)) {
			const path = join(dir, name)
			if (statSync(path).isDirectory()) {
				if (name !== 'words') walk(path)
			} else if (/\.(ts|tsx)$/.test(name)) {
				const code = readFileSync(path, 'utf8')
				const calls =
					/\b(?:ui|welcome)\(\s*(?:\n\s*)?('((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g
				const note = (text, context) => {
					if (!text.trim()) return
					const key = context ? `${context}${CONTEXT}${text}` : text
					const files = found.get(key) ?? new Set()
					files.add(relative(SOURCE, path))
					found.set(key, files)
				}
				const plain = (text) => text.replace(/\\([\\'"n])/g, (_, c) => (c === 'n' ? '\n' : c))
				for (const match of code.matchAll(calls)) note(plain(match[2] ?? match[3]), '')
				for (const match of code.matchAll(withContext)) note(plain(match[2]), match[1])
			}
		}
	}
	walk(SOURCE)
	// The words core writes into tables and schedules are listed once in TABLE_WORDS.
	const listed = readFileSync(join(root, 'packages/core/src/tableWords.ts'), 'utf8')
	const list = /export const TABLE_WORDS = \[([\s\S]*?)\n\]/.exec(listed)?.[1] ?? ''
	for (const match of list.matchAll(/^\s*'((?:[^'\\\n]|\\.)*)'/gm)) {
		const files = found.get(match[1]) ?? new Set()
		files.add('../../core/src/tableWords.ts')
		found.set(match[1], files)
	}
	return found
}

/** The template: every sentence any language has, and every one the code asks for. */
export function extract() {
	const template = existsSync(TEMPLATE) ? without(parsePo(readFileSync(TEMPLATE, 'utf8'))) : []
	const order = template.map(keyOf)
	const known = new Set(order)
	const inCode = sentencesInCode()
	const files = languageCodes().map((code) => [code, readLanguage(code)])
	for (const [, entries] of files)
		for (const entry of without(entries))
			if (!known.has(keyOf(entry))) {
				known.add(keyOf(entry))
				order.push(keyOf(entry))
			}
	for (const sentence of inCode.keys())
		if (!known.has(sentence)) {
			known.add(sentence)
			order.push(sentence)
		}
	const where = (sentence) => [...(inCode.get(sentence) ?? [])].sort()
	const made = order.map((key) => ({ ...entryOf(key), msgstr: '', references: where(key) }))
	writeFileSync(TEMPLATE, writePo(made, ''))
	let added = 0
	for (const [code, entries] of files) {
		const have = new Map(without(entries).map((entry) => [keyOf(entry), entry]))
		const merged = order.map((key) => {
			const old = have.get(key)
			if (!old) added++
			return {
				...entryOf(key),
				msgstr: old?.msgstr ?? '',
				flags: old?.flags ?? [],
				references: where(key),
				notes: old?.notes ?? [],
			}
		})
		writeFileSync(join(LOCALES, `${code}.po`), writePo(merged, code, headerOf(entries)))
	}
	return { sentences: order.length, languages: files.length, added }
}

/** A new language: every sentence, to be translated. */
export function newLanguage(code, name, direction) {
	if (!name) throw new Error('Say the language in its own words: yarn words:new sw Kiswahili')
	if (!/^[a-z]{2,3}(-[A-Za-z0-9]+)?$/.test(code))
		throw new Error(`"${code}" is not a language code, such as sw or pt-BR.`)
	const path = join(LOCALES, `${code}.po`)
	if (existsSync(path)) throw new Error(`${code}.po is there already.`)
	const template = without(parsePo(readFileSync(TEMPLATE, 'utf8')))
	writeFileSync(
		path,
		writePo(
			template.map((entry) => ({ ...entry, msgstr: '' })),
			code,
			undefined,
			name,
			direction,
		),
	)
	return template.length
}

/** What the app reads: each language's sentences that have a translation. */
export function tables() {
	const out = {}
	for (const code of languageCodes()) {
		out[code] = {}
		for (const entry of without(readLanguage(code)))
			if (entry.msgstr) out[code][keyOf(entry)] = entry.msgstr
	}
	return out
}

/** Each language's own name, and which way it is written, from its header. */
export function languageList() {
	return languageCodes().map((code) => {
		const header = headerOf(readLanguage(code)) ?? ''
		const name = /^X-Native-Name: (.+)$/m.exec(header)?.[1] ?? code
		const rtl = /^X-Direction: rtl$/m.test(header)
		return { code, label: name, ...(rtl ? { dir: 'rtl' } : {}) }
	})
}

/** The table as the project's formatter writes it, so a format pass over the repo never changes it. */
function formatted(text) {
	return execFileSync(
		join(root, 'node_modules/.bin/biome'),
		['format', '--stdin-file-path=generated.ts'],
		{
			input: text,
			encoding: 'utf8',
			cwd: root,
		},
	)
}

export function generatedText() {
	const lines = [
		'// Generated by `yarn words:build` from packages/ui/locales/*.po. Edit those files, not this one.',
		'',
		'export const GENERATED: Record<string, Record<string, string>> = {',
	]
	for (const [code, table] of Object.entries(tables())) {
		lines.push(`\t${JSON.stringify(code)}: {`)
		for (const [sentence, words] of Object.entries(table))
			lines.push(`\t\t${JSON.stringify(sentence)}: ${JSON.stringify(words)},`)
		lines.push('\t},')
	}
	lines.push('}', '')
	lines.push('/** Each language in its own words, for the list to choose from. */')
	lines.push("export const LANGUAGES: { code: string; label: string; dir?: 'rtl' }[] = [")
	for (const language of languageList()) lines.push(`\t${JSON.stringify(language)},`)
	lines.push(']', '')
	return formatted(lines.join('\n'))
}

export function build() {
	writeFileSync(GENERATED, generatedText())
	return Object.keys(tables())
}

const holes = (text) =>
	[...text.matchAll(/\{\w+\}/g)]
		.map((match) => match[0])
		.sort()
		.join(' ')

/** Problems stop the check; notes only tell. */
export function check() {
	const problems = []
	const notes = []
	const template = without(parsePo(readFileSync(TEMPLATE, 'utf8')))
	const asked = new Set(template.map(keyOf))
	const inCode = sentencesInCode()
	const unseen = [...asked].filter((key) => !inCode.has(key)).length
	if (unseen)
		notes.push(
			`${unseen} of ${asked.size} sentences are not named in the code (they are read from tables or variables, or no longer used). Look through them when you rename an English sentence.`,
		)
	for (const sentence of inCode.keys())
		if (!asked.has(sentence))
			problems.push(
				`In the code but not in the template (run yarn words:extract): ${shown(sentence)}`,
			)
	const twice = (keys) => keys.filter((key, at) => keys.indexOf(key) !== at)
	for (const key of twice(template.map(keyOf)))
		problems.push(`template: written twice: ${shown(key)}`)
	for (const code of languageCodes()) {
		const entries = without(readLanguage(code))
		for (const key of twice(entries.map(keyOf)))
			problems.push(`${code}: written twice, keep one: ${shown(key)}`)
		const header = headerOf(readLanguage(code)) ?? ''
		if (!/^X-Native-Name: .+$/m.test(header))
			problems.push(
				`${code}: the header has no X-Native-Name line, so the list would show "${code}".`,
			)
		const have = new Set(entries.map(keyOf))
		let translated = 0
		let fuzzy = 0
		for (const entry of entries) {
			if (!asked.has(keyOf(entry)))
				problems.push(
					`${code}: not in the template (run yarn words:extract): ${shown(keyOf(entry))}`,
				)
			if (entry.msgstr) {
				if (asked.has(keyOf(entry))) translated++
				if (entry.flags.includes('fuzzy')) fuzzy++
				if (holes(entry.msgid) !== holes(entry.msgstr))
					problems.push(`${code}: placeholders differ.\n    ${entry.msgid}\n    ${entry.msgstr}`)
			}
		}
		for (const sentence of asked)
			if (!have.has(sentence)) {
				problems.push(`${code}: missing, run yarn words:extract: ${shown(sentence)}`)
			}
		notes.push(
			`${code}: ${translated} of ${asked.size} translated, ${fuzzy} not yet read by a native speaker`,
		)
	}
	if (!existsSync(GENERATED) || readFileSync(GENERATED, 'utf8') !== generatedText())
		problems.push('The table the app reads is out of date: run yarn words:build.')
	return { problems, notes }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [command, argument, nativeName, direction] = process.argv.slice(2)
	try {
		if (command === 'new') {
			if (!argument) throw new Error('Say which language: yarn words:new sw Kiswahili')
			const count = newLanguage(argument, nativeName, direction)
			console.log(
				`Made locales/${argument}.po with ${count} sentences to translate. Open it in Poedit.`,
			)
			console.log('Then: yarn words:build')
		} else if (command === 'extract') {
			const result = extract()
			console.log(
				`${result.sentences} sentences in ${result.languages} languages; ${result.added} new blanks added.`,
			)
		} else if (command === 'build') {
			console.log(`Built the table for: ${build().join(', ')}`)
		} else if (command === 'check') {
			const { problems, notes } = check()
			for (const note of notes) console.log(note)
			for (const problem of problems) console.error(`✗ ${problem}`)
			if (problems.length) process.exit(1)
			console.log('All good.')
		} else {
			console.error(
				'yarn words:new <code> <name in that language> [rtl] | words:extract | words:build | words:check',
			)
			process.exit(1)
		}
	} catch (err) {
		console.error(err instanceof Error ? err.message : String(err))
		process.exit(1)
	}
}
