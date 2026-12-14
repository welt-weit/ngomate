// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NgomateApp } from '../src/NgomateApp.js'
import type { Conversation, NgomateHost } from '../src/host.js'
import { call, createFakeHost, say } from '../src/preview-host.js'

afterEach(cleanup)

const chat = (changes?: Conversation['changes']): Conversation => ({
	id: 'edit',
	title: 'Water notes',
	updatedAt: '2027-01-01T00:00:00Z',
	messages: [
		{ role: 'user', content: 'First question' },
		{ role: 'assistant', content: 'First answer' },
		{ role: 'user', content: 'Second question' },
		{ role: 'assistant', content: 'Second answer' },
	],
	notices: {},
	...(changes ? { changes } : {}),
})

async function open(conversation: Conversation) {
	const host = createFakeHost({ conversations: [conversation], replies: [say('New answer')] })
	const written = vi.spyOn(host as Required<NgomateHost>, 'writeConversation')
	render(<NgomateApp host={host} />)
	const [row] = await screen.findAllByRole('button', { name: conversation.title })
	await userEvent.click(row as HTMLElement)
	await screen.findByText('Second answer')
	return { written }
}

const saved = (written: { mock: { calls: unknown[][] } }) =>
	written.mock.calls.at(-1)?.[0] as Conversation

const edit = async (at: number, text: string) => {
	const buttons = screen.getAllByRole('button', { name: 'Edit message' })
	await userEvent.click(buttons[at] as HTMLElement)
	const box = screen.getByRole('textbox', { name: 'Edit your message' })
	await userEvent.clear(box)
	await userEvent.type(box, text)
}

describe('editing a sent message', () => {
	it('replaces it and everything after it, and says so first', async () => {
		const { written } = await open(chat())
		await edit(0, 'Better question')
		expect(screen.getByText(/Replaces this message and everything after it/)).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'Send again' }))
		await screen.findByText('New answer')
		await waitFor(() =>
			expect(saved(written).messages.map((message) => message.content)).toEqual([
				'Better question',
				'New answer',
			]),
		)
	})

	it('changes nothing when cancelled', async () => {
		const { written } = await open(chat())
		await edit(1, 'Never sent')
		await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
		expect(screen.getByText('Second answer')).toBeTruthy()
		expect(screen.queryByText('Never sent')).toBeNull()
		expect(written).not.toHaveBeenCalled()
	})

	it('names what was already changed, and keeps remembering it', async () => {
		const { written } = await open(chat({ 2: ['add_contact'] }))
		await edit(0, 'Start over')
		expect(screen.getByText(/not undone: add_contact/)).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'Send again' }))
		await screen.findByText('New answer')
		await waitFor(() => expect(saved(written).changes).toEqual({ 0: ['add_contact'] }))
	})

	it('asks before trying again when something was changed', async () => {
		const { written } = await open(chat({ 2: ['add_contact'] }))
		const retry = screen.getAllByRole('button', { name: 'Retry' })
		await userEvent.click(retry[0] as HTMLElement)
		const dialog = screen.getByRole('dialog')
		expect(dialog.textContent).toContain('add_contact')
		expect(written).not.toHaveBeenCalled()
		await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))
		await screen.findByText('New answer')
	})

	it('records a change the person allowed, so a later edit can name it', async () => {
		const host = createFakeHost({
			replies: [call('save_memory', { name: 'funders', text: 'Fund A.' }), say('Saved.')],
		})
		const written = vi.spyOn(host as Required<NgomateHost>, 'writeConversation')
		render(<NgomateApp host={host} />)
		await userEvent.type(await screen.findByRole('textbox', { name: 'Message' }), 'Remember it')
		await userEvent.click(screen.getByRole('button', { name: 'Send' }))
		await userEvent.click(await screen.findByRole('button', { name: 'Allow' }))
		await screen.findByText('Saved.')
		await waitFor(() => expect(saved(written).changes).toEqual({ 0: ['save_memory'] }))
	})
})
