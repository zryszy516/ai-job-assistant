import type { JobInfo, RiskItem } from '../types/job'

const selectors = {
  title: [
    '.job-primary .name',
    '.job-banner .name',
    '.job-detail-header .job-name',
    'h1',
  ],
  company: [
    '.company-info .company-name',
    '.job-primary .company-name',
    '.sider-company .company-name',
    '[class*="company"] h3',
  ],
  salary: ['.job-primary .salary', '.job-banner .salary', '[class*="salary"]'],
  description: [
    '.job-sec-text',
    '.job-detail-section .text',
    '.job-description',
    '[class*="job-detail"] [class*="text"]',
  ],
  recruiter: [
    '.boss-info-attr .name',
    '.boss-name',
    '.job-boss-info .name',
    '[class*="recruiter"] [class*="name"]',
  ],
  companyInfo: [
    '.company-info',
    '.sider-company',
    '.job-company-info',
    '[class*="company-info"]',
  ],
}

function cleanText(value?: string | null) {
  return value?.replace(/\s+/g, ' ').trim() || undefined
}

function firstText(candidates: string[]) {
  for (const selector of candidates) {
    const value = cleanText(document.querySelector<HTMLElement>(selector)?.innerText)
    if (value) return value
  }
  return undefined
}

function findTextByPattern(text: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match?.[1]) return cleanText(match[1])
  }
  return undefined
}

export function extractBossJobInfo(): JobInfo {
  const bodyText = document.body?.innerText
    ?.replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim() || ''
  const description = firstText(selectors.description)

  return {
    title: firstText(selectors.title),
    company: firstText(selectors.company),
    salary: firstText(selectors.salary),
    location: findTextByPattern(bodyText, [
      /(?:工作地点|工作地址|地点)[:：\s]*([^\n·|]{2,30})/,
      /([^\s]{2,10})[·・][^\s]{2,20}/,
    ]),
    experience: findTextByPattern(bodyText, [
      /(?:经验要求|工作经验)[:：\s]*([^\n|]{2,20})/,
      /((?:经验不限|应届生|在校生|\d+[—\-至]\d+年|\d+年以上))/,
    ]),
    education: findTextByPattern(bodyText, [
      /(?:学历要求|学历)[:：\s]*([^\n|]{2,20})/,
      /((?:学历不限|高中|中专|大专|本科|硕士|博士))/,
    ]),
    description,
    requirements: description,
    recruiter: firstText(selectors.recruiter),
    companyInfo: firstText(selectors.companyInfo),
    rawText: bodyText.slice(0, 20000),
  }
}

const riskGroups: Array<Omit<RiskItem, 'keywords'> & { terms: string[] }> = [
  {
    category: 'outsourcing',
    label: '可能为外包/驻场岗位，建议核实实际工作地点与项目归属',
    terms: ['外包', '驻场', '外派', '客户现场', '项目交付', '信息技术服务外包'],
  },
  {
    category: 'fee',
    label: '可能涉及培训或收费风险，请勿轻易支付费用或办理贷款',
    terms: ['培训费', '岗前培训', '贷款', '押金'],
  },
  {
    category: 'employment',
    label: '可能需要进一步核实劳动关系主体和个人信息用途',
    terms: ['身份证', '银行卡', '人力资源服务', '劳务派遣', '接受调剂'],
  },
  {
    category: 'travel',
    label: '岗位可能有较多出差或异地工作安排',
    terms: ['长期出差', '外派'],
  },
]

export function detectJobRisks(jobInfo: JobInfo): RiskItem[] {
  const text = Object.values(jobInfo).filter(Boolean).join(' ')

  return riskGroups.flatMap(({ terms, ...risk }) => {
    const keywords = terms.filter((term) => text.includes(term))
    return keywords.length ? [{ ...risk, keywords }] : []
  })
}
