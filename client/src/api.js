const tokenKey = 'frontrow.token'

export function getToken() {
  return sessionStorage.getItem(tokenKey)
}

export function setToken(token) {
  if (token) sessionStorage.setItem(tokenKey, token)
  else sessionStorage.removeItem(tokenKey)
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const token = getToken()
  const headers = {}
  if (token) headers.Authorization = 'Bearer ' + token
  if (body) headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch('/api' + path, {
      method, headers, signal, body: body ? JSON.stringify(body) : undefined,
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    const failure = new Error('Could not connect. Check your connection and try again.')
    failure.outcomeUnknown = method !== 'GET'
    throw failure
  }
  const data = await response.json().catch(() => null)
  if (response.ok && data !== null) return data
  if (response.status === 401 && token && token === getToken()) {
    setToken(null)
    window.dispatchEvent(new Event('session-expired'))
  }
  const detail = data?.detail
  const message = Array.isArray(detail) ? detail[0]?.msg : detail
  const error = new Error(message || 'Could not reach the ticket service. Please try again.')
  error.status = response.status
  error.outcomeUnknown = method !== 'GET' && (response.ok || response.status >= 500)
  throw error
}
