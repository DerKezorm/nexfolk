import { useEffect } from 'react'

/** The browser tab says where one is: "Ideen · nexfolk" instead of "nexfolk" on every page. */
export function pageTitle(text: string | null | undefined): string {
  const name = (text ?? '').trim()
  return name ? `${name} · nexfolk` : 'nexfolk'
}

export function useTitle(text: string | null | undefined): void {
  useEffect(() => {
    document.title = pageTitle(text)
  }, [text])
}
