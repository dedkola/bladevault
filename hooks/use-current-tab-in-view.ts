import { useEffect, useRef } from 'react'

/** Width of the fade at the end of a scrolling nav row, in pixels. */
const FADE = 28

/**
 * Keeps the current page's link visible in a header nav that scrolls sideways
 * when space is tight. Also runs when the row or its links change size, since
 * count badges load after the first render.
 */
export function useCurrentTabInView(pathname: string) {
  const navRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    // Scrolls only the row; scrollIntoView could move the page too.
    const reveal = () => {
      const link = nav.querySelector('[aria-current="page"]')
      if (!link) return
      const row = nav.getBoundingClientRect()
      const tab = link.getBoundingClientRect()
      if (tab.left < row.left) nav.scrollLeft -= row.left - tab.left
      else if (tab.right > row.right - FADE)
        nav.scrollLeft += tab.right - (row.right - FADE)
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(nav)
    for (const link of nav.children) observer.observe(link)
    return () => observer.disconnect()
  }, [pathname])

  return navRef
}
