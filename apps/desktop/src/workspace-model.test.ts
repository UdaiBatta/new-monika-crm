import { describe, expect, it } from 'vitest'
import {
  MAX_TABS, activeTab, closeOthers, closeTab, closeToRight, deserialize, initialState, navigateActive, openInTab, reorder, serialize, setDirty, storageKey, tabKey,
} from './workspace-model'

describe('workspace tabs', () => {
  it('opens a record in a new tab and re-uses that tab when the same record is opened again', () => {
    let s = initialState()
    s = openInTab(s, '/customers/Alpha%20Ltd')
    s = openInTab(s, '/r/Quotation/QTN-1')
    expect(s.tabs).toHaveLength(3)
    s = openInTab(s, '/customers/Alpha Ltd') // same customer, different spelling of the path
    expect(s.tabs).toHaveLength(3)
    expect(activeTab(s).path).toBe('/customers/Alpha%20Ltd')
  })

  it('treats query parameters in any order as the same place', () => {
    expect(tabKey('/orders?view=open&q=SO-1')).toBe(tabKey('/orders?q=SO-1&view=open'))
    expect(tabKey('/orders?view=open')).not.toBe(tabKey('/orders?view=late'))
  })

  it('navigates inside the active tab without creating tabs', () => {
    const s = navigateActive(initialState(), '/enquiries')
    expect(s.tabs).toHaveLength(1)
    expect(activeTab(s).path).toBe('/enquiries')
  })

  it('inserts new tabs right after the active one', () => {
    let s = initialState()
    s = openInTab(s, '/a')
    s = openInTab(s, '/b')
    s = { ...s, activeId: s.tabs[0]!.id }
    s = openInTab(s, '/c')
    expect(s.tabs.map((t) => t.path)).toEqual(['/', '/c', '/a', '/b'])
  })

  it('closes tabs, activating the neighbour, and never leaves the workspace empty', () => {
    let s = initialState()
    s = openInTab(s, '/a')
    s = openInTab(s, '/b')
    const b = activeTab(s).id
    s = closeTab(s, b)
    expect(activeTab(s).path).toBe('/a')
    s = closeOthers(s, activeTab(s).id)
    expect(s.tabs.map((t) => t.path)).toEqual(['/a'])
    s = closeTab(s, s.tabs[0]!.id)
    expect(s.tabs.map((t) => t.path)).toEqual(['/'])
  })

  it('closes tabs to the right', () => {
    let s = initialState()
    s = openInTab(s, '/a')
    s = openInTab(s, '/b')
    s = closeToRight(s, s.tabs[1]!.id)
    expect(s.tabs.map((t) => t.path)).toEqual(['/', '/a'])
  })

  it('reorders only by a permutation of the existing tabs', () => {
    let s = initialState()
    s = openInTab(s, '/a')
    const ids = s.tabs.map((t) => t.id)
    expect(reorder(s, [...ids].reverse()).tabs.map((t) => t.path)).toEqual(['/a', '/'])
    expect(reorder(s, ['bogus', ids[0]!])).toBe(s)
  })

  it('caps the number of tabs', () => {
    let s = initialState()
    for (let i = 0; i < MAX_TABS + 5; i++) s = openInTab(s, `/r/Item/I-${i}`)
    expect(s.tabs).toHaveLength(MAX_TABS)
  })

  it('saves routes only (no unsaved edits) and rejects anything unexpected on restore', () => {
    let s = openInTab(initialState(), '/customers/X')
    s = setDirty(s, activeTab(s).id, true)
    const raw = serialize(s)
    expect(raw).not.toContain('dirty')
    expect(deserialize(raw)?.tabs.map((t) => t.path)).toEqual(['/', '/customers/X'])
    expect(deserialize('not json')).toBeNull()
    expect(deserialize(JSON.stringify({ v: 1, tabs: [{ id: 'x', path: 'https://evil.example' }], activeId: 'x' }))).toBeNull()
  })

  it('keeps each user’s workspace separate', () => {
    expect(storageKey('owner@x', 'http://s')).not.toBe(storageKey('sales@x', 'http://s'))
    expect(storageKey('owner@x', 'http://s')).not.toContain('owner')
  })
})
