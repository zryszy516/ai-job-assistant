export type GreetingStyle = 'natural' | 'technical' | 'proactive'

export interface GreetingItem {
  id: GreetingStyle
  title: string
  content: string
}

export interface GreetingResult {
  greetings: GreetingItem[]
  source: 'mock' | 'api'
}

export type CommunicationAdvice = '建议沟通' | '谨慎沟通' | '不建议沟通'

export interface JobAnalysisResult {
  score: number
  reasons: string[]
  highlight: string
  missingSkills: string[]
  advice: CommunicationAdvice
  source: 'mock' | 'api'
}

export interface AiConfig {
  apiKey: string
  baseUrl: string
  model: string
}
