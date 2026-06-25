import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import * as SecureStore from 'expo-secure-store'
import { db } from './api-client'

type Ctx = {
  coursesBadge: number
  podcastsBadge: number
  clearCoursesBadge: () => void
  clearPodcastsBadge: () => void
}

const NewContentCtx = createContext<Ctx>({
  coursesBadge: 0,
  podcastsBadge: 0,
  clearCoursesBadge: () => {},
  clearPodcastsBadge: () => {},
})

export function NewContentProvider({ children }: { children: React.ReactNode }) {
  const [coursesBadge, setCoursesBadge] = useState(0)
  const [podcastsBadge, setPodcastsBadge] = useState(0)

  useEffect(() => {
    async function check() {
      try {
        const [lastCourses, lastPodcasts] = await Promise.all([
          SecureStore.getItemAsync('mv_last_courses_visit'),
          SecureStore.getItemAsync('mv_last_podcasts_visit'),
        ])
        const [cRes, pRes] = await Promise.all([
          lastCourses
            ? db.from('courses').select('id', { count: 'exact', head: true }).gt('created_at', lastCourses)
            : db.from('courses').select('id', { count: 'exact', head: true }),
          lastPodcasts
            ? db.from('podcasts').select('id', { count: 'exact', head: true }).gt('created_at', lastPodcasts)
            : db.from('podcasts').select('id', { count: 'exact', head: true }),
        ])
        if (!lastCourses) {
          await SecureStore.setItemAsync('mv_last_courses_visit', new Date().toISOString())
          setCoursesBadge(0)
        } else {
          setCoursesBadge(cRes.count ?? 0)
        }
        if (!lastPodcasts) {
          await SecureStore.setItemAsync('mv_last_podcasts_visit', new Date().toISOString())
          setPodcastsBadge(0)
        } else {
          setPodcastsBadge(pRes.count ?? 0)
        }
      } catch {}
    }
    check()
  }, [])

  const clearCoursesBadge = useCallback(async () => {
    await SecureStore.setItemAsync('mv_last_courses_visit', new Date().toISOString()).catch(() => {})
    setCoursesBadge(0)
  }, [])

  const clearPodcastsBadge = useCallback(async () => {
    await SecureStore.setItemAsync('mv_last_podcasts_visit', new Date().toISOString()).catch(() => {})
    setPodcastsBadge(0)
  }, [])

  return (
    <NewContentCtx.Provider value={{ coursesBadge, podcastsBadge, clearCoursesBadge, clearPodcastsBadge }}>
      {children}
    </NewContentCtx.Provider>
  )
}

export const useNewContent = () => useContext(NewContentCtx)
