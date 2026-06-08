import { createClient, SupportedStorage } from '@supabase/supabase-js'
import * as SecureStore from 'expo-secure-store'

const supabaseUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim()
  || 'https://vymqilweddwdsqqoyqaq.supabase.co'
const supabaseAnonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim()
  || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5bXFpbHdlZGR3ZHNxcW95cWFxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgwODg0OTAsImV4cCI6MjA5MzY2NDQ5MH0.3ksk68jBcs-ysvehVrxV0NwX__770xPKCQyjSrrLMZI'

const SecureStoreAdapter: SupportedStorage = {
  getItem: async (key: string) => {
    try { return await SecureStore.getItemAsync(key) } catch { return null }
  },
  setItem: async (key: string, value: string) => {
    try { await SecureStore.setItemAsync(key, value) } catch {}
  },
  removeItem: async (key: string) => {
    try { await SecureStore.deleteItemAsync(key) } catch {}
  },
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: SecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
})
