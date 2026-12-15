// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AddonsPanel } from '../src/AddonsPanel.js'
import { DEFAULT_SETTINGS, type NgomateHost, type Settings } from '../src/host.js'

afterEach(cleanup)

const host = (parts: Partial<NgomateHost> = {}) =>
	({
		connectAddon: vi.fn(async () => {
			throw new Error('a built-in connector is never reached over the network')
		}),
		getSecret: async () => null,
		setSecret: async () => {},
		deleteSecret: async () => {},
		...parts,
	}) as unknown as NgomateHost

const withBuiltin = (id: 'tables' | 'web-search'): Settings => ({
	...DEFAULT_SETTINGS,
	addons: [
		{
			id: `a-${id}`,
			name: id === 'tables' ? 'Work with tables' : 'Search the web (Brave)',
			connection: { kind: 'builtin', id },
			enabled: true,
			allowDestructive: false,
		},
	],
})

describe('built-in connectors in the panel', () => {
	it('shows a built-in connector as connected, without asking the host to reach it', async () => {
		const h = host()
		render(<AddonsPanel host={h} settings={withBuiltin('tables')} onChange={() => {}} />)
		expect(await screen.findByText('Connected')).toBeTruthy()
		expect(h.connectAddon).not.toHaveBeenCalled()
		expect(screen.queryByText('Not connected')).toBeNull()
	})

	it('offers a token box only to a built-in connector that has a key', async () => {
		const open = async (settings: Settings, name: string) => {
			render(<AddonsPanel host={host()} settings={settings} onChange={() => {}} />)
			await userEvent.click(await screen.findByRole('button', { name: `Manage ${name}` }))
		}
		await open(withBuiltin('tables'), 'Work with tables')
		expect(await screen.findByText('Comes with the app')).toBeTruthy()
		expect(screen.queryByLabelText('New token for Work with tables')).toBeNull()
		cleanup()
		await open(withBuiltin('web-search'), 'Search the web (Brave)')
		expect(await screen.findByLabelText('New token for Search the web (Brave)')).toBeTruthy()
	})

	it('adds a built-in connector with no key in one click', async () => {
		const onChange = vi.fn()
		render(<AddonsPanel host={host()} settings={DEFAULT_SETTINGS} onChange={onChange} />)
		await userEvent.click(screen.getByRole('button', { name: 'Add Work with tables' }))
		expect(onChange.mock.calls[0]?.[0].addons[0].connection).toEqual({
			kind: 'builtin',
			id: 'tables',
		})
	})
})
