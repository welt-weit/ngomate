// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NgomateApp } from '../src/NgomateApp.js'
import { SAMPLE_CONVERSATION, createFakeHost } from '../src/preview-host.js'

afterEach(cleanup)

const choose = async (action: string) => {
	const name = `Actions for ${SAMPLE_CONVERSATION.title}`
	await userEvent.click((await screen.findAllByRole('button', { name }))[0] as HTMLElement)
	await userEvent.click(screen.getByRole('button', { name: action }))
}

describe('saving a chat from its menu', () => {
	it('saves the whole chat under its title, as Word or as Markdown', async () => {
		const host = createFakeHost({ conversations: [SAMPLE_CONVERSATION] })
		host.saveFile = vi.fn(async () => true)
		host.saveDocument = vi.fn(async () => true)
		render(<NgomateApp host={host} />)

		await choose('Save as Word')
		await waitFor(() => expect(host.saveFile).toHaveBeenCalled(), { timeout: 5000 })
		expect(vi.mocked(host.saveFile).mock.calls[0]?.[0]).toBe('Water proposal, question 2.docx')

		await choose('Save as Markdown')
		await waitFor(() => expect(host.saveDocument).toHaveBeenCalled())
		const [name, text] = vi.mocked(host.saveDocument).mock.calls[0] ?? []
		expect(name).toBe('Water proposal, question 2.md')
		expect(text).toContain('Draft the answer to question 2')
		expect(text).toContain('Where do I apply')
	})

	it('says so when the file could not be written', async () => {
		const host = createFakeHost({ conversations: [SAMPLE_CONVERSATION] })
		host.saveDocument = async () => {
			throw new Error('The disk is full.')
		}
		render(<NgomateApp host={host} />)
		await choose('Save as Markdown')
		expect((await screen.findByRole('alert')).textContent).toBe('The disk is full.')
	})
})
