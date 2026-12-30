import { describe, expect, it } from 'vitest'
import { readPack } from '../src/packs.js'

const SKILL = (name: string) =>
	`---\nname: ${name}\ndescription: "Say it simply."\nmetadata:\n  title: "Say it simply"\n---\nWrite it in everyday words.\n`

const PACK = `---
name: field-basics
description: "Three small helpers for field work."
license: "CC0-1.0"
metadata:
  title: "Field basics"
  author: "Amina Juma"
  version: "1.0"
  lang: "sw"
---
For people who write reports in the field.
`

const folder = (extra: { path: string; text: string }[] = []) => [
	{ path: 'field-basics/PACK.md', text: PACK },
	{ path: 'field-basics/skills/say-it/SKILL.md', text: SKILL('say-it') },
	...extra,
]

describe('a pack of skills', () => {
	it('is read with its manifest and its skills, the folder name first or not', () => {
		const pack = readPack(folder())
		expect(pack.manifest).toMatchObject({
			id: 'field-basics',
			title: 'Field basics',
			author: 'Amina Juma',
			license: 'CC0-1.0',
			lang: 'sw',
			notes: 'For people who write reports in the field.',
		})
		expect(pack.skills.map((each) => each.skill.id)).toEqual(['say-it'])
		expect(pack.skills[0]?.text).toBe(SKILL('say-it'))
		const bare = readPack(
			folder().map((file) => ({ ...file, path: file.path.split('/').slice(1).join('/') })),
		)
		expect(bare.skills).toHaveLength(1)
	})

	it('leaves other files out: a pack is its manifest and its skills', () => {
		const pack = readPack(folder([{ path: 'field-basics/notes.txt', text: 'hello' }]))
		expect(pack.skills).toHaveLength(1)
	})

	it('is refused, with a reason a person can read, when it is not what it says', () => {
		expect(() => readPack([{ path: 'x/skills/a/SKILL.md', text: SKILL('a') }])).toThrow(/PACK\.md/)
		expect(() => readPack([{ path: 'PACK.md', text: PACK }])).toThrow(/no skills/)
		expect(() =>
			readPack(folder([{ path: 'field-basics/skills/other/SKILL.md', text: SKILL('say-it') }])),
		).toThrow(/other is named say-it/)
		expect(() =>
			readPack(folder([{ path: 'field-basics/skills/bad/SKILL.md', text: 'no header' }])),
		).toThrow(/^bad:/)
		expect(() =>
			readPack(
				folder().map((f) => ({
					...f,
					text: f.text.replace('name: field-basics', 'name: Field Basics'),
				})),
			),
		).toThrow(/needs a name/)
	})

	it('is refused whole when it holds more than skills, so nothing is half read', () => {
		expect(() =>
			readPack(folder([{ path: 'field-basics/connectors/kobo.md', text: 'server: example.org' }])),
		).toThrow(/skills only.*connectors/)
	})

	it('is refused when it is too big or has too many skills', () => {
		expect(() =>
			readPack(folder([{ path: 'field-basics/big.txt', text: 'x'.repeat(1_000_001) }])),
		).toThrow(/too big/)
		const many = Array.from({ length: 31 }, (_, at) => ({
			path: `field-basics/skills/s-${at}/SKILL.md`,
			text: SKILL(`s-${at}`),
		}))
		expect(() => readPack([{ path: 'field-basics/PACK.md', text: PACK }, ...many])).toThrow(
			/too many/,
		)
	})
})
