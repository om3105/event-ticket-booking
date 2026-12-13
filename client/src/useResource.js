import { useEffect, useState } from 'react'
import { api } from './api'

export function useResource(path, version, delay = 0) {
  const [state, setState] = useState({ data: null, error: '', key: null })
  const key = path + ':' + version

  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const data = await api(path, { signal: controller.signal })
        if (!controller.signal.aborted) setState({ data, error: '', key, path })
      } catch (error) {
        if (!controller.signal.aborted) setState(previous => ({
          data: previous.path === path ? previous.data : null,
          error: error.message, key, path,
        }))
      }
    }, delay)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [path, key, delay])

  if (state.path !== path) return { data: null, error: '', pending: true }
  return { ...state, pending: state.key !== key }
}
