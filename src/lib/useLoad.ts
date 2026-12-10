import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Loads data for a page: { data, error, loading, reload }. A slower, older response never replaces a newer one,
 * and the data stays on screen while it reloads after a save.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const counter = useRef(0)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps)

  const reload = useCallback(async () => {
    const mine = ++counter.current
    setLoading(true)
    try {
      const value = await run()
      if (mine === counter.current) {
        setData(value)
        setError(null)
      }
    } catch (e) {
      if (mine === counter.current) setError((e as Error).message)
    } finally {
      if (mine === counter.current) setLoading(false)
    }
  }, [run])

  useEffect(() => {
    void reload()
  }, [reload])

  return { data, error, loading, reload }
}
