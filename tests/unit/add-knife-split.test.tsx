// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { AddKnifeSplit } from '@/components/add-knife-split'

afterEach(cleanup)

describe('AddKnifeSplit', () => {
  it('links to the Add page and passes style hooks to the wrapper', () => {
    const { container } = render(<AddKnifeSplit data-workspace-add />)

    expect(screen.getByRole('link', { name: 'Add knife' })).toHaveAttribute(
      'href',
      '/add',
    )
    expect(container.firstChild).toHaveAttribute('data-workspace-add')
  })

  it('offers the other ways to add in its menu', async () => {
    render(<AddKnifeSplit label="New knife" shortcut="N" />)

    expect(screen.getByRole('link', { name: 'New knife' })).toHaveAttribute(
      'aria-keyshortcuts',
      'N',
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'More ways to add a knife' }),
    )

    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.getAttribute('href'))).toEqual([
      '/add',
      '/add?start=batch',
      '/add?start=manual',
    ])
  })
})
