import { describe, expect, it } from 'vitest'
import { answerTable } from '../src/linkAnswers.js'
import { findMarkdownTable } from '../src/markdownTables.js'
import { retryableRows } from '../src/tableRetry.js'
import { type Say, sayEnglish } from '../src/tableWords.js'

const french: Record<string, string> = {
	Link: 'Lien',
	Answer: 'Réponse',
	'Source quote': 'Citation de la source',
	Result: 'Résultat',
	Failed: 'Échec',
	'The site answered with an error ({code}).': 'Le site a répondu par une erreur ({code}).',
	'Add a column: {question}': 'Ajouter une colonne : {question}',
	'No answer': 'Pas de réponse',
}
const say: Say = (english, values) => sayEnglish(french[english] ?? english, values)

describe('tables in another language', () => {
	const table = () =>
		findMarkdownTable(
			answerTable(
				[
					{
						url: 'https://example.org/a',
						status: 'failed',
						why: 'The site answered with an error (503).',
					},
				],
				0,
				say,
			),
		)

	it('are written in it, with the reason too', () => {
		expect(table()?.columns).toEqual(['Lien', 'Réponse', 'Citation de la source', 'Résultat'])
		expect(table()?.rows[0]?.[3]).toBe('Échec: Le site a répondu par une erreur (503).')
	})

	it('can be run again, also after the language changed back', () => {
		const written = table()
		if (!written) throw new Error('no table')
		expect(retryableRows(written, 'https://example.org/a', [say])?.rows).toEqual([0])
		expect(retryableRows(written, 'https://example.org/a')).toBeNull()
		const column = { columns: ['Lien', 'Date ?'], rows: [['x', 'Pas de réponse']] }
		expect(retryableRows(column, 'Ajouter une colonne : Date ?', [say])).toMatchObject({
			kind: 'column',
			question: 'Date ?',
		})
	})
})
