import type { AiConfig } from '../types/ai'

const RESUME_KEY = 'job-assistant-resume'
const AI_CONFIG_KEY = 'job-assistant-ai-config'

const defaultConfig: AiConfig = {
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4.1-mini',
}

function canUseChromeStorage() {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local)
}

async function getValue<T>(key: string, fallback: T): Promise<T> {
  if (canUseChromeStorage()) {
    const result = await chrome.storage.local.get(key)
    return (result[key] as T | undefined) ?? fallback
  }

  const value = localStorage.getItem(key)
  return value ? (JSON.parse(value) as T) : fallback
}

async function setValue<T>(key: string, value: T): Promise<void> {
  if (canUseChromeStorage()) {
    await chrome.storage.local.set({ [key]: value })
    return
  }

  localStorage.setItem(key, JSON.stringify(value))
}

export const getResume = () => getValue(RESUME_KEY, '')
export const saveResume = (resume: string) => setValue(RESUME_KEY, resume)
export const clearResume = () => saveResume('')

export const getAiConfig = () => getValue(AI_CONFIG_KEY, defaultConfig)
export const saveAiConfig = (config: AiConfig) => setValue(AI_CONFIG_KEY, config)
