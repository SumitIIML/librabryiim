import { useEffect, useState } from 'react'

export interface BookFields {
  title: string
  author: string
  isbn: string
  publisher: string
  year: number | null
  edition: string
  category: number | null
  subject: string
  accession: string | null
  call_number: string
  floor: string
  room: string
  rack: string
  shelf: string
  description: string
  keywords: string
  directions: string
}

export interface Book extends BookFields {
  id: number
  category_name: string | null
  demo: boolean
  cover_url: string | null
  created: string
  updated: string
}

export interface Category { id: number; name: string; count: number }
export interface Catalogue { total: number; demo_total: number; categories: Category[]; floors: string[]; recent: Book[] }
export interface Results { items: Book[]; total: number; page: number; limit: number }
export interface Session { username: string; csrf: string }
export interface Dashboard {
  books: number; authors: number; categories: number
  floors: {floor: string; count: number}[]
  unverified_floors: number
  recent: Book[]; updated: Book[]
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function request(path: string, options?: RequestInit) {
  const response = await fetch('/api' + path, options)
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(response.status, data?.detail || 'The request failed. Please try again.')
  }
  return response
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  return (await request(path, options)).json()
}

export function message(error: unknown) {
  return error instanceof TypeError ? 'Could not reach the library server. Please try again.' :
    error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export function useRemote<T>(path: string | null, revision = 0, delay = 0) {
  const [state, setState] = useState<{data?: T; error?: string; loading: boolean; status?: number}>({loading: Boolean(path)})
  useEffect(() => {
    if (!path) {
      setState({loading: false})
      return
    }
    const controller = new AbortController()
    setState({loading: true})
    const timer = window.setTimeout(() => {
      api<T>(path, {signal: controller.signal}).then(data => {
        if (!controller.signal.aborted) setState({data, loading: false})
      }).catch(error => {
        if (!controller.signal.aborted) setState({
          error: message(error), loading: false, status: error instanceof ApiError ? error.status : undefined,
        })
      })
    }, delay)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [path, revision, delay])
  return state
}

export const libraryFloors = ['0', '1'] as const

export function isLibraryFloor(floor: string): floor is typeof libraryFloors[number] {
  return floor === '0' || floor === '1'
}

export function floorLabel(floor: string) {
  const labels = {'0': 'Ground Floor', '1': '1st Floor'}
  return isLibraryFloor(floor) ? labels[floor] : 'Floor to verify'
}

export function dateLabel(date: string) {
  return new Intl.DateTimeFormat('en-IN', {dateStyle: 'medium', timeZone: 'Asia/Kolkata'}).format(new Date(date))
}

