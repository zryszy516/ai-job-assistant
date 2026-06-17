export interface JobInfo {
  title?: string
  company?: string
  salary?: string
  location?: string
  experience?: string
  education?: string
  description?: string
  requirements?: string
  recruiter?: string
  companyInfo?: string
  rawText?: string
}

export interface RiskItem {
  category: 'outsourcing' | 'fee' | 'employment' | 'travel'
  label: string
  keywords: string[]
}
