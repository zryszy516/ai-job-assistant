console.log('[job-ai] content script loaded')

const WIDGET_ID = 'job-ai-widget'
const PANEL_POSITION_STORAGE_KEY = 'job_ai_panel_position'
const RESUME_STORAGE_KEY = 'job_ai_resume'
const AI_CONFIG_STORAGE_KEY = 'job_ai_api_config'
const LEGACY_AI_CONFIG_STORAGE_KEY = 'job_ai_ai_config'
const LAST_JD_STORAGE_KEY = 'job_ai_last_jd'
const LAST_JD_URL_STORAGE_KEY = 'job_ai_last_jd_url'
const LAST_JD_TIME_STORAGE_KEY = 'job_ai_last_jd_time'
const LAST_GREETINGS_STORAGE_KEY = 'job_ai_last_greetings'
const LAST_CHAT_STORAGE_KEY = 'job_ai_last_chat'
const VOICE_PROFILE_STORAGE_KEY = 'job_ai_voice_profile'

type AiProvider = 'bailian' | 'deepseek' | 'openai' | 'custom'

interface AiConfig {
  provider: AiProvider
  baseUrl: string
  apiKey: string
  model: string
}

interface GreetingItem {
  title: string
  content: string
}

interface VoiceProfile {
  examples: string
  emphasis: string
}

interface AskJobResult {
  items: GreetingItem[]
  mode: 'stream' | 'non-stream'
}

interface StoredJobContext {
  jd: string
  url: string
  time: number
}

interface PanelPosition {
  left: number
  top: number
}

const AI_PROVIDERS: Record<AiProvider, {
  label: string
  baseUrl: string
  model: string
}> = {
  bailian: {
    label: '阿里云百炼',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  custom: {
    label: '自定义 OpenAI 兼容接口',
    baseUrl: '',
    model: '',
  },
}

const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'bailian',
  baseUrl: AI_PROVIDERS.bailian.baseUrl,
  model: AI_PROVIDERS.bailian.model,
  apiKey: '',
}

function canUseChromeStorage() {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local)
}

async function loadPanelPosition(): Promise<PanelPosition | null> {
  if (canUseChromeStorage()) {
    const values = await chrome.storage.local.get(PANEL_POSITION_STORAGE_KEY)
    const position = values[PANEL_POSITION_STORAGE_KEY] as Partial<PanelPosition> | undefined
    return typeof position?.left === 'number' && typeof position?.top === 'number'
      ? { left: position.left, top: position.top }
      : null
  }

  try {
    const raw = localStorage.getItem(PANEL_POSITION_STORAGE_KEY)
    if (!raw) return null
    const position = JSON.parse(raw) as Partial<PanelPosition>
    return typeof position.left === 'number' && typeof position.top === 'number'
      ? { left: position.left, top: position.top }
      : null
  } catch {
    return null
  }
}

async function savePanelPosition(position: PanelPosition): Promise<void> {
  if (canUseChromeStorage()) {
    await chrome.storage.local.set({ [PANEL_POSITION_STORAGE_KEY]: position })
    return
  }
  localStorage.setItem(PANEL_POSITION_STORAGE_KEY, JSON.stringify(position))
}

async function loadSavedResume(): Promise<string> {
  if (canUseChromeStorage()) {
    const values = await chrome.storage.local.get(RESUME_STORAGE_KEY)
    return typeof values[RESUME_STORAGE_KEY] === 'string'
      ? values[RESUME_STORAGE_KEY]
      : ''
  }

  return localStorage.getItem(RESUME_STORAGE_KEY) || ''
}

async function saveResumeLocally(resume: string): Promise<void> {
  if (canUseChromeStorage()) {
    await chrome.storage.local.set({ [RESUME_STORAGE_KEY]: resume })
    return
  }

  localStorage.setItem(RESUME_STORAGE_KEY, resume)
}

async function clearSavedResume(): Promise<void> {
  if (canUseChromeStorage()) {
    await chrome.storage.local.remove(RESUME_STORAGE_KEY)
    return
  }

  localStorage.removeItem(RESUME_STORAGE_KEY)
}

async function loadAiConfig(): Promise<AiConfig> {
  if (!canUseChromeStorage()) return { ...DEFAULT_AI_CONFIG }

  const values = await chrome.storage.local.get([
    AI_CONFIG_STORAGE_KEY,
    LEGACY_AI_CONFIG_STORAGE_KEY,
  ])
  const saved = (
    values[AI_CONFIG_STORAGE_KEY]
    || values[LEGACY_AI_CONFIG_STORAGE_KEY]
  ) as Partial<AiConfig> | undefined
  const provider: AiProvider = saved?.provider && saved.provider in AI_PROVIDERS
    ? saved.provider as AiProvider
    : 'bailian'
  const preset = AI_PROVIDERS[provider]

  return {
    provider,
    baseUrl: saved?.baseUrl?.trim() || preset.baseUrl || DEFAULT_AI_CONFIG.baseUrl,
    apiKey: saved?.apiKey || '',
    model: saved?.model?.trim() || preset.model || DEFAULT_AI_CONFIG.model,
  }
}

async function saveAiConfig(config: AiConfig): Promise<void> {
  if (!canUseChromeStorage()) {
    throw new Error('Chrome Storage is unavailable')
  }
  await chrome.storage.local.set({ [AI_CONFIG_STORAGE_KEY]: config })
  await chrome.storage.local.remove(LEGACY_AI_CONFIG_STORAGE_KEY)
}

async function clearAiConfig(): Promise<void> {
  if (!canUseChromeStorage()) {
    throw new Error('Chrome Storage is unavailable')
  }
  await chrome.storage.local.remove([
    AI_CONFIG_STORAGE_KEY,
    LEGACY_AI_CONFIG_STORAGE_KEY,
  ])
}

function getMaskedApiKeyStatus(apiKey: string) {
  if (!apiKey) return '未配置'
  const suffix = apiKey.slice(-4)
  return suffix ? `已配置：****${suffix}` : '已配置'
}

function getAiEndpoint(config: AiConfig) {
  const baseUrl = config.baseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
  if (!baseUrl) throw new Error('请先配置 Base URL')
  if (!config.model.trim()) throw new Error('请先配置 Model')
  if (!config.apiKey) throw new Error('未配置 API Key')
  return `${baseUrl}/chat/completions`
}

const PHONE_PATTERN = /(?<!\d)1[3-9]\d{9}(?!\d)/g
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi
const ID_CARD_PATTERN = /(?<!\d)(?:\d{17}[\dXx]|\d{15})(?!\d)/g
const OUTPUT_NOISE_PATTERN = /个人简历|我的简历|求职简历|微信扫码|扫码|直聘举报|职位分享|APP\s*下载|分享|举报|直聘/gi
const OUTPUT_NOISE_TEST_PATTERN = /个人简历|我的简历|求职简历|微信扫码|扫码|直聘举报|职位分享|APP\s*下载|分享|举报|直聘/i

function normalizeLines(raw: string) {
  return raw
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
}

function removeJobNoiseLines(raw: string) {
  const strongNoiseTerms = [
    '微信扫码',
    '扫码',
    '直聘举报',
    '职位分享',
    '职位推荐',
    '相似职位',
    '看过该职位的人还看了',
    'BOSS安全提示',
    '隐私政策',
    '用户协议',
    'APP下载',
  ]
  const shortNoiseTerms = new Set([
    '直聘',
    '分享',
    '举报',
    'APP',
    '下载',
    '登录',
    '注册',
    '首页',
    '消息',
    '我的',
    '公司',
    '反馈',
    '立即沟通',
    '继续沟通',
    '感兴趣',
    '收藏',
    '投递',
  ])
  const seen = new Set<string>()
  const cleaned: string[] = []

  normalizeLines(raw).forEach((originalLine) => {
    let line = originalLine
    strongNoiseTerms.forEach((term) => {
      line = line.replaceAll(term, ' ')
    })
    line = line
      .replace(/(?:BOSS)?直聘/g, ' ')
      .replace(/APP\s*下载/gi, ' ')
      .replace(/分享|举报/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (line.length < 2) return
    if (shortNoiseTerms.has(line.replace(/\s+/g, ''))) return
    if (seen.has(line)) return
    seen.add(line)
    cleaned.push(line)
  })

  return cleaned.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function sanitizeJobText(raw: string): string {
  const normalized = normalizeLines(raw).join('\n')
  const startHeadings = ['职位描述', '岗位职责', '任职要求', '工作内容', '职位详情']
  const endHeadings = ['公司介绍', '工作地址', '工商信息', '相似职位', '推荐职位']
  const startIndexes = startHeadings
    .map((heading) => normalized.indexOf(heading))
    .filter((index) => index >= 0)
  const start = startIndexes.length ? Math.min(...startIndexes) : 0
  const endIndexes = endHeadings
    .map((heading) => normalized.indexOf(heading, start + 4))
    .filter((index) => index > start)
  const end = endIndexes.length ? Math.min(...endIndexes) : normalized.length
  const bounded = normalized.slice(start, end)
  const cleaned = removeJobNoiseLines(bounded).slice(0, 4000)

  if (cleaned.length >= 50) return cleaned
  const fallbackSource = normalized.slice(0, 2000)
  const fallbackEndIndexes = endHeadings
    .map((heading) => fallbackSource.indexOf(heading))
    .filter((index) => index > 0)
  const fallbackEnd = fallbackEndIndexes.length
    ? Math.min(...fallbackEndIndexes)
    : fallbackSource.length
  return removeJobNoiseLines(fallbackSource.slice(0, fallbackEnd)).slice(0, 2000)
}

export function sanitizeResumeText(raw: string): string {
  const identityLinePattern = /^(?:姓名|名字|电话|手机|手机号|联系方式|邮箱|电子邮箱|身份证(?:号)?|住址|地址)\s*[：:]/i
  const resumeTitlePattern = /个人简历|我的简历|求职简历/i

  const lines = normalizeLines(raw)
    .filter((line) => {
      if (!line) return false
      if (identityLinePattern.test(line)) return false
      if (resumeTitlePattern.test(line)) return false
      return true
    })
    .map((line) => line
      .replace(EMAIL_PATTERN, '')
      .replace(PHONE_PATTERN, '')
      .replace(ID_CARD_PATTERN, '')
      .replace(/(?:电话|手机|手机号|邮箱|电子邮箱|身份证(?:号)?)\s*[：:]?\s*/gi, '')
      .replace(/[｜|]\s*[｜|]+/g, ' ')
      .trim())
    .filter((line) => line.length >= 2)

  const sectionHeadings = new Set([
    '教育背景',
    '项目经历',
    '工作经历',
    '实习经历',
    '专业技能',
    '技能栈',
    '个人优势',
    '自我评价',
    '求职意向',
  ])
  if (
    lines[0]
    && /^[\u4e00-\u9fa5·]{2,5}$/.test(lines[0])
    && !sectionHeadings.has(lines[0])
  ) {
    lines.shift()
  }

  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 6000)
}

function anonymizeResumeCompanies(resume: string) {
  return resume
    .replace(
      /[\u4e00-\u9fa5A-Za-z0-9（）()·&]{2,30}(?:网络科技|信息科技|科技|互联网|软件|电子商务|集团|股份)(?:有限责任公司|有限公司|公司)?/g,
      '某互联网公司',
    )
    .replace(
      /[\u4e00-\u9fa5A-Za-z0-9（）()·&]{2,30}(?:有限责任公司|有限公司)/g,
      '某段实习经历',
    )
    .replace(/(?:任职于|实习于|就职于)\s*[\u4e00-\u9fa5A-Za-z0-9（）()·&]{2,30}/g, '有一段相关实习实践')
}

function sanitizeVoiceProfileText(raw: string) {
  return anonymizeResumeCompanies(
    sanitizeResumeText(raw)
      .replace(/您好[，,]?\s*我是应届生[，,。]?/g, '')
      .trim(),
  ).slice(0, 3000)
}

export function sanitizeGeneratedText(text: string): string {
  return text
    .replace(/```(?:json)?|```/gi, '')
    .replace(/^\s*"(?:natural|project|safe|concise|technical|proactive)"\s*:\s*"?/gim, '')
    .replace(/^\s*[{}]\s*$/gm, '')
    .replace(EMAIL_PATTERN, '')
    .replace(PHONE_PATTERN, '')
    .replace(ID_CARD_PATTERN, '')
    .replace(OUTPUT_NOISE_PATTERN, '')
    .replace(
      /我(?:曾|之前)?在[\u4e00-\u9fa5A-Za-z0-9（）()·&]{2,30}(?:有限责任公司|有限公司|公司|集团|股份)实习(?:过)?/g,
      '我有过相关实习实践',
    )
    .replace(/您好[，,]?\s*我是应届生[，,。]?\s*/g, '您好，')
    .replace(/(?:我是|我叫)\s*[\u4e00-\u9fa5·]{2,4}(?=[，,。；;])/g, '')
    .replace(/(?:电话|手机|手机号|邮箱|电子邮箱)\s*[：:]?\s*(?=[，,。；;\s]|$)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[，,]{2,}/g, '，')
    .replace(/[，,；;：:]+(?=[。！？])/g, '')
    .replace(/。[，,]/g, '。')
    .replace(/。{2,}/g, '。')
    .replace(/\s+([，。！？；：])/g, '$1')
    .trim()
}

function containsSensitiveGeneratedText(text: string) {
  const hasPhone = /(?<!\d)1[3-9]\d{9}(?!\d)/.test(text)
  const hasEmail = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)
  const hasIdCard = /(?<!\d)(?:\d{17}[\dXx]|\d{15})(?!\d)/.test(text)
  return hasPhone || hasEmail || hasIdCard || OUTPUT_NOISE_TEST_PATTERN.test(text)
}

function sanitizeGreetingItems(greetings: GreetingItem[]) {
  let filteredSensitiveContent = false
  const items = greetings.map((greeting) => {
    if (containsSensitiveGeneratedText(greeting.content)) {
      filteredSensitiveContent = true
    }
    const content = sanitizeGeneratedText(greeting.content)
    return {
      title: greeting.title,
      content: content || '生成结果异常，请重新生成。',
    }
  })
  return { items, filteredSensitiveContent }
}

async function loadLastJobContext(): Promise<StoredJobContext> {
  if (!canUseChromeStorage()) return { jd: '', url: '', time: 0 }
  const values = await chrome.storage.local.get([
    LAST_JD_STORAGE_KEY,
    LAST_JD_URL_STORAGE_KEY,
    LAST_JD_TIME_STORAGE_KEY,
  ])
  return {
    jd: typeof values[LAST_JD_STORAGE_KEY] === 'string'
      ? values[LAST_JD_STORAGE_KEY]
      : '',
    url: typeof values[LAST_JD_URL_STORAGE_KEY] === 'string'
      ? values[LAST_JD_URL_STORAGE_KEY]
      : '',
    time: typeof values[LAST_JD_TIME_STORAGE_KEY] === 'number'
      ? values[LAST_JD_TIME_STORAGE_KEY]
      : 0,
  }
}

async function saveLastJobContext(jd: string, url = location.href): Promise<void> {
  if (!canUseChromeStorage()) throw new Error('Chrome Storage is unavailable')
  await chrome.storage.local.set({
    [LAST_JD_STORAGE_KEY]: jd,
    [LAST_JD_URL_STORAGE_KEY]: url,
    [LAST_JD_TIME_STORAGE_KEY]: Date.now(),
  })
}

async function clearLastJobContext(): Promise<void> {
  if (!canUseChromeStorage()) throw new Error('Chrome Storage is unavailable')
  await chrome.storage.local.remove([
    LAST_JD_STORAGE_KEY,
    LAST_JD_URL_STORAGE_KEY,
    LAST_JD_TIME_STORAGE_KEY,
  ])
}

async function saveLastGreetings(greetings: GreetingItem[]): Promise<void> {
  if (!canUseChromeStorage()) return
  await chrome.storage.local.set({ [LAST_GREETINGS_STORAGE_KEY]: greetings })
}

async function loadLastGreetings(): Promise<GreetingItem[]> {
  if (!canUseChromeStorage()) return []
  const values = await chrome.storage.local.get(LAST_GREETINGS_STORAGE_KEY)
  const greetings = values[LAST_GREETINGS_STORAGE_KEY]
  if (!Array.isArray(greetings)) return []
  const titleMap: Record<string, string> = {
    简洁自然版: '吸睛自然版',
    技术匹配版: '项目经历版',
    积极沟通版: '稳妥礼貌版',
  }
  return greetings
    .filter((item): item is GreetingItem => (
      typeof item?.title === 'string' && typeof item?.content === 'string'
    ))
    .map((item) => ({
      title: titleMap[item.title] || item.title,
      content: item.content,
    }))
}

async function saveLastChat(chatHistory: string): Promise<void> {
  if (!canUseChromeStorage()) return
  await chrome.storage.local.set({ [LAST_CHAT_STORAGE_KEY]: chatHistory })
}

async function loadLastChat(): Promise<string> {
  if (!canUseChromeStorage()) return ''
  const values = await chrome.storage.local.get(LAST_CHAT_STORAGE_KEY)
  return typeof values[LAST_CHAT_STORAGE_KEY] === 'string'
    ? values[LAST_CHAT_STORAGE_KEY]
    : ''
}

async function loadVoiceProfile(): Promise<VoiceProfile> {
  if (canUseChromeStorage()) {
    const values = await chrome.storage.local.get(VOICE_PROFILE_STORAGE_KEY)
    const profile = values[VOICE_PROFILE_STORAGE_KEY] as Partial<VoiceProfile> | undefined
    return {
      examples: typeof profile?.examples === 'string' ? profile.examples : '',
      emphasis: typeof profile?.emphasis === 'string' ? profile.emphasis : '',
    }
  }

  try {
    const raw = localStorage.getItem(VOICE_PROFILE_STORAGE_KEY)
    if (!raw) return { examples: '', emphasis: '' }
    const profile = JSON.parse(raw) as Partial<VoiceProfile>
    return {
      examples: typeof profile.examples === 'string' ? profile.examples : '',
      emphasis: typeof profile.emphasis === 'string' ? profile.emphasis : '',
    }
  } catch {
    return { examples: '', emphasis: '' }
  }
}

async function saveVoiceProfile(profile: VoiceProfile): Promise<void> {
  if (canUseChromeStorage()) {
    await chrome.storage.local.set({ [VOICE_PROFILE_STORAGE_KEY]: profile })
    return
  }
  localStorage.setItem(VOICE_PROFILE_STORAGE_KEY, JSON.stringify(profile))
}

async function clearVoiceProfile(): Promise<void> {
  if (canUseChromeStorage()) {
    await chrome.storage.local.remove(VOICE_PROFILE_STORAGE_KEY)
    return
  }
  localStorage.removeItem(VOICE_PROFILE_STORAGE_KEY)
}

function createMockGreetings(): GreetingItem[] {
  return [
    {
      title: '吸睛自然版',
      content: '这个岗位方向和我最近做的项目比较接近，所以第一眼就比较感兴趣。我最近一直在做 AI 工具和前端实践，也在持续补工程化能力，想进一步了解一下团队主要负责的业务内容。',
    },
    {
      title: '项目经历版',
      content: '我最近做过一个和求职场景相关的 AI 浏览器插件，从需求拆解、页面适配到 AI 接口接入都有完整实践。看到这个岗位后觉得方向上有一定关联，想进一步了解岗位具体要求。',
    },
    {
      title: '稳妥礼貌版',
      content: '您好，我对这个岗位比较感兴趣，也有一些相关项目和实践基础。虽然还有需要继续提升的地方，但我学习和迭代比较积极，如果方便的话，希望能进一步沟通岗位内容和团队方向。',
    },
  ]
}

function createMockReplies(): GreetingItem[] {
  return [
    {
      title: '简洁版',
      content: '好的，感谢您的介绍。我对这个岗位比较感兴趣，想进一步了解一下具体工作内容和团队分工。',
    },
    {
      title: '稳妥版',
      content: '感谢您的回复。结合目前了解到的信息，我觉得岗位方向与我的经历有一定匹配，方便的话想再确认一下日常职责和团队协作方式。',
    },
    {
      title: '积极版',
      content: '好的，谢谢您的回复。我对这个机会比较感兴趣，也愿意进一步沟通。您方便时可以继续介绍岗位重点，我也可以补充相关项目经历。',
    },
  ]
}

function isJobMatchQuestion(question: string) {
  return /适合我吗|匹配吗|匹配度|值得投吗|我能投吗|我的简历适合吗/.test(question)
}

function hasJobMatchScore(content: string) {
  const match = content.match(/岗位匹配度\s*[：:]\s*(\d{1,3})\s*\/\s*100/)
  if (!match) return false
  const score = Number(match[1])
  return score >= 0 && score <= 100
}

function createMockJobMatchAnswer(): GreetingItem[] {
  return [{
    title: '岗位匹配度分析',
    content: `岗位匹配度：65/100

匹配结论：
仅根据当前简历和岗位 JD 初步看，候选人与该岗位存在一定相关性，但核心要求还需要进一步核实。

主要匹配点：
1. 简历中有相关项目或技术实践，可作为沟通基础。
2. 岗位要求中的部分能力与简历方向存在交集。
3. 已有经历可以用于说明问题解决和项目落地能力。

主要差距：
1. JD 中部分核心技能在简历中体现不够明确。
2. 相关业务经验或岗位年限需要进一步确认。

建议突出：
1. 与岗位技术栈最接近的项目经历。
2. 独立解决问题、接口联调、项目落地能力。

沟通建议：
建议沟通，但需要在聊天或面试中重点确认岗位技术栈、工作内容和团队要求。`,
  }]
}

function createMockJobAnswer(question: string): GreetingItem[] {
  if (isJobMatchQuestion(question)) return createMockJobMatchAnswer()
  if (/外包|驻场|派遣|OD|项目制/i.test(question)) {
    return [{
      title: '岗位分析',
      content: `初步判断：
仅根据当前JD初步判断，暂时不能确认是否属于外包或驻场。如果岗位描述强调客户现场、项目交付、驻点支持或用工主体不明确，则存在相关可能，需要进一步核实。

判断依据：
1. 是否明确写出实际办公地点和所属团队。
2. 招聘公司、合同主体和实际服务公司是否一致。
3. 是否频繁出现客户现场、驻场、派遣或项目制等表述。

需要向 HR 核实：
1. 劳动合同和哪家公司签？
2. 五险一金由谁缴纳？
3. 工作地点是在公司内部还是客户现场？
4. 是否属于 OD、外包、派遣或项目制？

建议：
建议继续沟通，但在面试前确认用工主体、办公地点和实际汇报关系。`,
    }]
  }
  if (/适合|匹配|合适/.test(question)) {
    return [{
      title: '岗位分析',
      content: `匹配点：
1. 可以对照JD中的核心技能，确认是否与已有项目实践重合。
2. 如果过往经历包含类似业务场景，可作为沟通重点。

不足或风险：
1. 仅根据当前JD，无法确认团队实际技术栈和职责边界。
2. 对未覆盖的技能要求，需要向HR确认是否属于硬性条件。

建议沟通重点：
1. 强调最相关的项目职责和实际产出。
2. 询问岗位最核心的能力要求及入职后的主要任务。

结论：
谨慎沟通。建议先确认关键要求，再判断是否进入后续流程。`,
    }]
  }
  if (/问\s*HR|问HR|哪些问题|怎么问|问什么/.test(question)) {
    return [{
      title: '岗位分析',
      content: `可以问 HR：
1. 这个岗位入职后的核心职责和优先目标是什么？
2. 团队规模、汇报对象和协作方式是怎样的？
3. 劳动合同主体、办公地点和五险一金如何安排？
4. 面试流程以及最看重的能力有哪些？

更自然的问法：
您好，我对这个岗位比较感兴趣，想进一步了解一下入职后的主要工作、团队分工和办公安排。另外也想确认合同主体及后续面试流程，方便时辛苦您介绍一下。`,
    }]
  }
  return [{
    title: '岗位分析',
    content: `初步判断：
仅根据当前JD初步判断，关于“${question || '这个岗位'}”还需要结合实际职责进一步确认。

依据：
当前能参考的信息只有已保存的岗位描述和脱敏简历，无法核实公司外部信息。

需要核实：
建议向HR确认团队归属、用工主体、办公地点、核心职责和考核方式。

建议：
可以继续沟通，但对JD中表述不清楚的部分应在面试前逐项确认。`,
  }]
}

function getJobQuestionTemplate(question: string) {
  if (isJobMatchQuestion(question)) {
    return `请根据以下【已脱敏简历】和【岗位 JD】分析这个岗位是否适合候选人，并给出岗位匹配度评分。

请严格按以下格式输出：

岗位匹配度：xx/100

匹配结论：
用 2—3 句话说明整体判断。结论必须克制，不要绝对化。

主要匹配点：
1. ...
2. ...
3. ...

主要差距：
1. ...
2. ...

建议突出：
1. ...
2. ...

沟通建议：
建议沟通 / 谨慎沟通 / 暂不建议，并用 1—2 句话说明原因。

评分标准：
90—100：高度匹配，核心技能、项目经验、岗位方向基本一致。
75—89：较匹配，主要技能或项目方向相符，但有少量补足点。
60—74：一般匹配，有部分相关经验，但核心要求不完全对应。
40—59：偏弱匹配，只有少量技能或经历相关。
0—39：不匹配，岗位核心要求与简历差距较大。

评分必须基于简历和岗位 JD，不得因为薪资、公司规模或用户求职意愿提高分数。信息不足时应保守评分，并明确说明“仅根据当前简历和 JD 初步判断”。`
  }
  if (/外包|驻场|派遣|OD|项目制/i.test(question)) {
    return `请严格使用以下纯文本结构：
初步判断：
用 2—3 句话说明倾向，但不要绝对化。

判断依据：
1. ...
2. ...
3. ...

需要向 HR 核实：
1. 劳动合同和哪家公司签？
2. 五险一金由谁缴纳？
3. 工作地点是在公司内部还是客户现场？
4. 是否属于 OD、外包、派遣或项目制？

建议：
给出一句简短建议，例如“建议继续沟通，但在面试前确认用工主体。”`
  }
  if (/适合|匹配|合适/.test(question)) {
    return `请严格使用以下纯文本结构：
匹配点：
1. ...
2. ...

不足或风险：
1. ...
2. ...

建议沟通重点：
1. ...
2. ...

结论：
建议沟通 / 谨慎沟通 / 暂不建议。`
  }
  if (/问\s*HR|问HR|哪些问题|怎么问|问什么/.test(question)) {
    return `请严格使用以下纯文本结构：
可以问 HR：
1. ...
2. ...
3. ...
4. ...

更自然的问法：
给出一段可以直接发给 HR 的话。`
  }
  return `请使用不超过 5 个小段的纯文本回答，优先包含：
初步判断：
依据：
需要核实：
建议：`
}

function sanitizeJobAnalysisText(raw: string) {
  return raw
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, '')
    .replace(/\*\*/g, '')
    .replace(/[|]/g, ' ')
    .replace(/(?:根据|结合|据)?\s*(?:公开可查信息|公开资料|公开信息|行业公开资料)(?:显示|来看|判断)?/gi, '仅根据当前JD初步判断')
    .replace(/华为招聘惯例|通常情况下华为/gi, '当前JD信息')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function extractJsonPayload(value: string) {
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  const source = fenced || value
  const start = source.indexOf('{')
  const end = source.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('返回内容不是有效 JSON')
  return JSON.parse(source.slice(start, end + 1)) as {
    concise?: unknown
    technical?: unknown
    proactive?: unknown
    natural?: unknown
    project?: unknown
    safe?: unknown
  }
}

async function generateGreetingWithAi(
  resume: string,
  jobDescription: string,
  styleInstruction: string,
  voiceProfile: VoiceProfile,
  config: AiConfig,
): Promise<GreetingItem[]> {
  const endpoint = getAiEndpoint(config)
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.6,
      max_tokens: 800,
      messages: [
        {
          role: 'system',
          content: `你是一个求职沟通话术助手。你的任务不是写正式求职信，而是生成适合招聘平台首次联系 HR 的自然短消息。你要尽量模仿用户提供的个人表达风格，但不能照抄样例，不能输出隐私信息，不能编造经历。

核心目标：
1. 第一眼不像模板；
2. 第一处表达要吸引 HR 点开；
3. 真诚比堆技术栈更重要；
4. 只选择 1—2 个最相关的匹配点；
5. 可以提到“最近做过相关项目”“近期在持续学习和实践”“对岗位方向感兴趣”；
6. 不要机械罗列技术栈，技术关键词最多使用 1—2 个，且必须与岗位强相关；
7. 不要直接点出具体实习公司名；
8. 不要输出手机号、邮箱、姓名、身份证号等隐私信息；
9. 不要过度自夸；
10. 不要卑微；
11. 不要说“我非常优秀”“十分匹配”这类空话；
12. 语气要像真实求职者主动沟通；
13. 如果用户提供了表达样例，只学习其语气、节奏、开头习惯和真诚感，不得复制原句；
14. 不得编造简历中没有的经历、项目、学历、公司、技能或年限；
15. 不要写成技术关键词匹配报告，也不要照抄岗位 JD。`,
        },
        {
          role: 'user',
          content: `请根据以下信息生成三版适合 BOSS 直聘首次联系 HR 的打招呼语。

【生成目标】
- 第一行要自然、有辨识度，避免“您好，我是应届生”这种模板开头；
- 不要堆技术栈，最多提 1—2 个与岗位强相关的关键词；
- 不要直接点出具体实习公司名；
- 可以概括提到项目经历、实习实践、近期学习、对岗位方向的兴趣；
- 优先表达为什么关注这个岗位、最近做过什么相关实践、愿意进一步了解岗位；
- 真诚、自然、克制，不要过度自夸或卑微；
- 每条 60—120 字，适合直接发给 HR；
- 如果有表达样例，只模仿语气和节奏，不得照搬原文；
- 不得编造简历中没有的信息；
- 输出必须是 JSON：
{
  "natural": "吸睛自然版",
  "project": "项目经历版",
  "safe": "稳妥礼貌版"
}

【用户临时风格要求】
${styleInstruction || '无'}

【用户真实表达样例】
${voiceProfile.examples || '无'}

【用户希望强调的部分】
${voiceProfile.emphasis || '无'}

【已脱敏简历】
${resume}

【岗位JD】
${jobDescription}`,
        },
      ],
    }),
  })

  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  let data: {
    choices?: Array<{ message?: { content?: string } }>
  }
  try {
    data = await response.json()
  } catch {
    throw new Error('响应 JSON 解析失败')
  }

  const rawContent = data.choices?.[0]?.message?.content?.trim()
  if (!rawContent) throw new Error('返回内容为空')

  try {
    const parsed = extractJsonPayload(rawContent)
    if (
      typeof parsed.natural === 'string'
      && typeof parsed.project === 'string'
      && typeof parsed.safe === 'string'
    ) {
      return [
        { title: '吸睛自然版', content: parsed.natural.trim() },
        { title: '项目经历版', content: parsed.project.trim() },
        { title: '稳妥礼貌版', content: parsed.safe.trim() },
      ]
    }
  } catch {
    const sections = rawContent
      .split(/(?=吸睛自然版|项目经历版|稳妥礼貌版)/)
      .map((section) => section.trim())
      .filter(Boolean)
      .map((section) => {
        const match = section.match(/^(吸睛自然版|项目经历版|稳妥礼貌版)[：:\s-]*(.+)$/s)
        return match ? { title: match[1], content: match[2].trim() } : null
      })
      .filter((item): item is GreetingItem => Boolean(item?.content))
    if (sections.length >= 3) return sections.slice(0, 3)
  }

  throw new Error('返回内容无法解析')
}

function parseReplyJson(rawContent: string): GreetingItem[] {
  const parsed = extractJsonPayload(rawContent) as {
    concise?: unknown
    steady?: unknown
    proactive?: unknown
  }
  if (
    typeof parsed.concise !== 'string'
    || typeof parsed.steady !== 'string'
    || typeof parsed.proactive !== 'string'
  ) {
    throw new Error('返回内容无法解析')
  }
  return [
    { title: '简洁版', content: parsed.concise.trim() },
    { title: '稳妥版', content: parsed.steady.trim() },
    { title: '积极版', content: parsed.proactive.trim() },
  ]
}

export async function generateNextReplyWithAI(
  resume: string,
  jd: string,
  chatHistory: string,
  userIntent: string,
  apiConfig: AiConfig,
): Promise<GreetingItem[]> {
  const endpoint = getAiEndpoint(apiConfig)
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiConfig.apiKey}`,
    },
    body: JSON.stringify({
      model: apiConfig.model,
      temperature: 0.55,
      max_tokens: 700,
      messages: [
        {
          role: 'system',
          content: '你是招聘平台沟通助手。根据已脱敏简历、岗位JD和聊天记录，生成求职者下一句回复。不得编造经历，不得输出姓名、手机号、邮箱等隐私；语气自然、有边界、不卑微、不过度热情，内容应可直接发给HR。只返回JSON：{"concise":"","steady":"","proactive":""}。',
        },
        {
          role: 'user',
          content: `【已脱敏简历】\n${resume}\n\n【岗位JD】\n${jd}\n\n【聊天记录】\n${chatHistory}\n\n【我的回复意图】\n${userIntent || '未指定，请根据上下文自然回复'}`,
        },
      ],
    }),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  let data: { choices?: Array<{ message?: { content?: string } }> }
  try {
    data = await response.json()
  } catch {
    throw new Error('响应 JSON 解析失败')
  }
  const content = data.choices?.[0]?.message?.content?.trim()
  if (!content) throw new Error('返回内容为空')
  return parseReplyJson(content)
}

export async function askJobWithAI(
  resume: string,
  jd: string,
  question: string,
  apiConfig: AiConfig,
  onDelta?: (content: string) => void,
): Promise<AskJobResult> {
  const endpoint = getAiEndpoint(apiConfig)
  const matchMode = isJobMatchQuestion(question)
  const messages = [
    {
      role: 'system',
      content: matchMode
        ? `你是一个求职岗位匹配度分析助手。你只能根据用户提供的已脱敏简历和岗位 JD 判断匹配程度。你不能编造用户没有的经历，不能臆测公司内部情况，不能声称自己联网查询了信息。你的判断要克制、具体、可执行。输出必须适合浏览器插件小窗口阅读。

必须遵守：
1. 不使用 Markdown 表格；
2. 不使用 emoji；
3. 不使用复杂标题层级；
4. 不说“根据公开资料”“公开可查”等联网表述；
5. 不输出手机号、邮箱、姓名等隐私信息；
6. 不编造简历中没有的项目、公司、学历、技能、年限；
7. 评分必须基于简历与 JD 的实际对应关系；
8. 不得因为岗位薪资高、公司规模大或用户想投就提高评分；
9. 如果信息不足，要保守评分并说明“仅根据当前简历和 JD 初步判断”；
10. 必须输出具体的整数分数，例如“岗位匹配度：72/100”。`
        : `你是一个求职岗位分析助手。你没有联网搜索能力，只能根据用户提供的已脱敏简历和岗位JD进行初步分析，不能声称自己查询了公开资料，不能编造公司信息，不能把不确定的信息说成事实。输出要适合浏览器插件小窗口阅读，必须简短、清晰、自然。

必须遵守：
1. 不要使用 Markdown 表格；
2. 不要使用 emoji；
3. 不要使用复杂标题层级；
4. 不要使用分割线；
5. 不要输出“根据公开可查信息”“结合公开资料”“结合公开信息”“行业公开资料显示”等表述；
6. 不要基于公司名称推测招聘惯例；
7. 不要做绝对判断，风险判断必须使用“可能”“倾向于”“需要核实”等表达；
8. 内容控制在 400—800 字，不要超过 5 个小段；
9. 只输出用户真正需要的判断和建议；
10. 信息不足时必须明确说“仅根据当前JD初步判断”；
11. 不得输出姓名、手机号、邮箱、身份证号等个人隐私。`,
    },
    {
      role: 'user',
      content: `请回答用户的岗位问题。

${getJobQuestionTemplate(question)}

【已脱敏简历】
${resume}

【岗位JD】
${jd}

【用户问题】
${question}`,
    },
  ]
  const request = async (stream: boolean) => fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiConfig.apiKey}`,
    },
    body: JSON.stringify({
      model: apiConfig.model,
      temperature: 0.25,
      max_tokens: 800,
      stream,
      messages,
    }),
  })

  try {
    const response = await request(true)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    if (!response.body) throw new Error('浏览器不支持流式响应')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let fullContent = ''
    let done = false
    let completed = false
    let finishReason = ''

    while (!done) {
      const chunk = await reader.read()
      done = chunk.done
      buffer += decoder.decode(chunk.value || new Uint8Array(), { stream: !done })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload) continue
        if (payload === '[DONE]') {
          completed = true
          continue
        }
        try {
          const data = JSON.parse(payload) as {
            choices?: Array<{
              delta?: { content?: string }
              finish_reason?: string | null
            }>
          }
          const delta = data.choices?.[0]?.delta?.content
          const reason = data.choices?.[0]?.finish_reason
          if (reason) {
            finishReason = reason
            completed = true
          }
          if (delta) {
            fullContent += delta
            onDelta?.(sanitizeJobAnalysisText(fullContent))
          }
        } catch {
          // A partial SSE event remains buffered until the next chunk.
        }
      }
    }

    if (!completed) throw new Error('流式响应未正常结束')
    if (finishReason === 'length') throw new Error('流式内容被截断')
    const content = sanitizeJobAnalysisText(fullContent)
    if (!content) throw new Error('流式返回内容为空')
    if (matchMode && !hasJobMatchScore(content)) {
      throw new Error('流式结果缺少岗位匹配度评分')
    }
    return { items: [{ title: '岗位分析', content }], mode: 'stream' }
  } catch {
    onDelta?.('流式响应不可用，正在切换普通生成...')
  }

  const response = await request(false)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  let data: {
    choices?: Array<{
      message?: { content?: string }
      finish_reason?: string | null
    }>
  }
  try {
    data = await response.json()
  } catch {
    throw new Error('响应 JSON 解析失败')
  }
  if (data.choices?.[0]?.finish_reason === 'length') {
    throw new Error('返回内容因长度限制被截断')
  }
  const content = sanitizeJobAnalysisText(data.choices?.[0]?.message?.content || '')
  if (!content) throw new Error('返回内容为空')
  if (matchMode && !hasJobMatchScore(content)) {
    throw new Error('返回结果缺少岗位匹配度评分')
  }
  onDelta?.(content)
  return { items: [{ title: '岗位分析', content }], mode: 'non-stream' }
}

function applyStyles(element: HTMLElement, styles: Partial<CSSStyleDeclaration>) {
  Object.assign(element.style, styles)
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Partial<CSSStyleDeclaration>,
) {
  const element = document.createElement(tag)
  applyStyles(element, { all: 'initial', boxSizing: 'border-box', ...styles })
  return element
}

function normalizeText(value: string) {
  return value
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function getElementText(element: Element) {
  const clone = element.cloneNode(true) as HTMLElement
  clone.querySelector(`#${WIDGET_ID}`)?.remove()
  clone.querySelectorAll('script, style, noscript, svg').forEach((node) => node.remove())
  return normalizeText(clone.innerText || clone.textContent || '')
}

function isBossJobDetailPage() {
  return location.hostname.includes('zhipin.com')
    && location.pathname.includes('/job_detail/')
}

function isBossSearchJobsPage() {
  return location.hostname.includes('zhipin.com')
    && location.pathname.includes('/web/geek/jobs')
}

function isBossChatPage() {
  return location.hostname.includes('zhipin.com')
    && location.pathname.includes('/web/geek/chat')
}

function cleanBossExtractedText(raw: string) {
  const pluginLabels = new Set([
    'AI 求职助手',
    '打招呼',
    '聊下去',
    '问岗位',
    '设置',
    '生成打招呼语',
    '读取当前岗位',
  ])
  const pageActionLabels = new Set([
    '微信扫码分享',
    '微信扫码',
    '举报',
    '收藏',
    '立即沟通',
    '继续沟通',
    '分享',
    'APP',
    '下载',
  ])
  const seen = new Set<string>()
  const lines: string[] = []

  normalizeLines(raw).forEach((originalLine) => {
    const line = originalLine
      .replace(/微信扫码分享|微信扫码|立即沟通|继续沟通|APP\s*下载|举报|收藏|分享|下载/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (line.length < 2) return
    if (pluginLabels.has(line) || pageActionLabels.has(line)) return
    if (seen.has(line)) return
    seen.add(line)
    lines.push(line)
  })

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000)
}

function isVisibleElement(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  const style = window.getComputedStyle(element)
  return rect.width > 200
    && rect.height > 100
    && style.display !== 'none'
    && style.visibility !== 'hidden'
    && style.opacity !== '0'
}

const CHAT_NOISE_LINES = new Set([
  '查看职位',
  '你与该职位竞争者PK情况',
  '查看详细分析',
  '发简历',
  '换电话',
  '换微信',
  '按Enter键发送',
  '按Ctrl+Enter键换行',
  '发送',
  '更多',
  '表情',
  '图片',
  '常用语',
])

function cleanChatHistoryText(raw: string) {
  const seen = new Set<string>()
  const lines: string[] = []
  normalizeLines(raw).forEach((originalLine) => {
    const line = originalLine
      .replace(/\[送达\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (line.length < 2) return
    if (CHAT_NOISE_LINES.has(line)) return
    if (/^(搜索30天内的联系人|未读|新招呼|仅沟通)$/.test(line)) return
    if (/^(按Enter键发送|按Ctrl\+Enter键换行)/i.test(line)) return
    if (line.includes('你与该职位竞争者PK情况')) return
    if (seen.has(line)) return
    seen.add(line)
    lines.push(line)
  })
  return lines.join('\n').replace(/\n{2,}/g, '\n').trim().slice(0, 5000)
}

function scoreChatCandidate(element: HTMLElement) {
  const text = normalizeText(element.innerText || '')
  const rect = element.getBoundingClientRect()
  let score = 0

  if (rect.left > window.innerWidth * 0.3) score += 30
  if (rect.width > window.innerWidth * 0.35) score += 20
  if (rect.height > 400) score += 20
  if (text.includes('发送')) score += 20
  if (text.includes('发简历')) score += 20
  if (text.includes('换电话')) score += 15
  if (text.includes('换微信')) score += 15
  if (text.includes('按Enter键发送')) score += 25
  if (text.includes('按Ctrl+Enter键换行')) score += 25
  if (text.includes('查看职位')) score += 20
  if (text.includes('招聘HR') || text.includes('招聘者')) score += 10
  if (text.includes('您好')) score += 10
  if (text.includes('感兴趣')) score += 10
  if (text.includes('希望')) score += 5
  if (/\d{2}:\d{2}/.test(text)) score += 10
  if (text.length > 100 && text.length < 5000) score += 20

  if (text.includes('搜索30天内的联系人')) score -= 60
  if (text.includes('未读') && text.includes('新招呼') && text.includes('仅沟通')) score -= 40
  if ((text.match(/招聘者/g) || []).length > 4) score -= 30
  if ((text.match(/招聘HR/g) || []).length > 4) score -= 30
  if ((text.match(/\[送达\]/g) || []).length > 6 && rect.left < window.innerWidth * 0.35) {
    score -= 40
  }
  if (rect.left < window.innerWidth * 0.25) score -= 80

  return score
}

function extractMessageBubbles(chatPanel: HTMLElement) {
  const panelRect = chatPanel.getBoundingClientRect()
  const panelMiddle = panelRect.left + panelRect.width / 2
  const candidates = Array.from(
    chatPanel.querySelectorAll('div, li, p, span'),
  ) as HTMLElement[]
  const messages: string[] = []
  const seen = new Set<string>()

  candidates.forEach((element) => {
    const rect = element.getBoundingClientRect()
    const style = window.getComputedStyle(element)
    if (
      rect.width < 20
      || rect.height < 16
      || rect.width > panelRect.width * 0.85
      || style.display === 'none'
      || style.visibility === 'hidden'
    ) return
    if (element.closest('button, textarea, input, [contenteditable="true"]')) return

    const text = cleanChatHistoryText(element.innerText || element.textContent || '')
    if (text.length < 2 || text.length > 600 || text.includes('\n')) return
    if (CHAT_NOISE_LINES.has(text) || /^\d{1,2}:\d{2}$/.test(text)) return
    const childHasSameText = Array.from(element.children).some((child) => (
      cleanChatHistoryText((child as HTMLElement).innerText || child.textContent || '') === text
    ))
    if (childHasSameText || seen.has(text)) return

    const role = rect.right < panelMiddle
      ? 'HR'
      : rect.left > panelMiddle
        ? '我'
        : ''
    seen.add(text)
    messages.push(role ? `${role}：${text}` : text)
  })

  return messages
}

export function extractBossChatHistoryText(): string {
  if (!isBossChatPage()) return ''
  const candidates = Array.from(
    document.querySelectorAll('div, section, main, article'),
  ) as HTMLElement[]
  const best = candidates
    .filter((element) => {
      if (element.id === WIDGET_ID || element.closest(`#${WIDGET_ID}`)) return false
      const rect = element.getBoundingClientRect()
      const style = window.getComputedStyle(element)
      return rect.width > 300
        && rect.height > 200
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && style.opacity !== '0'
    })
    .map((element) => ({ element, score: scoreChatCandidate(element) }))
    .filter((item) => item.score >= 60)
    .sort((left, right) => right.score - left.score)[0]?.element

  if (!best) return ''
  const bubbleText = cleanChatHistoryText(extractMessageBubbles(best).join('\n'))
  if (bubbleText.length >= 20) return bubbleText

  const panelText = cleanChatHistoryText(getElementText(best))
  return panelText.length >= 20 ? panelText : ''
}

function scoreDetailCandidate(element: HTMLElement) {
  const text = cleanBossExtractedText(element.innerText || '')
  const rect = element.getBoundingClientRect()
  let score = 0

  if (rect.left > window.innerWidth * 0.35) score += 30
  if (rect.width > 500) score += 15
  if (rect.height > 300) score += 15
  if (text.includes('职位描述')) score += 50
  if (text.includes('岗位说明')) score += 40
  if (text.includes('任职要求')) score += 40
  if (text.includes('岗位职责')) score += 40
  if (text.includes('工作职责')) score += 30
  if (text.includes('职位详情')) score += 30
  if (/\d{1,3}-\d{1,3}K/i.test(text)) score += 20
  if (/(上海|北京|深圳|广州|杭州|南京|成都|武汉|南昌|苏州|西安|长沙|重庆|天津)/.test(text)) score += 10
  if (/(经验不限|1-3年|3-5年|5-10年|10年以上)/.test(text)) score += 10
  if (/(大专|本科|硕士|博士|学历不限)/.test(text)) score += 10
  if (text.length > 300 && text.length < 5000) score += 20

  const salaryMatches = text.match(/\d{1,3}-\d{1,3}K/gi) || []
  if (salaryMatches.length > 3) score -= 50
  if (salaryMatches.length >= 4) score -= 30
  if ((text.match(/在招职位/g) || []).length > 1) score -= 20
  if ((text.match(/位BOSS/g) || []).length > 1) score -= 20
  if (text.includes('推荐职位')) score -= 30
  if (text.includes('相似职位')) score -= 30
  if (text.includes('看过该职位的人还看了')) score -= 30
  if (rect.left < window.innerWidth * 0.3) score -= 60

  return score
}

function extractSearchJobMetadata(textBeforeDescription: string) {
  const lines = normalizeLines(textBeforeDescription)
    .filter((line) => line.length >= 2)
    .slice(-20)
  const joined = lines.join(' ')
  const salary = joined.match(/\d{1,3}-\d{1,3}K(?:·\d+薪)?/i)?.[0] || ''
  const location = joined.match(/(上海|北京|深圳|广州|杭州|南京|成都|武汉|南昌|苏州|西安|长沙|重庆|天津)(?:·[\u4e00-\u9fa5]+)?/)?.[0] || ''
  const experience = joined.match(/经验不限|\d+-\d+年|10年以上/)?.[0] || ''
  const education = joined.match(/学历不限|大专|本科|硕士|博士/)?.[0] || ''
  const ignored = /招聘|薪资|经验|学历|职位描述|岗位|公司|沟通|收藏|举报|分享/
  const title = lines.find((line) => (
    line.length <= 40
    && !ignored.test(line)
    && !/\d{1,3}-\d{1,3}K/i.test(line)
    && (!location || !line.includes(location))
  )) || ''
  const fields = [
    title ? `岗位：${title}` : '',
    salary ? `薪资：${salary}` : '',
    location ? `地点：${location}` : '',
    experience ? `经验：${experience}` : '',
    education ? `学历：${education}` : '',
  ].filter(Boolean)
  return fields.join('\n')
}

export function extractBossSearchSelectedJobText(): string {
  const candidates = Array.from(
    document.querySelectorAll('div, section, main, article'),
  ) as HTMLElement[]
  const scored = candidates
    .filter(isVisibleElement)
    .map((element) => ({ element, score: scoreDetailCandidate(element) }))
    .sort((left, right) => right.score - left.score)
  const best = scored.find((item) => item.score >= 50)?.element
  if (!best) return ''

  const raw = getElementText(best)
  const startKeywords = [
    '职位描述',
    '岗位描述',
    '岗位职责',
    '岗位说明',
    '工作职责',
    '职位详情',
    '任职要求',
  ]
  const endKeywords = [
    '公司介绍',
    '工商信息',
    '公司地址',
    '工作地址',
    '相似职位',
    '推荐职位',
    '看过该职位的人还看了',
    '职位发布者',
    'BOSS安全提示',
    '竞争力分析',
  ]
  const startIndexes = startKeywords
    .map((keyword) => raw.indexOf(keyword))
    .filter((index) => index >= 0)
  const start = startIndexes.length ? Math.min(...startIndexes) : 0
  const endIndexes = endKeywords
    .map((keyword) => raw.indexOf(keyword, Math.max(start + 4, 1)))
    .filter((index) => index > start)
  const end = endIndexes.length
    ? Math.min(...endIndexes)
    : Math.min(raw.length, start + 4000)
  const metadata = extractSearchJobMetadata(raw.slice(0, start))
  const detailText = cleanBossExtractedText(raw.slice(start, end))
  const result = cleanBossExtractedText(
    [metadata, detailText].filter(Boolean).join('\n\n'),
  )

  if (result.length < 50) return ''
  const salaryMatches = result.match(/\d{1,3}-\d{1,3}K/gi) || []
  if (salaryMatches.length >= 4) return ''
  return result
}

function isVisibleJobDetailCandidate(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  const style = window.getComputedStyle(element)
  return rect.width > 300
    && rect.height > 200
    && style.display !== 'none'
    && style.visibility !== 'hidden'
    && style.opacity !== '0'
}

function scoreJobDetailCandidate(element: HTMLElement) {
  const text = getElementText(element)
  const rect = element.getBoundingClientRect()
  let score = 0

  if (text.includes('职位描述')) score += 60
  if (text.includes('职位要求')) score += 40
  if (text.includes('任职要求')) score += 40
  if (text.includes('岗位职责')) score += 35
  if (text.includes('岗位说明')) score += 35

  if (/\d{1,3}-\d{1,3}K/i.test(text)) score += 15
  if (/(上海|北京|深圳|广州|杭州|南京|成都|武汉|南昌|苏州|西安|长沙|重庆|天津)/.test(text)) score += 8
  if (/(经验不限|1-3年|3-5年|5-10年|10年以上)/.test(text)) score += 8
  if (/(大专|本科|硕士|博士|学历不限)/.test(text)) score += 8

  if (rect.width > 500) score += 15
  if (rect.height > 350) score += 15
  if (text.length > 300 && text.length < 5000) score += 20

  if (text.includes('公司基本信息')) score -= 50
  if (text.includes('查看全部职位')) score -= 30
  if (text.includes('下载App') || text.includes('下载APP')) score -= 40
  if (text.includes('找工作上BOSS直聘')) score -= 40
  if (text.includes('公司介绍') && !text.includes('职位描述')) score -= 30
  if (text.includes('首页') && text.includes('职位') && text.includes('公司')) score -= 30
  if (text.includes('感兴趣') && text.includes('继续沟通')) score -= 20
  if (text.includes('完善在线简历') && text.includes('新增附件简历')) score -= 20
  if (text.length > 8000) score -= 60

  return score
}

export function extractBossJobDetailText(): string {
  const candidates = Array.from(
    document.querySelectorAll('div, section, main, article'),
  ) as HTMLElement[]
  const best = candidates
    .filter((element) => {
      if (element.id === WIDGET_ID || element.closest(`#${WIDGET_ID}`)) return false
      return isVisibleJobDetailCandidate(element)
    })
    .map((element) => ({
      element,
      text: getElementText(element),
      score: scoreJobDetailCandidate(element),
    }))
    .filter((item) => item.score >= 60)
    .sort((left, right) => (
      right.score - left.score || left.text.length - right.text.length
    ))[0]

  if (!best) return ''

  const raw = best.text
  const startKeywords = [
    '职位描述',
    '岗位描述',
    '岗位职责',
    '岗位说明',
    '工作职责',
    '职位详情',
    '任职要求',
  ]
  const endKeywords = [
    '公司介绍',
    '工商信息',
    '公司地址',
    '工作地址',
    '相似职位',
    '推荐职位',
    '看过该职位的人还看了',
    'BOSS安全提示',
    '竞争力分析',
    '公司基本信息',
    '查看全部职位',
    '下载App',
    '下载APP',
  ]
  const startIndexes = startKeywords
    .map((keyword) => raw.indexOf(keyword))
    .filter((index) => index >= 0)
  if (!startIndexes.length) return ''

  const start = Math.min(...startIndexes)
  const endIndexes = endKeywords
    .map((keyword) => raw.indexOf(keyword, start + 4))
    .filter((index) => index > start)
  const end = endIndexes.length
    ? Math.min(...endIndexes)
    : Math.min(raw.length, start + 4000)
  const metadata = extractSearchJobMetadata(raw.slice(0, start))
  const detailText = cleanBossExtractedText(raw.slice(start, end))
  const result = cleanBossExtractedText(
    [metadata, detailText].filter(Boolean).join('\n\n'),
  ).slice(0, 4000)

  return result.length >= 50 ? result : ''
}

type JobReadSource =
  | 'job_detail'
  | 'search_selected_job'
  | 'failed'

interface JobReadResult {
  text: string
  source: JobReadSource
  message: string
}

function readCurrentJobText(): JobReadResult {
  if (isBossChatPage()) {
    return {
      text: '',
      source: 'failed',
      message: '当前是聊天页，不读取岗位详情；已保留上一次岗位内容。',
    }
  }

  if (isBossJobDetailPage()) {
    const text = cleanBossExtractedText(extractBossJobDetailText())
    if (text.length >= 50) {
      return {
        text,
        source: 'job_detail',
        message: `已读取独立岗位详情：${text.length} 字\n来源：独立岗位详情页`,
      }
    }
    return {
      text: '',
      source: 'failed',
      message: '未定位到职位描述卡片，请确认岗位详情已加载完成或手动输入 JD。',
    }
  }

  if (isBossSearchJobsPage()) {
    const text = extractBossSearchSelectedJobText()
    if (text.length >= 50) {
      return {
        text,
        source: 'search_selected_job',
        message: `已读取右侧当前岗位详情：${text.length} 字\n来源：搜索结果页右侧详情面板`,
      }
    }
    return {
      text: '',
      source: 'failed',
      message: '未读取到右侧岗位详情，请先点击左侧岗位卡片，确认右侧详情已加载。',
    }
  }

  return {
    text: '',
    source: 'failed',
    message: '当前页面不读取岗位详情，请前往岗位详情页或搜索结果页，或手动输入 JD。',
  }
}

function createField(labelText: string, placeholder: string) {
  const wrapper = createElement('div', {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  })
  const label = createElement('span', {
    display: 'block',
    color: '#344054',
    fontFamily: 'Arial, sans-serif',
    fontSize: '13px',
    fontWeight: '700',
    lineHeight: '18px',
  })
  const textarea = createElement('textarea', {
    display: 'block',
    width: '100%',
    height: '108px',
    padding: '10px 12px',
    border: '1px solid #d0d5dd',
    borderRadius: '8px',
    outline: 'none',
    resize: 'none',
    color: '#101828',
    background: '#ffffff',
    fontFamily: 'Arial, sans-serif',
    fontSize: '13px',
    lineHeight: '20px',
  })

  label.textContent = labelText
  textarea.placeholder = placeholder
  textarea.setAttribute('aria-label', labelText)
  wrapper.append(label, textarea)
  return { wrapper, textarea }
}

function createConfigInput(
  labelText: string,
  type: 'text' | 'password',
  placeholder: string,
) {
  const wrapper = createElement('label', {
    display: 'flex',
    flexDirection: 'column',
    gap: '5px',
  })
  const label = createElement('span', {
    display: 'block',
    color: '#344054',
    fontFamily: 'Arial, sans-serif',
    fontSize: '12px',
    fontWeight: '700',
    lineHeight: '16px',
  })
  const input = createElement('input', {
    display: 'block',
    width: '100%',
    height: '34px',
    padding: '0 10px',
    border: '1px solid #d0d5dd',
    borderRadius: '7px',
    outline: 'none',
    color: '#101828',
    background: '#ffffff',
    fontFamily: 'Arial, sans-serif',
    fontSize: '12px',
    lineHeight: '34px',
  })

  label.textContent = labelText
  input.type = type
  input.placeholder = placeholder
  input.autocomplete = type === 'password' ? 'new-password' : 'off'
  input.setAttribute('aria-label', labelText)
  wrapper.append(label, input)
  return { wrapper, input }
}

function createConfigSelect(labelText: string) {
  const wrapper = createElement('label', {
    display: 'flex',
    flexDirection: 'column',
    gap: '5px',
  })
  const label = createElement('span', {
    display: 'block',
    color: '#344054',
    fontFamily: 'Arial, sans-serif',
    fontSize: '12px',
    fontWeight: '700',
    lineHeight: '16px',
  })
  const select = createElement('select', {
    display: 'block',
    width: '100%',
    height: '34px',
    padding: '0 10px',
    border: '1px solid #d0d5dd',
    borderRadius: '7px',
    outline: 'none',
    color: '#101828',
    background: '#ffffff',
    cursor: 'pointer',
    fontFamily: 'Arial, sans-serif',
    fontSize: '12px',
    lineHeight: '34px',
  })
  label.textContent = labelText
  Object.entries(AI_PROVIDERS).forEach(([value, provider]) => {
    const option = document.createElement('option')
    option.value = value
    option.textContent = provider.label
    select.appendChild(option)
  })
  wrapper.append(label, select)
  return { wrapper, select }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.left = '-9999px'
    textarea.style.top = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    let copied = false
    try {
      copied = document.execCommand('copy')
    } finally {
      textarea.remove()
    }
    return copied
  }
}

function injectFloatingPanel() {
  if (!document.body || document.getElementById(WIDGET_ID)) return

  const buttonStyle: Partial<CSSStyleDeclaration> = {
    height: '36px', padding: '0 12px', border: '0', borderRadius: '8px',
    color: '#ffffff', background: '#635bff', cursor: 'pointer',
    fontFamily: 'Arial, sans-serif', fontSize: '12px', fontWeight: '700',
    lineHeight: '36px', textAlign: 'center',
  }
  const secondaryStyle: Partial<CSSStyleDeclaration> = {
    ...buttonStyle, border: '1px solid #c7c3ff', color: '#5149d8',
    background: '#f4f3ff', lineHeight: '34px',
  }
  const dangerStyle: Partial<CSSStyleDeclaration> = {
    ...buttonStyle, border: '1px solid #fecdca', color: '#b42318',
    background: '#fff6f5', lineHeight: '34px',
  }
  const viewStyle: Partial<CSSStyleDeclaration> = {
    display: 'none', height: '418px', maxHeight: '418px', padding: '14px 16px',
    overflowY: 'auto', overscrollBehavior: 'contain', background: '#f9fafb',
    flexDirection: 'column', gap: '12px',
  }

  const widget = createElement('div', {
    position: 'fixed', left: '24px', top: '24px', zIndex: '2147483647',
    display: 'block', fontFamily: 'Arial, sans-serif', touchAction: 'none',
  })
  widget.id = WIDGET_ID

  const collapsedControls = createElement('div', {
    display: 'flex', alignItems: 'center', gap: '6px',
  })
  const toggleButton = createElement('button', {
    ...buttonStyle, display: 'block', minWidth: '126px', height: '44px',
    borderRadius: '12px', lineHeight: '44px',
    boxShadow: '0 8px 24px rgba(99, 91, 255, 0.35)', fontSize: '14px',
    userSelect: 'none', touchAction: 'none',
  })
  toggleButton.type = 'button'
  toggleButton.textContent = 'AI 求职助手'
  const floatingCloseButton = createElement('button', {
    width: '26px', height: '26px', padding: '0', border: '1px solid #d0d5dd',
    borderRadius: '50%', color: '#667085', background: '#ffffff', cursor: 'pointer',
    fontFamily: 'Arial, sans-serif', fontSize: '16px', lineHeight: '24px',
    textAlign: 'center', boxShadow: '0 4px 12px rgba(16, 24, 40, 0.14)',
  })
  floatingCloseButton.type = 'button'
  floatingCloseButton.textContent = '×'
  floatingCloseButton.title = '临时关闭，刷新后重新出现'
  collapsedControls.append(toggleButton, floatingCloseButton)

  const panel = createElement('section', {
    position: 'absolute', right: '0', bottom: '52px', display: 'none',
    width: '380px', height: '560px', overflow: 'hidden',
    border: '1px solid #e4e7ec', borderRadius: '16px', color: '#101828',
    background: '#ffffff', boxShadow: '0 20px 60px rgba(16, 24, 40, 0.24)',
    fontFamily: 'Arial, sans-serif',
  })
  const header = createElement('header', {
    display: 'flex', height: '58px', padding: '0 16px', alignItems: 'center',
    justifyContent: 'space-between', borderBottom: '1px solid #eaecf0',
    background: '#ffffff', cursor: 'move', userSelect: 'none', touchAction: 'none',
  })
  const title = createElement('strong', {
    color: '#101828', fontFamily: 'Arial, sans-serif', fontSize: '16px',
    fontWeight: '700', lineHeight: '24px',
  })
  title.textContent = 'AI 求职助手'
  const headerActions = createElement('div', { display: 'flex', gap: '7px' })
  const settingsButton = createElement('button', {
    ...secondaryStyle, height: '30px', padding: '0 10px', lineHeight: '28px',
  })
  settingsButton.type = 'button'
  settingsButton.textContent = '设置'
  headerActions.append(settingsButton)
  header.append(title, headerActions)

  const tabs = createElement('nav', {
    display: 'grid', height: '44px', gridTemplateColumns: 'repeat(3, 1fr)',
    borderBottom: '1px solid #eaecf0', background: '#ffffff',
  })
  const tabNames = ['打招呼', '聊下去', '问岗位'] as const
  const tabButtons = tabNames.map((name) => {
    const button = createElement('button', {
      border: '0', color: '#667085', background: '#ffffff', cursor: 'pointer',
      fontFamily: 'Arial, sans-serif', fontSize: '13px', fontWeight: '700',
      lineHeight: '44px', textAlign: 'center',
    })
    button.type = 'button'
    button.textContent = name
    tabs.appendChild(button)
    return button
  })
  const footerStatus = createElement('footer', {
    display: 'flex', height: '40px', padding: '0 14px', alignItems: 'center',
    borderTop: '1px solid #eaecf0', color: '#475467', background: '#ffffff',
    fontFamily: 'Arial, sans-serif', fontSize: '11px', lineHeight: '16px',
  })
  footerStatus.textContent = '就绪'

  const greetingView = createElement('div', viewStyle)
  const chatView = createElement('div', viewStyle)
  const askView = createElement('div', viewStyle)
  const settingsView = createElement('div', viewStyle)

  const greetingJobField = createField('当前岗位 JD', '读取或粘贴岗位职责和任职要求')
  const greetingActions = createElement('div', { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' })
  const readJobButton = createElement('button', { ...secondaryStyle, gridColumn: '1 / -1' })
  readJobButton.type = 'button'
  readJobButton.textContent = '读取当前岗位'
  const saveJobButton = createElement('button', secondaryStyle)
  saveJobButton.type = 'button'
  saveJobButton.textContent = '保存当前 JD'
  const clearJobButton = createElement('button', dangerStyle)
  clearJobButton.type = 'button'
  clearJobButton.textContent = '清空岗位内容'
  const jobStatus = createElement('div', {
    display: 'none', color: '#667085', fontFamily: 'Arial, sans-serif',
    fontSize: '11px', lineHeight: '16px',
  })
  greetingActions.append(readJobButton, saveJobButton, clearJobButton)
  greetingJobField.wrapper.append(greetingActions, jobStatus)
  const greetingMode = createElement('div', {
    padding: '8px 10px', border: '1px solid #eaecf0', borderRadius: '8px',
    color: '#475467', background: '#ffffff', fontFamily: 'Arial, sans-serif',
    fontSize: '11px', lineHeight: '16px',
  })
  greetingMode.textContent = '生成模式：等待生成'
  const greetingStyleField = createField(
    '想要的风格/要求',
    '例如：自然一点，不要太像模板；第一句吸睛一点；不要点出具体公司；少堆技术栈；突出项目经验；语气积极但不卑微。',
  )
  greetingStyleField.textarea.style.height = '76px'
  const voiceProfileSummary = createElement('div', {
    color: '#667085', fontFamily: 'Arial, sans-serif',
    fontSize: '11px', lineHeight: '16px',
  })
  voiceProfileSummary.textContent = '个人风格：未配置'
  const clearGreetingStyleButton = createElement('button', {
    ...secondaryStyle, alignSelf: 'flex-end', height: '30px', lineHeight: '28px',
  })
  clearGreetingStyleButton.type = 'button'
  clearGreetingStyleButton.textContent = '清空要求'
  greetingStyleField.wrapper.append(voiceProfileSummary, clearGreetingStyleButton)
  const greetingGenerateActions = createElement('div', {
    display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px',
  })
  const generateGreetingButton = createElement('button', buttonStyle)
  generateGreetingButton.type = 'button'
  generateGreetingButton.textContent = '生成打招呼语'
  const regenerateGreetingButton = createElement('button', secondaryStyle)
  regenerateGreetingButton.type = 'button'
  regenerateGreetingButton.textContent = '重新生成一版'
  greetingGenerateActions.append(generateGreetingButton, regenerateGreetingButton)
  const greetingResults = createElement('div', { display: 'flex', flexDirection: 'column', gap: '10px' })
  greetingView.append(
    greetingJobField.wrapper,
    greetingStyleField.wrapper,
    greetingMode,
    greetingGenerateActions,
    greetingResults,
  )

  const chatField = createField(
    '聊天记录',
    '请粘贴你和 HR 的聊天记录，例如：\nHR：方便发一下简历吗？\n我：可以的。\nHR：你对我们岗位有什么了解？',
  )
  chatField.textarea.style.height = '145px'
  const readChatButton = createElement('button', secondaryStyle)
  readChatButton.type = 'button'
  readChatButton.textContent = '读取当前聊天记录'
  const chatReadStatus = createElement('div', {
    display: 'none', color: '#667085', fontFamily: 'Arial, sans-serif',
    fontSize: '11px', lineHeight: '16px', whiteSpace: 'pre-wrap',
  })
  chatField.wrapper.append(readChatButton, chatReadStatus)
  const intentField = createField(
    '我的回复意图（可选）',
    '可选：想问薪资结构、确认是否外包、表达自己感兴趣。',
  )
  intentField.textarea.style.height = '78px'
  const generateReplyButton = createElement('button', buttonStyle)
  generateReplyButton.type = 'button'
  generateReplyButton.textContent = '生成下一句回复'
  const replyMode = createElement('div', {
    color: '#667085', fontFamily: 'Arial, sans-serif', fontSize: '11px', lineHeight: '16px',
  })
  replyMode.textContent = '生成模式：等待生成'
  const replyResults = createElement('div', { display: 'flex', flexDirection: 'column', gap: '10px' })
  chatView.append(chatField.wrapper, intentField.wrapper, generateReplyButton, replyMode, replyResults)

  const jdSummary = createElement('div', {
    padding: '10px', border: '1px solid #d9d7ff', borderRadius: '8px',
    color: '#5149d8', background: '#f4f3ff', fontFamily: 'Arial, sans-serif',
    fontSize: '12px', lineHeight: '18px',
  })
  jdSummary.textContent = '未加载岗位内容'
  const questionField = createField(
    '向 AI 提问',
    '例如：这个岗位适合我吗？是否像外包？我应该问 HR 什么？',
  )
  questionField.textarea.style.height = '82px'
  const quickQuestions = [
    '这个岗位适合我吗？',
    '是否像外包/驻场？',
    '我应该问 HR 哪些问题？',
    '简历里应该突出什么？',
    '这个岗位有什么风险？',
  ]
  const quickQuestionBox = createElement('div', { display: 'flex', flexWrap: 'wrap', gap: '6px' })
  const quickQuestionButtons = quickQuestions.map((question) => {
    const button = createElement('button', {
      ...secondaryStyle, height: '30px', padding: '0 9px', lineHeight: '28px',
      fontSize: '11px',
    })
    button.type = 'button'
    button.textContent = question
    quickQuestionBox.appendChild(button)
    return { button, question }
  })
  const askButton = createElement('button', buttonStyle)
  askButton.type = 'button'
  askButton.textContent = '询问 AI'
  quickQuestionButtons.forEach(({ button, question }) => {
    button.addEventListener('click', () => {
      questionField.textarea.value = question
      if (isJobMatchQuestion(question)) askButton.click()
    })
  })
  const askMode = createElement('div', {
    color: '#667085', fontFamily: 'Arial, sans-serif', fontSize: '11px', lineHeight: '16px',
  })
  askMode.textContent = '只能根据当前岗位 JD 初步判断'
  const askResults = createElement('div', { display: 'flex', flexDirection: 'column', gap: '10px' })
  askView.append(jdSummary, questionField.wrapper, quickQuestionBox, askButton, askMode, askResults)

  const resumeField = createField('我的简历', '请输入简历内容')
  resumeField.textarea.style.height = '180px'
  const resumeActions = createElement('div', { display: 'flex', gap: '8px' })
  const saveResumeButton = createElement('button', { ...buttonStyle, flex: '1' })
  saveResumeButton.type = 'button'
  saveResumeButton.textContent = '保存简历'
  const clearResumeButton = createElement('button', dangerStyle)
  clearResumeButton.type = 'button'
  clearResumeButton.textContent = '清空简历'
  const resumeStatus = createElement('div', {
    display: 'none', color: '#667085', fontFamily: 'Arial, sans-serif',
    fontSize: '11px', lineHeight: '16px',
  })
  resumeActions.append(saveResumeButton, clearResumeButton)
  resumeField.wrapper.append(resumeActions, resumeStatus)

  const voiceProfileSection = createElement('section', {
    display: 'flex', padding: '12px', flexDirection: 'column', gap: '9px',
    border: '1px solid #eaecf0', borderRadius: '9px', background: '#ffffff',
  })
  const voiceProfileTitle = createElement('strong', {
    color: '#344054', fontFamily: 'Arial, sans-serif',
    fontSize: '13px', fontWeight: '700', lineHeight: '20px',
  })
  voiceProfileTitle.textContent = '个人表达风格'
  const voiceProfileDescription = createElement('div', {
    color: '#667085', fontFamily: 'Arial, sans-serif',
    fontSize: '11px', lineHeight: '17px',
  })
  voiceProfileDescription.textContent = '可以粘贴你平时真实发给 HR 的打招呼语、沟通语气，或写下你希望 AI 帮你强调的个人特质。生成时会参考这些内容，但不会自动发送。'
  const voiceExamplesField = createField(
    '我的真实表达样例',
    '例如：\n您好，这个岗位方向我比较感兴趣。我最近一直在做 AI 工具和浏览器插件相关项目，也在补前端和工程化能力。虽然经验还在积累，但我学习和迭代速度比较快，希望能有机会进一步沟通岗位要求。',
  )
  voiceExamplesField.textarea.style.height = '130px'
  const voiceEmphasisField = createField(
    '我希望强调的部分',
    '例如：\n- 表达真诚，不要太像模板\n- 少堆技术栈\n- 不要过度强调具体实习公司\n- 可以提到最近做了 AI 求职助手插件\n- 强调学习积极、迭代快、愿意解决真实问题\n- 对岗位方向比较热情\n- 语气自然、克制、不卑微',
  )
  voiceEmphasisField.textarea.style.height = '130px'
  const voiceProfileActions = createElement('div', {
    display: 'flex', gap: '8px',
  })
  const saveVoiceProfileButton = createElement('button', {
    ...buttonStyle, flex: '1',
  })
  saveVoiceProfileButton.type = 'button'
  saveVoiceProfileButton.textContent = '保存表达风格'
  const clearVoiceProfileButton = createElement('button', dangerStyle)
  clearVoiceProfileButton.type = 'button'
  clearVoiceProfileButton.textContent = '清空表达风格'
  const voiceProfileStatus = createElement('div', {
    display: 'none', color: '#667085', fontFamily: 'Arial, sans-serif',
    fontSize: '11px', lineHeight: '16px',
  })
  voiceProfileActions.append(saveVoiceProfileButton, clearVoiceProfileButton)
  voiceProfileSection.append(
    voiceProfileTitle,
    voiceProfileDescription,
    voiceExamplesField.wrapper,
    voiceEmphasisField.wrapper,
    voiceProfileActions,
    voiceProfileStatus,
  )

  const aiDetails = createElement('details', {
    padding: '10px 12px', border: '1px solid #eaecf0', borderRadius: '9px',
    background: '#ffffff',
  })
  const aiSummary = createElement('summary', {
    color: '#344054', cursor: 'pointer', fontFamily: 'Arial, sans-serif',
    fontSize: '13px', fontWeight: '700', lineHeight: '20px',
  })
  aiSummary.textContent = 'AI 配置'
  const aiBody = createElement('div', {
    display: 'flex', paddingTop: '10px', flexDirection: 'column', gap: '9px',
  })
  const providerField = createConfigSelect('服务商 Provider')
  const baseUrlField = createConfigInput('Base URL', 'text', DEFAULT_AI_CONFIG.baseUrl)
  const modelField = createConfigInput('Model', 'text', DEFAULT_AI_CONFIG.model)
  const apiKeyField = createConfigInput('API Key', 'password', '输入新 Key，保存后不回显')
  const configActions = createElement('div', { display: 'flex', gap: '8px' })
  const saveConfigButton = createElement('button', { ...buttonStyle, flex: '1', background: '#475467' })
  saveConfigButton.type = 'button'
  saveConfigButton.textContent = '保存配置'
  const clearConfigButton = createElement('button', dangerStyle)
  clearConfigButton.type = 'button'
  clearConfigButton.textContent = '清空配置'
  const configStatus = createElement('div', {
    display: 'none', color: '#667085', fontFamily: 'Arial, sans-serif',
    fontSize: '11px', lineHeight: '16px', whiteSpace: 'pre-wrap',
  })
  configActions.append(saveConfigButton, clearConfigButton)
  aiBody.append(
    providerField.wrapper,
    baseUrlField.wrapper,
    modelField.wrapper,
    apiKeyField.wrapper,
    configActions,
    configStatus,
  )
  aiDetails.append(aiSummary, aiBody)
  const privacyNotice = createElement('div', {
    padding: '10px', borderRadius: '8px', color: '#475467', background: '#f2f4f7',
    fontFamily: 'Arial, sans-serif', fontSize: '10px', lineHeight: '16px',
  })
  privacyNotice.textContent = '简历、个人表达风格和 API Key 默认保存在本地 chrome.storage.local，不会写入代码；只有点击相应生成功能时，所需内容才会发送给你配置的 AI 服务。自定义接口请求失败时，请确认浏览器扩展权限或改用已支持服务商。'
  settingsView.append(
    resumeField.wrapper,
    voiceProfileSection,
    aiDetails,
    privacyNotice,
  )

  const views = [greetingView, chatView, askView]
  let activeTab = 0
  let currentResume = ''
  let currentJd = ''
  let currentVoiceProfile: VoiceProfile = { examples: '', emphasis: '' }
  let currentAiConfig = { ...DEFAULT_AI_CONFIG }

  function setStatus(message: string) {
    footerStatus.textContent = message
  }

  function updateJdSummary() {
    jdSummary.textContent = currentJd
      ? `已加载岗位内容：${currentJd.length} 字`
      : '未加载岗位内容'
  }

  function updateVoiceProfileSummary() {
    const configured = Boolean(
      currentVoiceProfile.examples.trim() || currentVoiceProfile.emphasis.trim(),
    )
    voiceProfileSummary.style.color = configured ? '#067647' : '#667085'
    voiceProfileSummary.textContent = configured
      ? '个人风格：已配置，将参考你的表达风格生成。'
      : '个人风格：未配置'
  }

  function updateConfigStatus(config: AiConfig, prefix = '') {
    const provider = AI_PROVIDERS[config.provider]
    configStatus.style.display = 'block'
    configStatus.textContent = [
      prefix,
      `当前服务商：${provider.label}`,
      `Base URL：${config.baseUrl ? '已配置' : '未配置'}`,
      `Model：${config.model || '未配置'}`,
      `API Key：${getMaskedApiKeyStatus(config.apiKey)}`,
    ].filter(Boolean).join('\n')
  }

  function showMainTab(index: number) {
    activeTab = index
    settingsView.style.display = 'none'
    tabs.style.display = 'grid'
    views.forEach((view, viewIndex) => {
      view.style.display = viewIndex === index ? 'flex' : 'none'
    })
    tabButtons.forEach((button, buttonIndex) => {
      button.style.color = buttonIndex === index ? '#5149d8' : '#667085'
      button.style.background = buttonIndex === index ? '#f4f3ff' : '#ffffff'
    })
    settingsButton.textContent = '设置'
  }

  function showSettings() {
    views.forEach((view) => { view.style.display = 'none' })
    tabs.style.display = 'none'
    settingsView.style.display = 'flex'
    settingsButton.textContent = '返回'
  }

  function renderResults(container: HTMLElement, items: GreetingItem[]) {
    const safe = sanitizeGreetingItems(items)
    container.replaceChildren()
    safe.items.forEach((item) => {
      const card = createElement('article', {
        display: 'flex', padding: '12px', flexDirection: 'column', gap: '9px',
        border: '1px solid #d9d7ff', borderRadius: '10px', background: '#ffffff',
      })
      const cardTitle = createElement('strong', {
        color: '#101828', fontFamily: 'Arial, sans-serif', fontSize: '13px',
        fontWeight: '700', lineHeight: '19px',
      })
      cardTitle.textContent = item.title
      const cardText = createElement('textarea', {
        width: '100%', minHeight: '84px', maxHeight: '220px',
        padding: '8px', resize: 'vertical', outline: 'none',
        border: '1px solid #dcdfe6', borderRadius: '8px',
        background: '#ffffff', color: '#475467',
        fontFamily: 'Arial, sans-serif', fontSize: '13px', lineHeight: '1.5',
      })
      cardText.value = item.content
      cardText.setAttribute('aria-label', `${item.title}，可编辑生成结果`)
      cardText.addEventListener('focus', () => {
        cardText.style.borderColor = '#5149d8'
        cardText.style.boxShadow = '0 0 0 2px rgba(81, 73, 216, 0.12)'
      })
      cardText.addEventListener('blur', () => {
        cardText.style.borderColor = '#dcdfe6'
        cardText.style.boxShadow = 'none'
      })
      const copyButton = createElement('button', {
        ...buttonStyle, minWidth: '72px', marginLeft: 'auto',
      })
      copyButton.type = 'button'
      copyButton.textContent = '复制'
      copyButton.addEventListener('click', async () => {
        if (await copyText(cardText.value)) {
          copyButton.textContent = '已复制'
          setStatus('已复制')
          window.setTimeout(() => { copyButton.textContent = '复制' }, 1500)
        } else {
          setStatus('复制失败，请手动选择文本复制')
        }
      })
      card.append(cardTitle, cardText, copyButton)
      container.appendChild(card)
      window.requestAnimationFrame(() => {
        cardText.style.height = `${Math.min(220, Math.max(84, cardText.scrollHeight + 2))}px`
      })
    })
    if (safe.filteredSensitiveContent) setStatus('生成结果包含疑似隐私信息，已自动过滤。')
    return safe.items
  }

  function createStreamingAskCard(matchMode = false) {
    askResults.replaceChildren()
    const card = createElement('article', {
      display: 'flex', padding: '12px', flexDirection: 'column', gap: '9px',
      border: '1px solid #d9d7ff', borderRadius: '10px', background: '#ffffff',
    })
    const cardTitle = createElement('strong', {
      color: '#101828', fontFamily: 'Arial, sans-serif', fontSize: '13px',
      fontWeight: '700', lineHeight: '19px',
    })
    cardTitle.textContent = matchMode ? '岗位匹配度分析' : '岗位分析'
    const scoreBox = createElement('div', {
      display: 'none', padding: '10px', borderRadius: '9px',
      background: '#f2f4f7',
    })
    const scoreLabel = createElement('strong', {
      display: 'block', color: '#344054', fontFamily: 'Arial, sans-serif',
      fontSize: '16px', fontWeight: '700', lineHeight: '22px',
    })
    const progressTrack = createElement('div', {
      width: '100%', height: '7px', marginTop: '8px', overflow: 'hidden',
      borderRadius: '999px', background: '#e4e7ec',
    })
    const progressBar = createElement('div', {
      width: '0%', height: '100%', borderRadius: '999px', background: '#d92d20',
    })
    progressTrack.appendChild(progressBar)
    scoreBox.append(scoreLabel, progressTrack)
    const cardText = createElement('textarea', {
      width: '100%', minHeight: '120px', maxHeight: '260px',
      padding: '8px', resize: 'vertical', overflowY: 'auto', outline: 'none',
      border: '1px solid #dcdfe6', borderRadius: '8px',
      background: '#ffffff', color: '#475467',
      fontFamily: 'Arial, sans-serif', fontSize: '13px', lineHeight: '21px',
    })
    cardText.value = 'AI 正在分析中...'
    cardText.readOnly = true
    cardText.setAttribute('aria-label', `${cardTitle.textContent}，生成完成后可编辑`)
    cardText.addEventListener('focus', () => {
      cardText.style.borderColor = '#5149d8'
      cardText.style.boxShadow = '0 0 0 2px rgba(81, 73, 216, 0.12)'
    })
    cardText.addEventListener('blur', () => {
      cardText.style.borderColor = '#dcdfe6'
      cardText.style.boxShadow = 'none'
    })
    const copyButton = createElement('button', {
      ...buttonStyle, display: 'none', minWidth: '72px', marginLeft: 'auto',
    })
    copyButton.type = 'button'
    copyButton.textContent = '生成中...'
    copyButton.disabled = true
    copyButton.addEventListener('click', async () => {
      if (await copyText(cardText.value)) {
        copyButton.textContent = '已复制'
        setStatus('已复制')
        window.setTimeout(() => { copyButton.textContent = '复制' }, 1500)
      } else {
        setStatus('复制失败，请手动选择文本复制')
      }
    })
    card.append(cardTitle, scoreBox, cardText, copyButton)
    askResults.appendChild(card)

    function updateScore(content: string) {
      if (!matchMode) return
      const scoreMatch = content.match(/岗位匹配度\s*[：:]\s*(\d{1,3})\s*\/\s*100/)
      if (!scoreMatch) return
      const score = Math.min(100, Math.max(0, Number(scoreMatch[1])))
      const color = score >= 75 ? '#067647' : score >= 60 ? '#b54708' : '#b42318'
      const background = score >= 75 ? '#ecfdf3' : score >= 60 ? '#fffaeb' : '#fef3f2'
      scoreLabel.textContent = `岗位匹配度：${score}/100`
      scoreLabel.style.color = color
      scoreBox.style.display = 'block'
      scoreBox.style.background = background
      progressBar.style.width = `${score}%`
      progressBar.style.background = color
    }

    return {
      update(content: string) {
        const safeContent = sanitizeGeneratedText(sanitizeJobAnalysisText(content))
        updateScore(safeContent)
        cardText.value = safeContent || 'AI 正在分析中...'
        cardText.scrollTop = cardText.scrollHeight
        askView.scrollTop = askView.scrollHeight
      },
      complete(content: string) {
        const finalContent = sanitizeGeneratedText(sanitizeJobAnalysisText(content))
        updateScore(finalContent)
        cardText.value = finalContent
        cardText.readOnly = false
        copyButton.disabled = false
        copyButton.textContent = '复制'
        copyButton.style.display = 'block'
        cardText.scrollTop = 0
        askView.scrollTop = askView.scrollHeight
        window.requestAnimationFrame(() => {
          cardText.style.height = `${Math.min(260, Math.max(120, cardText.scrollHeight + 2))}px`
        })
      },
    }
  }

  let ignoreToggleClick = false
  let panelVerticalPlacement: 'above' | 'below' = 'above'
  let panelHorizontalPlacement: 'left' | 'right' = 'right'

  function isPanelOpen() {
    return panel.style.display === 'block'
  }

  function getVisibleSize() {
    const rect = collapsedControls.getBoundingClientRect()
    return {
      width: rect.width || 158,
      height: rect.height || 44,
    }
  }

  function updatePanelPlacement(left: number, top: number) {
    if (!isPanelOpen()) return
    const size = getVisibleSize()
    const verticalExtension = 560 + 8
    const horizontalExtension = Math.max(0, 380 - size.width)
    const spaceAbove = top - 8
    const spaceBelow = window.innerHeight - top - size.height - 8
    const spaceLeft = left - 8
    const spaceRight = window.innerWidth - left - size.width - 8

    panelVerticalPlacement = (
      spaceAbove >= verticalExtension
      || (spaceAbove >= spaceBelow && spaceBelow < verticalExtension)
    ) ? 'above' : 'below'
    panelHorizontalPlacement = (
      spaceLeft >= horizontalExtension
      || (spaceLeft >= spaceRight && spaceRight < horizontalExtension)
    ) ? 'right' : 'left'

    panel.style.top = panelVerticalPlacement === 'below' ? '52px' : 'auto'
    panel.style.bottom = panelVerticalPlacement === 'above' ? '52px' : 'auto'
    panel.style.left = panelHorizontalPlacement === 'left' ? '0' : 'auto'
    panel.style.right = panelHorizontalPlacement === 'right' ? '0' : 'auto'
  }

  function clampPosition(left: number, top: number): PanelPosition {
    const size = getVisibleSize()
    updatePanelPlacement(left, top)
    const horizontalExtension = Math.max(0, 380 - size.width)
    const verticalExtension = 560 + 8
    const minimumLeft = isPanelOpen() && panelHorizontalPlacement === 'right'
      ? 8 + horizontalExtension
      : 8
    const minimumTop = isPanelOpen() && panelVerticalPlacement === 'above'
      ? 8 + verticalExtension
      : 8
    const rightExtension = isPanelOpen() && panelHorizontalPlacement === 'left'
      ? horizontalExtension
      : 0
    const bottomExtension = isPanelOpen() && panelVerticalPlacement === 'below'
      ? verticalExtension
      : 0
    const maximumLeft = Math.max(
      minimumLeft,
      window.innerWidth - size.width - rightExtension - 8,
    )
    const maximumTop = Math.max(
      minimumTop,
      window.innerHeight - size.height - bottomExtension - 8,
    )
    return {
      left: Math.min(Math.max(minimumLeft, left), maximumLeft),
      top: Math.min(Math.max(minimumTop, top), maximumTop),
    }
  }

  function applyPosition(position: PanelPosition) {
    const safePosition = clampPosition(position.left, position.top)
    widget.style.left = `${safePosition.left}px`
    widget.style.top = `${safePosition.top}px`
    return safePosition
  }

  function currentPosition(): PanelPosition {
    return {
      left: Number.parseFloat(widget.style.left) || 8,
      top: Number.parseFloat(widget.style.top) || 8,
    }
  }

  function setPanelOpen(open: boolean, persistPosition = true) {
    panel.style.display = open ? 'block' : 'none'
    collapsedControls.style.display = 'flex'
    toggleButton.textContent = open ? '收起' : 'AI 求职助手'
    const position = applyPosition(currentPosition())
    if (persistPosition) void savePanelPosition(position)
  }

  function temporarilyCloseWidget() {
    widget.style.display = 'none'
  }

  function enableDrag(handle: HTMLElement, ignoreInteractiveChildren = false) {
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      if (
        ignoreInteractiveChildren
        && event.target instanceof Element
        && event.target.closest('button, input, textarea, select, a')
      ) return

      const startX = event.clientX
      const startY = event.clientY
      const startPosition = currentPosition()
      const previousUserSelect = document.documentElement.style.userSelect
      let dragging = false

      const onPointerMove = (moveEvent: PointerEvent) => {
        const deltaX = moveEvent.clientX - startX
        const deltaY = moveEvent.clientY - startY
        if (!dragging && Math.hypot(deltaX, deltaY) < 5) return
        dragging = true
        ignoreToggleClick = handle === toggleButton
        document.documentElement.style.userSelect = 'none'
        applyPosition({
          left: startPosition.left + deltaX,
          top: startPosition.top + deltaY,
        })
      }

      const onPointerUp = () => {
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerUp)
        window.removeEventListener('pointercancel', onPointerUp)
        document.documentElement.style.userSelect = previousUserSelect
        if (dragging) {
          void savePanelPosition(currentPosition())
          window.setTimeout(() => { ignoreToggleClick = false }, 0)
        }
      }

      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerUp)
    })
  }

  tabButtons.forEach((button, index) => button.addEventListener('click', () => showMainTab(index)))
  settingsButton.addEventListener('click', () => {
    if (settingsView.style.display === 'flex') showMainTab(activeTab)
    else showSettings()
  })
  toggleButton.addEventListener('click', () => {
    if (ignoreToggleClick) return
    setPanelOpen(!isPanelOpen())
  })
  floatingCloseButton.addEventListener('click', (event) => {
    event.stopPropagation()
    temporarilyCloseWidget()
  })
  floatingCloseButton.addEventListener('mouseenter', () => {
    floatingCloseButton.style.color = '#b42318'
    floatingCloseButton.style.background = '#fff1f0'
    floatingCloseButton.style.borderColor = '#fecdca'
  })
  floatingCloseButton.addEventListener('mouseleave', () => {
    floatingCloseButton.style.color = '#667085'
    floatingCloseButton.style.background = '#ffffff'
    floatingCloseButton.style.borderColor = '#d0d5dd'
  })
  enableDrag(toggleButton)
  enableDrag(header, true)
  window.addEventListener('resize', () => {
    const position = applyPosition(currentPosition())
    void savePanelPosition(position)
  })

  readJobButton.addEventListener('click', () => {
    jobStatus.style.display = 'block'
    readJobButton.disabled = true
    readJobButton.textContent = '读取中...'
    window.setTimeout(async () => {
      try {
        const result = readCurrentJobText()
        if (result.source === 'failed' || result.text.length < 50) {
          jobStatus.style.color = '#b54708'
          jobStatus.textContent = result.message
          return
        }
        currentJd = result.text
        greetingJobField.textarea.value = result.text
        await saveLastJobContext(result.text, location.href)
        updateJdSummary()
        jobStatus.style.color = '#067647'
        jobStatus.textContent = result.message
      } catch {
        jobStatus.style.color = '#b42318'
        jobStatus.textContent = '未读取到有效岗位信息，请先点击左侧岗位卡片或手动输入 JD'
      } finally {
        readJobButton.disabled = false
        readJobButton.textContent = '读取当前岗位'
      }
    }, 100)
  })
  saveJobButton.addEventListener('click', async () => {
    currentJd = greetingJobField.textarea.value
    try {
      await saveLastJobContext(currentJd, location.href)
      updateJdSummary()
      setStatus('当前岗位内容已保存')
    } catch {
      setStatus('岗位内容保存失败，请重试')
    }
  })
  clearJobButton.addEventListener('click', async () => {
    if (!window.confirm('确定要清空已保存的岗位内容吗？')) return
    try {
      await clearLastJobContext()
      currentJd = ''
      greetingJobField.textarea.value = ''
      updateJdSummary()
      setStatus('岗位内容已清空')
    } catch {
      setStatus('岗位内容清空失败，请重试')
    }
  })

  async function generateGreetings() {
    currentJd = greetingJobField.textarea.value
    const styleInstruction = greetingStyleField.textarea.value.trim().slice(0, 1000)
    const config = await loadAiConfig()
    const safeResume = anonymizeResumeCompanies(sanitizeResumeText(currentResume))
    const cleanJd = sanitizeJobText(currentJd)
    const safeVoiceProfile: VoiceProfile = {
      examples: sanitizeVoiceProfileText(currentVoiceProfile.examples),
      emphasis: sanitizeVoiceProfileText(currentVoiceProfile.emphasis),
    }
    generateGreetingButton.disabled = true
    regenerateGreetingButton.disabled = true
    generateGreetingButton.textContent = '生成中...'
    regenerateGreetingButton.textContent = '生成中...'
    try {
      greetingMode.textContent = '生成模式：真实 AI'
      const values = await generateGreetingWithAi(
        safeResume,
        cleanJd,
        sanitizeVoiceProfileText(styleInstruction),
        safeVoiceProfile,
        config,
      )
      const safeValues = renderResults(greetingResults, values)
      if (safeValues.some((item) => item.content.length < 20)) {
        throw new Error('生成结果异常，请重新生成。')
      }
      await saveLastGreetings(safeValues)
      setStatus('AI 生成成功。')
    } catch (error) {
      greetingMode.textContent = '生成模式：本地模拟'
      const safeValues = renderResults(greetingResults, createMockGreetings())
      await saveLastGreetings(safeValues)
      setStatus(`AI 调用失败，已使用本地模拟：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      generateGreetingButton.disabled = false
      regenerateGreetingButton.disabled = false
      generateGreetingButton.textContent = '生成打招呼语'
      regenerateGreetingButton.textContent = '重新生成一版'
    }
  }

  generateGreetingButton.addEventListener('click', generateGreetings)
  regenerateGreetingButton.addEventListener('click', generateGreetings)
  clearGreetingStyleButton.addEventListener('click', () => {
    greetingStyleField.textarea.value = ''
    setStatus('风格要求已清空')
  })

  readChatButton.addEventListener('click', async () => {
    chatReadStatus.style.display = 'block'
    if (!isBossChatPage()) {
      chatReadStatus.style.color = '#b54708'
      chatReadStatus.textContent = '当前不是 BOSS 聊天页，请在沟通页面使用该功能。'
      return
    }

    readChatButton.disabled = true
    readChatButton.textContent = '读取中...'
    try {
      const chatHistory = extractBossChatHistoryText()
      if (chatHistory.length < 20) {
        chatReadStatus.style.color = '#b54708'
        chatReadStatus.textContent = '未读取到当前聊天记录，请确认右侧聊天窗口已打开。'
        return
      }
      chatField.textarea.value = chatHistory
      await saveLastChat(chatHistory)
      chatReadStatus.style.color = '#067647'
      chatReadStatus.textContent = `已读取当前聊天记录：${chatHistory.length} 字\n来源：聊天页右侧窗口`
    } catch {
      chatReadStatus.style.color = '#b42318'
      chatReadStatus.textContent = '未读取到当前聊天记录，请确认右侧聊天窗口已打开。'
    } finally {
      readChatButton.disabled = false
      readChatButton.textContent = '读取当前聊天记录'
    }
  })

  generateReplyButton.addEventListener('click', async () => {
    const rawChat = chatField.textarea.value.trim()
    if (!rawChat) {
      setStatus('请先粘贴聊天记录')
      return
    }
    const safeChat = sanitizeGeneratedText(rawChat).slice(0, 6000)
    const safeIntent = sanitizeGeneratedText(intentField.textarea.value).slice(0, 1000)
    await saveLastChat(rawChat)
    generateReplyButton.disabled = true
    try {
      const config = await loadAiConfig()
      if (!config.apiKey) throw new Error('未配置 API Key')
      replyMode.textContent = '生成模式：真实 AI'
      const values = await generateNextReplyWithAI(
        sanitizeResumeText(currentResume),
        sanitizeJobText(currentJd),
        safeChat,
        safeIntent,
        config,
      )
      renderResults(replyResults, values)
      setStatus('下一句回复生成成功')
    } catch (error) {
      replyMode.textContent = '生成模式：本地模拟'
      renderResults(replyResults, createMockReplies())
      setStatus(`AI 调用失败，已使用本地模拟：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      generateReplyButton.disabled = false
    }
  })

  askButton.addEventListener('click', async () => {
    const question = sanitizeGeneratedText(questionField.textarea.value).slice(0, 1000)
    if (!question) {
      setStatus('请先输入问题')
      return
    }
    const matchMode = isJobMatchQuestion(question)
    askButton.disabled = true
    askButton.textContent = '生成中...'
    const streamingCard = createStreamingAskCard(matchMode)
    askMode.textContent = matchMode
      ? '生成模式：真实 AI；正在分析岗位匹配度'
      : '生成模式：真实 AI；正在分析'
    setStatus(matchMode ? 'AI 正在分析岗位匹配度...' : 'AI 正在分析中...')
    try {
      const config = await loadAiConfig()
      if (!config.apiKey) throw new Error('未配置 API Key')
      const result = await askJobWithAI(
        sanitizeResumeText(currentResume),
        sanitizeJobText(currentJd),
        question,
        config,
        (content) => streamingCard.update(content),
      )
      const finalContent = result.items[0]?.content || ''
      streamingCard.complete(finalContent)
      askMode.textContent = result.mode === 'stream'
        ? `生成模式：真实 AI（流式）；${matchMode ? '岗位匹配度分析完成' : 'AI 分析完成'}`
        : `生成模式：真实 AI（普通请求兜底）；${matchMode ? '岗位匹配度分析完成' : 'AI 分析完成'}`
      setStatus(matchMode ? '岗位匹配度分析完成' : 'AI 分析完成')
    } catch (error) {
      askMode.textContent = '生成模式：本地模拟；仅根据当前 JD 初步判断'
      if (matchMode) {
        const mockContent = createMockJobMatchAnswer()[0].content
        streamingCard.complete(mockContent)
      } else {
        renderResults(askResults, createMockJobAnswer(question))
      }
      setStatus(`AI 调用失败，已使用本地模拟：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      askButton.disabled = false
      askButton.textContent = '询问 AI'
    }
  })

  saveResumeButton.addEventListener('click', async () => {
    try {
      await saveResumeLocally(resumeField.textarea.value)
      currentResume = resumeField.textarea.value
      resumeStatus.style.display = 'block'
      resumeStatus.style.color = '#067647'
      resumeStatus.textContent = '简历已保存'
    } catch {
      resumeStatus.style.display = 'block'
      resumeStatus.style.color = '#b42318'
      resumeStatus.textContent = '简历保存失败，请重试。'
    }
  })
  clearResumeButton.addEventListener('click', async () => {
    if (!window.confirm('确定要清空已保存的简历吗？')) return
    await clearSavedResume()
    currentResume = ''
    resumeField.textarea.value = ''
    resumeStatus.style.display = 'block'
    resumeStatus.textContent = '简历已清空'
  })
  saveVoiceProfileButton.addEventListener('click', async () => {
    const profile: VoiceProfile = {
      examples: voiceExamplesField.textarea.value,
      emphasis: voiceEmphasisField.textarea.value,
    }
    try {
      await saveVoiceProfile(profile)
      currentVoiceProfile = profile
      updateVoiceProfileSummary()
      voiceProfileStatus.style.display = 'block'
      voiceProfileStatus.style.color = '#067647'
      voiceProfileStatus.textContent = '表达风格已保存'
    } catch {
      voiceProfileStatus.style.display = 'block'
      voiceProfileStatus.style.color = '#b42318'
      voiceProfileStatus.textContent = '表达风格保存失败，请重试。'
    }
  })
  clearVoiceProfileButton.addEventListener('click', async () => {
    if (!window.confirm('确定要清空已保存的个人表达风格吗？')) return
    try {
      await clearVoiceProfile()
      currentVoiceProfile = { examples: '', emphasis: '' }
      voiceExamplesField.textarea.value = ''
      voiceEmphasisField.textarea.value = ''
      updateVoiceProfileSummary()
      voiceProfileStatus.style.display = 'block'
      voiceProfileStatus.style.color = '#667085'
      voiceProfileStatus.textContent = '表达风格已清空'
    } catch {
      voiceProfileStatus.style.display = 'block'
      voiceProfileStatus.style.color = '#b42318'
      voiceProfileStatus.textContent = '表达风格清空失败，请重试。'
    }
  })
  providerField.select.addEventListener('change', () => {
    const provider = providerField.select.value as AiProvider
    apiKeyField.input.value = ''
    if (provider === 'custom') return
    const preset = AI_PROVIDERS[provider]
    baseUrlField.input.value = preset.baseUrl
    modelField.input.value = preset.model
  })
  saveConfigButton.addEventListener('click', async () => {
    const enteredKey = apiKeyField.input.value.trim()
    const provider = providerField.select.value as AiProvider
    const nextConfig: AiConfig = {
      provider,
      baseUrl: baseUrlField.input.value
        .trim()
        .replace(/\/+$/, '')
        .replace(/\/chat\/completions$/i, ''),
      model: modelField.input.value.trim(),
      apiKey: enteredKey || (
        provider === currentAiConfig.provider ? currentAiConfig.apiKey : ''
      ),
    }
    try {
      if (!nextConfig.baseUrl) throw new Error('请先配置 Base URL')
      if (!nextConfig.model) throw new Error('请先配置 Model')
      await saveAiConfig(nextConfig)
      currentAiConfig = nextConfig
      apiKeyField.input.value = ''
      configStatus.style.color = '#067647'
      updateConfigStatus(nextConfig, '配置已保存')
    } catch (error) {
      configStatus.style.display = 'block'
      configStatus.style.color = '#b42318'
      configStatus.textContent = error instanceof Error
        ? `配置保存失败：${error.message}`
        : '配置保存失败，请重试。'
    }
  })
  clearConfigButton.addEventListener('click', async () => {
    if (!window.confirm('确定要清空 AI 配置吗？')) return
    await clearAiConfig()
    currentAiConfig = { ...DEFAULT_AI_CONFIG }
    providerField.select.value = DEFAULT_AI_CONFIG.provider
    baseUrlField.input.value = DEFAULT_AI_CONFIG.baseUrl
    modelField.input.value = DEFAULT_AI_CONFIG.model
    apiKeyField.input.value = ''
    configStatus.style.color = '#667085'
    updateConfigStatus(currentAiConfig, 'AI 配置已清空')
  })

  panel.append(header, tabs, greetingView, chatView, askView, settingsView, footerStatus)
  widget.append(panel, collapsedControls)
  document.body.appendChild(widget)
  showMainTab(0)
  setPanelOpen(false, false)

  const defaultPosition = applyPosition({
    left: window.innerWidth - collapsedControls.getBoundingClientRect().width - 24,
    top: window.innerHeight - collapsedControls.getBoundingClientRect().height - 24,
  })
  loadPanelPosition()
    .then((position) => {
      if (position) applyPosition(position)
      else applyPosition(defaultPosition)
    })
    .catch(() => applyPosition(defaultPosition))

  Promise.all([
    loadSavedResume(),
    loadLastJobContext(),
    loadAiConfig(),
    loadLastChat(),
    loadLastGreetings(),
    loadVoiceProfile(),
  ])
    .then(([resume, job, config, chat, greetings, voiceProfile]) => {
      currentResume = resume
      currentJd = job.jd
      currentVoiceProfile = voiceProfile
      currentAiConfig = config
      resumeField.textarea.value = resume
      greetingJobField.textarea.value = job.jd
      voiceExamplesField.textarea.value = voiceProfile.examples
      voiceEmphasisField.textarea.value = voiceProfile.emphasis
      chatField.textarea.value = chat
      providerField.select.value = config.provider
      baseUrlField.input.value = config.baseUrl
      modelField.input.value = config.model
      apiKeyField.input.value = ''
      updateConfigStatus(config)
      updateJdSummary()
      updateVoiceProfileSummary()
      if (greetings.length) renderResults(greetingResults, greetings)
      if (job.jd) {
        jobStatus.style.display = 'block'
        jobStatus.textContent = '已加载上一次读取的岗位内容。'
      }
    })
    .catch(() => setStatus('本地数据加载失败，请刷新后重试'))
}

function injectExtensionUi() {
  injectFloatingPanel()
}

function init() {
  try {
    if (!location.hostname.endsWith('zhipin.com')) return
    injectExtensionUi()

    if (!document.body) {
      document.addEventListener('DOMContentLoaded', injectExtensionUi, { once: true })

      const observer = new MutationObserver(() => {
        if (!document.body) return
        injectExtensionUi()
        observer.disconnect()
      })

      observer.observe(document.documentElement, { childList: true, subtree: true })
    }
  } catch (error) {
    console.error('[job-ai] content script init failed', error)
  }
}

init()
