import type {
  GreetingItem,
  GreetingResult,
  GreetingStyle,
  JobAnalysisResult,
} from '../types/ai'
import type { JobInfo } from '../types/job'
import { getAiConfig } from './storageService'

const styleNames: Record<GreetingStyle, string> = {
  natural: '简洁自然版',
  technical: '技术匹配版',
  proactive: '积极沟通版',
}

function trimText(value: string, max = 80) {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function resumeSummary(resume: string) {
  return trimText(resume, 55) || '具备与岗位相关的学习和项目实践经历'
}

function mockGreetings(
  resume: string,
  jobInfo: JobInfo,
  preferredStyle?: GreetingStyle,
): GreetingResult {
  const title = jobInfo.title || '这个岗位'
  const company = jobInfo.company || '贵公司'
  const summary = resumeSummary(resume)

  const greetings: GreetingItem[] = [
    {
      id: 'natural',
      title: styleNames.natural,
      content: `您好，我关注到${company}的${title}岗位，工作内容和我的求职方向比较契合。我有${summary}，希望进一步了解团队目前的业务重点和岗位要求，方便的话期待和您沟通，谢谢！`,
    },
    {
      id: 'technical',
      title: styleNames.technical,
      content: `您好，我对${title}岗位很感兴趣。我的经历包括${summary}，与职位描述中的核心工作有一定匹配。我尤其希望参与真实业务场景中的技术实践，如您方便，我想进一步沟通岗位技术栈和团队协作方式。`,
    },
    {
      id: 'proactive',
      title: styleNames.proactive,
      content: `您好，看到${company}正在招聘${title}，我认真阅读了岗位介绍。我有${summary}，愿意快速学习并主动推进工作。已准备好简历和相关项目说明，希望有机会和您聊聊岗位，也欢迎您指出需要重点补充的信息。`,
    },
  ]

  if (preferredStyle) {
    greetings.sort((item) => (item.id === preferredStyle ? -1 : 0))
  }

  return { greetings, source: 'mock' }
}

function mockAnalysis(resume: string, jobInfo: JobInfo): JobAnalysisResult {
  const resumeLength = resume.trim().length
  const jobText = `${jobInfo.description || ''} ${jobInfo.requirements || ''}`
  const commonTech = [
    'React', 'Vue', 'JavaScript', 'TypeScript', 'Java', 'Python', 'Go',
    'SQL', 'Node', '前端', '后端', '产品', '运营', '测试',
  ]
  const matches = commonTech.filter(
    (term) => resume.toLowerCase().includes(term.toLowerCase())
      && jobText.toLowerCase().includes(term.toLowerCase()),
  )
  const score = Math.min(92, 58 + Math.min(matches.length * 7, 21) + (resumeLength > 200 ? 8 : 0))

  return {
    score,
    reasons: [
      matches.length
        ? `简历与岗位共同出现 ${matches.slice(0, 4).join('、')} 等关键词。`
        : '当前信息显示求职方向与岗位职责具备基础关联。',
      resumeLength > 200
        ? '简历信息较完整，具备进一步评估项目和职责匹配度的基础。'
        : '简历内容偏简略，补充项目职责和量化结果后更利于判断。',
      jobInfo.experience
        ? `岗位经验要求为“${jobInfo.experience}”，建议结合实际年限重点说明。`
        : '页面未明确提取到经验要求，沟通时可主动确认。',
    ],
    highlight: matches.length
      ? `优先强调使用 ${matches.slice(0, 3).join('、')} 完成的项目，以及你在其中承担的具体职责和结果。`
      : '优先强调与岗位职责最接近的项目，说明个人职责、行动过程和可量化结果。',
    missingSkills: ['岗位核心技术的项目深度', '可量化业务成果', '与目标场景相关的协作经验'],
    advice: score >= 75 ? '建议沟通' : score >= 55 ? '谨慎沟通' : '不建议沟通',
    source: 'mock',
  }
}

function extractJson(text: string) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  const candidate = fenced || text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  return JSON.parse(candidate)
}

async function callAi(system: string, user: string) {
  const config = await getAiConfig()
  if (!config.apiKey.trim()) return null

  const response = await fetch(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.6,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  })

  if (!response.ok) {
    throw new Error(`AI 请求失败（${response.status}）`)
  }

  const data = await response.json()
  return extractJson(data.choices?.[0]?.message?.content || '{}')
}

function promptContext(resume: string, jobInfo: JobInfo) {
  return JSON.stringify({ resume, jobInfo }, null, 2)
}

export async function generateGreeting(
  resume: string,
  jobInfo: JobInfo,
  preferredStyle?: GreetingStyle,
): Promise<GreetingResult> {
  const result = await callAi(
    '你是求职沟通助手。只能依据用户简历和岗位信息，不得编造经历。输出严格 JSON。',
    `根据以下信息生成简洁自然、技术匹配、积极沟通三版中文打招呼语，每版80到150字。偏好语气：${preferredStyle || '无'}。
JSON 格式：{"greetings":[{"id":"natural","title":"简洁自然版","content":""},{"id":"technical","title":"技术匹配版","content":""},{"id":"proactive","title":"积极沟通版","content":""}]}
${promptContext(resume, jobInfo)}`,
  )

  return result
    ? { greetings: result.greetings, source: 'api' }
    : mockGreetings(resume, jobInfo, preferredStyle)
}

export async function analyzeJobMatch(
  resume: string,
  jobInfo: JobInfo,
): Promise<JobAnalysisResult> {
  const result = await callAi(
    '你是审慎的岗位匹配分析助手。只基于提供的信息，不得虚构。输出严格 JSON。',
    `分析简历和岗位匹配度。JSON 格式：
{"score":0,"reasons":["","",""],"highlight":"","missingSkills":[""],"advice":"建议沟通|谨慎沟通|不建议沟通"}
${promptContext(resume, jobInfo)}`,
  )

  return result
    ? { ...result, score: Math.max(0, Math.min(100, result.score)), source: 'api' }
    : mockAnalysis(resume, jobInfo)
}
