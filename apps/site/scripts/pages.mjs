// Writes the pages that are made from the app's own files, in every language the app has: one for each skill
// that comes with the app, the list of them, and the connectors page. The skills' words come from the SKILL.md
// files and the app's own translation tables, so a page cannot say more or less than the skill does. Needs
// `yarn build` in the repository first (it reads the built packages).
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { icon } from './icons.mjs'
import { LANGS, WORDS } from './site-words.mjs'

const SKILL_ICONS = {
	'shape-an-idea': 'idea',
	'ask-your-community': 'chatbubble',
	'plan-the-work': 'plan',
	'know-it-worked': 'chart',
	'small-budget': 'budget',
	'first-message': 'send',
	'do-we-qualify': 'check',
}
const CONNECTOR_ICONS = ['plug', 'search', 'book', 'users', 'chatbubble', 'file', 'cloud', 'globe']
const here = dirname(fileURLToPath(import.meta.url))
const site = join(here, '..')
const skillsFolder = join(site, '../desktop/src/skills')
const built = (path) => join(site, '../../packages', path)
if (!existsSync(built('core/dist/index.js')) || !existsSync(built('ui/dist/skillLocal.js'))) {
	console.error('Run `yarn build` in the repository root first: the pages read the built packages.')
	process.exit(1)
}
const { parseSkillFile, listOf } = await import(built('core/dist/index.js'))
const { localizeSkill } = await import(built('ui/dist/skillLocal.js'))
const { wordsFor } = await import(built('ui/dist/words/index.js'))

const esc = (text) =>
	String(text)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
const fill = (text, values = {}) =>
	text.replace(/\{(\w+)\}/g, (hole, name) => String(values[name] ?? hole))

/** Where a page lives: English at the top, the other languages in a folder of their own. */
const folderOf = (lang, ...parts) =>
	[...(lang === 'en' ? [] : [lang]), ...parts].filter(Boolean).join('/')
const depthOf = (path) => (path ? path.split('/').length : 0)

/** The page around a body: header, language links and footer, with links that work at any depth. */
function page({ lang, path, title, description, body, same }) {
	const L = WORDS[lang]
	const up = '../'.repeat(depthOf(path))
	const root = up
	const toLang = (code, rest) =>
		`${up}${folderOf(code, rest)}${folderOf(code, rest) ? '/' : ''}`.replace(/^$/, './')
	return `<!doctype html>
<html lang="${lang}">
	<head>
		<meta charset="UTF-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1.0" />
		<title>${esc(title)} · NGOmate</title>
		<meta name="description" content="${esc(description)}" />
		<meta property="og:title" content="${esc(title)} · NGOmate" />
		<meta property="og:description" content="${esc(description)}" />
		<meta property="og:type" content="website" />
		<meta property="og:image" content="https://ngomate.org/og-image.png" />
		<link rel="canonical" href="https://ngomate.org/${folderOf(lang, same)}${folderOf(lang, same) ? '/' : ''}" />
		<link rel="alternate" hreflang="x-default" href="https://ngomate.org/${folderOf('en', same)}${folderOf('en', same) ? '/' : ''}" />
${LANGS.map(({ code }) => `		<link rel="alternate" hreflang="${code}" href="https://ngomate.org/${folderOf(code, same)}${folderOf(code, same) ? '/' : ''}" />`).join('\n')}
		<link rel="icon" href="/favicon.ico" sizes="48x48" />
		<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
		<meta name="theme-color" content="#0f2a2e" />
		<link rel="stylesheet" href="/src/style.css" />
		<script type="module" src="/src/network.ts"></script>
	</head>
	<body>
		<header class="top">
			<a class="brand" href="${root}">
				<picture>
					<source srcset="/mark-dark.svg" media="(prefers-color-scheme: dark)" />
					<img src="/mark-light.svg" alt="" width="36" height="36" />
				</picture>
				NGOmate
				<span class="alpha">Alpha</span>
			</a>
			<nav class="nav" aria-label="NGOmate">
				<a href="${up}${folderOf(lang, 'skills')}/">${esc(L.skills)}</a>
				<a href="${up}${folderOf(lang, 'connectors')}/">${esc(L.connectors)}</a>
				<a href="https://github.com/welt-weit/ngomate">GitHub</a>
			</nav>
		</header>
		<main>
			<nav class="languages" aria-label="${esc(L.languageLabel)}">
${LANGS.map(({ code, label }) => (code === lang ? `				<strong lang="${code}">${label}</strong>` : `				<a lang="${code}" hreflang="${code}" href="${toLang(code, same)}">${label}</a>`)).join('\n')}
			</nav>
${body}
${lang === 'en' ? '' : `			<p class="muted note"><a href="https://github.com/welt-weit/ngomate/issues">${esc(L.unreviewed)}</a></p>`}
		</main>
		<footer>
			<p>
				NGOmate is open source under the
				<a href="https://github.com/welt-weit/ngomate/blob/development/LICENSE">MIT licence</a>.
				A project of <a href="https://actionnetwork.world">Action Network Worldwide</a> ·
				<a href="https://actionnetwork.world/imprint">Imprint</a> ·
				<a href="https://actionnetwork.world/privacy">Privacy</a>
			</p>
		</footer>
	</body>
</html>
`
}

const skills = readdirSync(skillsFolder, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.map((entry) => {
		const file = join(skillsFolder, entry.name, 'SKILL.md')
		return { id: entry.name, file, skill: parseSkillFile(readFileSync(file, 'utf8')) }
	})

// Rebuilt from nothing each time, so a skill that is gone leaves no page behind.
for (const { code } of LANGS) {
	for (const part of ['skills', 'connectors'])
		rmSync(join(site, folderOf(code, part)), { recursive: true, force: true })
}
rmSync(join(site, 'public/skills'), { recursive: true, force: true })

/** What a step does, in the person's language: the template for its kind, with the skill's own words in. */
function stepLine(step, L, t) {
	const f = Object.fromEntries(
		Object.entries(step.fields).map(([key, value]) => [
			key,
			['ask', 'say', 'file', 'next'].includes(key) ? t(value) : value,
		]),
	)
	const options = listOf(step.fields.options).map(t).join(', ')
	switch (step.kind) {
		case 'pick':
			return fill(step.fields.over ? L.step.pickEach : L.step.pick, { ask: f.ask, options })
		case 'rows':
			return fill(L.step.rows, {
				columns: listOf(step.fields.columns)
					.map((c) => t(c.replace(/^./, (x) => x.toUpperCase())))
					.join(', '),
			})
		case 'keep':
			return fill(f.next ? L.step.keepNext : L.step.keep, f)
		default:
			return fill(L.step[step.kind] ?? '', f)
	}
}

function cautions(skill, L) {
	const kinds = new Set(skill.steps.map((step) => step.kind))
	return [
		skill.tools !== 'none' &&
			fill(L.caution.tools, { tools: skill.tools === 'all' ? '*' : skill.tools.join(', ') }),
		kinds.has('fetch') && L.caution.fetch,
		(kinds.has('find') || kinds.has('write')) && L.caution.model,
		skill.reads.length > 0 && fill(L.caution.reads, { notes: skill.reads.join(', ') }),
		skill.leaves && fill(L.caution.leaves, { note: skill.leaves }),
	].filter(Boolean)
}

const write = (path, html) => {
	mkdirSync(join(site, path), { recursive: true })
	writeFileSync(join(site, path, 'index.html'), html)
}

for (const { code: lang } of LANGS) {
	const L = WORDS[lang]
	const t = lang === 'en' ? (text) => text : wordsFor(lang)
	const local = skills
		.map(({ id, file, skill }) => ({
			id,
			file,
			skill: lang === 'en' ? skill : localizeSkill(skill, t),
			english: skill,
		}))
		.sort((a, b) => a.skill.title.localeCompare(b.skill.title, lang))

	for (const { id, file, skill, english } of local) {
		// The skill file is only copied once, in English, so every language links to that one copy.
		const fileLink = `${'../'.repeat(depthOf(folderOf(lang, 'skills', id)))}skills/${id}/SKILL.md`
		const keep = skill.steps.find((step) => step.kind === 'keep')
		const asked = skill.steps.filter((step) => ['ask', 'pick', 'rows', 'read'].includes(step.kind))
		const body = `			<section class="hero skill">
				<p class="muted"><a href="../">${esc(L.allSkills)}</a></p>
				<h1>${esc(skill.title)}</h1>
				<p class="lead">${esc(skill.description)}</p>
				<div class="actions">
					<a class="button" href="https://github.com/welt-weit/ngomate/releases/latest">${esc(L.getApp)}</a>
					<a class="button secondary" href="${fileLink}" download>${esc(L.download)}</a>
				</div>
			</section>
			<section>
				<h2>${esc(L.asks)}</h2>
				<ol class="steps">
${asked.map((step) => `					<li>${esc(step.fields.ask)}</li>`).join('\n')}
				</ol>
				${keep ? `<p>${esc(fill(keep.fields.next ? L.atEndNext : L.atEnd, { file: keep.fields.file, next: keep.fields.next }))}</p>` : ''}
			</section>
			<section>
				<h2>${esc(L.steps)}</h2>
				<ol class="steps">
${skill.steps.map((step) => `					<li>${esc(stepLine(step, L, t))}</li>`).join('\n')}
				</ol>
			</section>
			<section>
				<h2>${esc(L.know)}</h2>
				<ul class="checks">
${[...cautions(english, L), L.draft].map((line) => `					<li>${esc(line)}</li>`).join('\n')}
				</ul>
			</section>
			<section>
				<h2>${esc(L.share)}</h2>
				<p>${esc(L.shareText).replace('Agent Skills', '<a href="https://agentskills.io">Agent Skills</a>').replace('Agent-Skills', '<a href="https://agentskills.io">Agent-Skills</a>')}</p>
				<p><a href="${fileLink}" download>${esc(id)}/SKILL.md</a> · <a href="https://github.com/welt-weit/ngomate/blob/development/apps/desktop/src/skills/${esc(id)}/SKILL.md">${esc(L.onGithub)}</a></p>
			</section>`
		const path = folderOf(lang, 'skills', id)
		write(
			path,
			page({
				lang,
				path,
				title: skill.title,
				description: skill.description,
				body,
				same: `skills/${id}`,
			}),
		)
		if (lang === 'en') {
			mkdirSync(join(site, 'public/skills', id), { recursive: true })
			copyFileSync(file, join(site, 'public/skills', id, 'SKILL.md'))
		}
	}

	const list = `			<section class="hero skill">
				<h1>${esc(L.listTitle)}</h1>
				<p class="lead">${esc(fill(L.listLead, { count: skills.length }))}</p>
			</section>
			<section>
				<ul class="features">
${local
	.map(
		({ id, skill }) => `					<li>
						${icon(SKILL_ICONS[id] ?? 'steps')}
						<h2><a href="${esc(id)}/">${esc(skill.title)}</a></h2>
						<p>${esc(skill.description)}</p>
					</li>`,
	)
	.join('\n')}
				</ul>
			</section>
			<section>
				<h2>${esc(L.yours)}</h2>
				<p>${esc(L.yoursText)}</p>
				<p>${esc(L.languagesText)}</p>
			</section>`
	const listPath = folderOf(lang, 'skills')
	write(
		listPath,
		page({
			lang,
			path: listPath,
			title: L.skills,
			description: L.listDescription,
			body: list,
			same: 'skills',
		}),
	)

	const C = L.conn
	const item = ([name, text], at) => `					<li>
						${icon(CONNECTOR_ICONS[at] ?? 'plug')}
						<h2>${esc(name)}</h2>
						<p>${esc(text)}</p>
					</li>`
	const connectors = `			<section class="hero skill">
				<h1>${esc(C.title)}</h1>
				<p class="lead">${esc(C.lead)}</p>
			</section>
			<section>
				<h2>${esc(C.today)}</h2>
				<ul class="features">
${C.todayItems.map((x, at) => item(x, at)).join('\n')}
				</ul>
			</section>
			<section>
				<h2>${esc(C.planned)}</h2>
				<p>${esc(C.plannedText)}</p>
				<ul class="features">
${C.plannedItems.map((x, at) => item(x, at + C.todayItems.length)).join('\n')}
				</ul>
				<p>${esc(C.tell)} <a href="https://github.com/welt-weit/ngomate/issues">${esc(C.issue)}</a>.</p>
			</section>`
	const connPath = folderOf(lang, 'connectors')
	write(
		connPath,
		page({
			lang,
			path: connPath,
			title: C.title,
			description: C.description,
			body: connectors,
			same: 'connectors',
		}),
	)
}
console.log(
	`${skills.length} skills in ${LANGS.length} languages, ${skills.length * LANGS.length + LANGS.length * 2} pages written`,
)
