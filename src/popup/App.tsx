import { useEffect, useMemo, useState } from 'react'
import { detectJobRisks, extractBossJobInfo } from '../content/bossExtractor'
import { fillBossChatInput } from '../content/bossFiller'
import { analyzeJobMatch, generateGreeting } from '../services/aiService'
import {
  clearResume,
  getAiConfig,
  getResume,
  saveAiConfig,
  saveResume,
} from '../services/storageService'
import type {
  AiConfig,
  GreetingItem,
  GreetingStyle,
  JobAnalysisResult,
} from '../types/ai'
import type { JobInfo } from '../types/job'
import { FloatingPanel } from './components/FloatingPanel'
import { GreetingGenerator } from './components/GreetingGenerator'
import { JobInfoCard } from './components/JobInfoCard'
import { MatchAnalysis } from './components/MatchAnalysis'
import { ResumeSettings } from './components/ResumeSettings'
import { RiskTags } from './components/RiskTags'

type Tab = 'job' | 'greeting' | 'match' | 'resume'
type StatusKind = 'info' | 'success' | 'error'

const defaultConfig: AiConfig = {
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4.1-mini',
}

const tabs: Array<[Tab, string]> = [
  ['job', '岗位'],
  ['greeting', '话术'],
  ['match', '匹配'],
  ['resume', '简历'],
]

function isBossPage() {
  return location.hostname === 'zhipin.com' || location.hostname.endsWith('.zhipin.com')
}

export default function App() {
  const bossPage = isBossPage()
  const [open, setOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<Tab>('job')
  const [jobInfo, setJobInfo] = useState<JobInfo>({})
  const [resume, setResume] = useState('')
  const [config, setConfig] = useState<AiConfig>(defaultConfig)
  const [greetings, setGreetings] = useState<GreetingItem[]>([])
  const [analysis, setAnalysis] = useState<JobAnalysisResult | null>(null)
  const [style, setStyle] = useState<GreetingStyle>('natural')
  const [jobLoading, setJobLoading] = useState(false)
  const [greetingLoading, setGreetingLoading] = useState(false)
  const [analysisLoading, setAnalysisLoading] = useState(false)
  const [status, setStatus] = useState<{ message: string; kind: StatusKind } | null>(null)

  const risks = useMemo(() => detectJobRisks(jobInfo), [jobInfo])
  const hasJob = Boolean(jobInfo.title || jobInfo.company || jobInfo.description)
  const canUseAi = hasJob && Boolean(resume.trim())

  function showStatus(message: string, kind: StatusKind = 'info') {
    setStatus({ message, kind })
    window.setTimeout(() => setStatus(null), 3200)
  }

  function readJobInfo(showFeedback = true) {
    if (!bossPage) {
      setJobInfo({})
      setJobLoading(false)
      if (showFeedback) {
        showStatus('当前不是 BOSS 岗位页面，仅用于插件注入测试。', 'info')
      }
      return
    }

    setJobLoading(true)
    window.setTimeout(() => {
      const result = extractBossJobInfo()
      setJobInfo(result)
      setJobLoading(false)
      if (!showFeedback) return
      if (result.title || result.company || result.description) {
        showStatus('岗位信息已更新', 'success')
      } else {
        showStatus('未读取到岗位信息，请打开岗位详情页后重试', 'error')
      }
    }, 120)
  }

  useEffect(() => {
    Promise.all([getResume(), getAiConfig()]).then(([savedResume, savedConfig]) => {
      setResume(savedResume)
      setConfig(savedConfig)
    }).catch(() => showStatus('本地配置读取失败', 'error'))
    if (bossPage) readJobInfo(false)
  }, [])

  async function handleGenerate() {
    if (!resume.trim()) {
      setActiveTab('resume')
      showStatus('请先填写并保存简历', 'error')
      return
    }
    if (!hasJob) {
      setActiveTab('job')
      showStatus('请先读取当前岗位信息', 'error')
      return
    }

    setGreetingLoading(true)
    try {
      const result = await generateGreeting(resume, jobInfo, style)
      setGreetings(result.greetings)
      showStatus(result.source === 'mock' ? '已生成 Mock 话术' : 'AI 话术生成完成', 'success')
    } catch (error) {
      showStatus(error instanceof Error ? error.message : '话术生成失败', 'error')
    } finally {
      setGreetingLoading(false)
    }
  }

  async function handleAnalyze() {
    if (!canUseAi) {
      showStatus('请先保存简历并读取岗位信息', 'error')
      return
    }

    setAnalysisLoading(true)
    try {
      const result = await analyzeJobMatch(resume, jobInfo)
      setAnalysis(result)
      showStatus('岗位匹配分析完成', 'success')
    } catch (error) {
      showStatus(error instanceof Error ? error.message : '岗位分析失败', 'error')
    } finally {
      setAnalysisLoading(false)
    }
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      showStatus('话术已复制', 'success')
    } catch {
      showStatus('复制失败，请手动选择文本', 'error')
    }
  }

  function handleFill(text: string) {
    const filled = fillBossChatInput(text)
    showStatus(
      filled ? '已填入聊天框，请确认后手动发送' : '未找到输入框，请先打开 BOSS 聊天窗口',
      filled ? 'success' : 'error',
    )
  }

  async function handleSaveResume() {
    try {
      await saveResume(resume)
      showStatus('简历已保存在浏览器本地', 'success')
    } catch {
      showStatus('简历保存失败', 'error')
    }
  }

  async function handleClearResume() {
    await clearResume()
    setResume('')
    setGreetings([])
    setAnalysis(null)
    showStatus('本地简历已清空', 'success')
  }

  async function handleSaveConfig() {
    try {
      await saveAiConfig(config)
      showStatus(config.apiKey ? 'AI 设置已保存' : '已切换为 Mock 模式', 'success')
    } catch {
      showStatus('AI 设置保存失败', 'error')
    }
  }

  const subtitle = [jobInfo.company, jobInfo.title].filter(Boolean).join(' · ')

  return (
    <FloatingPanel
      open={open}
      subtitle={subtitle}
      onToggle={() => setOpen((value) => !value)}
    >
      <nav className="tab-bar">
        {tabs.map(([value, label]) => (
          <button
            className={activeTab === value ? 'active' : ''}
            onClick={() => setActiveTab(value)}
            key={value}
          >
            {label}
            {value === 'job' && risks.length > 0 && <i>{risks.length}</i>}
          </button>
        ))}
      </nav>

      <main className="panel-content">
        {activeTab === 'job' && (
          <>
            <JobInfoCard
              jobInfo={jobInfo}
              loading={jobLoading}
              isBossPage={bossPage}
              onRefresh={readJobInfo}
            />
            {bossPage && <RiskTags risks={risks} />}
          </>
        )}
        {activeTab === 'greeting' && (
          <GreetingGenerator
            greetings={greetings}
            style={style}
            loading={greetingLoading}
            disabled={!canUseAi}
            onStyleChange={setStyle}
            onGenerate={handleGenerate}
            onCopy={handleCopy}
            onFill={handleFill}
          />
        )}
        {activeTab === 'match' && (
          <MatchAnalysis
            analysis={analysis}
            loading={analysisLoading}
            disabled={!canUseAi}
            onAnalyze={handleAnalyze}
          />
        )}
        {activeTab === 'resume' && (
          <ResumeSettings
            resume={resume}
            config={config}
            onResumeChange={setResume}
            onConfigChange={setConfig}
            onSaveResume={handleSaveResume}
            onClearResume={handleClearResume}
            onSaveConfig={handleSaveConfig}
          />
        )}
      </main>

      <footer className="panel-footer">
        <span className="privacy-dot" />
        简历默认仅存本地，内容不会自动发送
      </footer>
      {status && <div className={`toast toast-${status.kind}`}>{status.message}</div>}
    </FloatingPanel>
  )
}
