import { createContext, useContext } from 'react'
import { QueryClient } from '@tanstack/react-query'
import type { Media, Status } from './catalog'
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, networkMode: 'always', refetchOnWindowFocus: true } },
})
export const LibraryContext = createContext<{ status: Status; items: Media[] }>({
  status: { role: 'guest' },
  items: [],
})
export const useMedia = () => useContext(LibraryContext).items
export const useStatus = () => useContext(LibraryContext).status
export async function request<T>(path: string, data?: unknown): Promise<T> {
  const adminKey = client.getQueryData<Status>(['status'])?.adminKey
  const r = await fetch('/api/' + path, {
    cache: 'no-store',
    ...(data !== undefined
      ? {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(adminKey ? { 'X-ReelRoom': adminKey } : {}),
          },
          body: JSON.stringify(data),
        }
      : {}),
  }).catch(() => {
    throw Error('The laptop is unreachable. Check the connection and try again.')
  })
  const result = await r.json()
  if (!r.ok) throw Error(result.error || 'Could not complete this action.')
  return result
}
export async function action(path: string, data: unknown = {}) {
  const status = await request<Status>(path, data)
  await client.cancelQueries({ queryKey: ['status'] })
  client.setQueryData(['status'], status)
  return status
}
