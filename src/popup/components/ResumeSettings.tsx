import type { AiConfig } from '../../types/ai'

interface ResumeSettingsProps {
  resume: string
  config: AiConfig
  onResumeChange: (value: string) => void
  onConfigChange: (config: AiConfig) => void
  onSaveResume: () => void
  onClearResume: () => void
  onSaveConfig: () => void
}

export function ResumeSettings({
  resume,
  config,
  onResumeChange,
  onConfigChange,
  onSaveResume,
  onClearResume,
  onSaveConfig,
}: ResumeSettingsProps) {
  return (
    <div className="section-stack">
      <div className="section-heading">
        <div>
          <h2>我的简历</h2>
          <p>默认仅保存在浏览器本地</p>
        </div>
      </div>
      <label className="field">
        <span>简历文本</span>
        <textarea
          value={resume}
          onChange={(event) => onResumeChange(event.target.value)}
          placeholder="粘贴简历内容，建议包含技能、项目职责与成果…"
          rows={11}
        />
        <small>{resume.length} 字</small>
      </label>
      <div className="split-actions">
        <button className="ghost-button danger" onClick={onClearResume}>清空</button>
        <button className="primary-button" onClick={onSaveResume}>保存简历</button>
      </div>

      <details className="api-settings">
        <summary>AI API 设置（可选）</summary>
        <p>未填写 API Key 时自动使用本地 Mock。Key 将保存在 Chrome Storage。</p>
        <label className="field">
          <span>Base URL</span>
          <input
            value={config.baseUrl}
            onChange={(event) => onConfigChange({ ...config, baseUrl: event.target.value })}
          />
        </label>
        <label className="field">
          <span>模型</span>
          <input
            value={config.model}
            onChange={(event) => onConfigChange({ ...config, model: event.target.value })}
          />
        </label>
        <label className="field">
          <span>API Key</span>
          <input
            type="password"
            value={config.apiKey}
            onChange={(event) => onConfigChange({ ...config, apiKey: event.target.value })}
            placeholder="请输入 API Key"
          />
        </label>
        <button className="secondary-button full" onClick={onSaveConfig}>保存 API 设置</button>
      </details>
    </div>
  )
}
