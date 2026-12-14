// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { NgomateApp } from '../src/NgomateApp.js'
import { createFakeHost, say } from '../src/preview-host.js'

afterEach(cleanup)

describe('a document read from a scan', () => {
	it('is said to be one, by the file and under the answer that used it', async () => {
		const host = createFakeHost({ replies: [say('There are 14 tanks.')] })
		host.pickDocument = async () => ({
			name: 'letter.pdf',
			text: 'We built 14 tanks.',
			truncated: false,
			scanned: true,
			unreadPages: 2,
		})
		render(<NgomateApp host={host} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Attach document' }))
		expect(await screen.findByText(/Read from a scan: check names and figures/)).toBeTruthy()
		expect(screen.getByText('2 pages could not be read.')).toBeTruthy()
		await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'How many tanks?')
		await userEvent.click(screen.getByRole('button', { name: 'Send' }))
		await screen.findByText('There are 14 tanks.')
		expect(
			await screen.findByText(/check names and figures against the original: letter.pdf/),
		).toBeTruthy()
		expect(screen.getByText(/Some pages of letter.pdf could not be read/)).toBeTruthy()
	})
})
