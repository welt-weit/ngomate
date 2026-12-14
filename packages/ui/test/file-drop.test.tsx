// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NgomateApp } from '../src/NgomateApp.js'
import { MAX_DROPPED_BYTES } from '../src/fileDrop.js'
import { createFakeHost, say } from '../src/preview-host.js'

afterEach(cleanup)

const transfer = (files: File[], folders: string[] = []) => ({
	types: ['Files'],
	files,
	items: files.map((file) => ({
		kind: 'file',
		webkitGetAsEntry: () => ({ isDirectory: folders.includes(file.name) }),
	})),
	dropEffect: 'none',
})

const drop = async (files: File[], folders: string[] = []) => {
	const box = await screen.findByRole('textbox', { name: 'Message' })
	const chat = box.closest('.ngm-chat') as HTMLElement
	fireEvent.drop(chat, { dataTransfer: transfer(files, folders) })
}

const file = (name: string, text = 'Made-up notes.') => new File([text], name)

describe('dropping files on the chat', () => {
	it('attaches every file that can be read and names the ones that cannot', async () => {
		const host = createFakeHost()
		host.readDroppedDocument = vi.fn(async (dropped: File) => {
			if (dropped.name === 'scan.pdf') throw new Error('This PDF has no text to read.')
			return { name: dropped.name, text: 'Made-up notes.', truncated: false }
		})
		render(<NgomateApp host={host} />)
		await drop([file('notes.txt'), file('scan.pdf'), file('budget.csv')])
		expect(await screen.findByText('notes.txt')).toBeTruthy()
		expect(await screen.findByText('budget.csv')).toBeTruthy()
		expect((await screen.findByRole('alert')).textContent).toContain(
			'scan.pdf: This PDF has no text',
		)
	})

	it('refuses a folder and a file over the limit without reading them', async () => {
		const host = createFakeHost()
		host.readDroppedDocument = vi.fn()
		render(<NgomateApp host={host} />)
		const big = file('big.txt')
		Object.defineProperty(big, 'size', { value: MAX_DROPPED_BYTES + 1 })
		await drop([file('reports'), big], ['reports'])
		const alert = await screen.findByRole('alert')
		expect(alert.textContent).toContain('reports: a folder cannot be attached')
		expect(alert.textContent).toContain('big.txt: This file is too large')
		expect(host.readDroppedDocument).not.toHaveBeenCalled()
	})

	it('sends the dropped file with the message', async () => {
		const host = createFakeHost({ replies: [say('Done.')] })
		host.readDroppedDocument = async (dropped) => ({
			name: dropped.name,
			text: 'Our 14 tanks.',
			truncated: false,
		})
		const client = host.createModelClient('', '')
		const chat = vi.spyOn(client, 'chat')
		host.createModelClient = () => client
		render(<NgomateApp host={host} />)
		await drop([file('notes.txt')])
		await screen.findByText('notes.txt')
		await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Summarise')
		await userEvent.click(screen.getByRole('button', { name: 'Send' }))
		await waitFor(() => expect(chat).toHaveBeenCalled())
		expect(JSON.stringify(chat.mock.calls[0]?.[0].messages)).toContain('Our 14 tanks.')
	})

	it('refuses a file dropped beside the chat, so it never opens in the window', async () => {
		render(<NgomateApp host={createFakeHost()} />)
		await screen.findByRole('textbox', { name: 'Message' })
		const data = transfer([file('notes.txt')])
		const event = createEvent.drop(document.body, { dataTransfer: data })
		fireEvent(document.body, event)
		expect(event.defaultPrevented).toBe(true)
	})

	it('offers no drop target on a host that cannot read dropped files', async () => {
		const host = createFakeHost()
		host.readDroppedDocument = undefined
		render(<NgomateApp host={host} />)
		const box = await screen.findByRole('textbox', { name: 'Message' })
		const chat = box.closest('.ngm-chat') as HTMLElement
		const event = createEvent.drop(chat, { dataTransfer: transfer([file('notes.txt')]) })
		fireEvent(chat, event)
		expect(event.defaultPrevented).toBe(false)
	})

	it('leaves a dragged tab alone', async () => {
		render(<NgomateApp host={createFakeHost()} />)
		await screen.findByRole('textbox', { name: 'Message' })
		const event = createEvent.drop(document.body, {
			dataTransfer: { types: ['text/plain'], files: [], items: [] },
		})
		fireEvent(document.body, event)
		expect(event.defaultPrevented).toBe(false)
	})
})
