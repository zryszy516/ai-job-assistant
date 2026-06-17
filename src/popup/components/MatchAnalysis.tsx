import type { JobAnalysisResult } from '../../types/ai'

interface MatchAnalysisProps {
  analysis: JobAnalysisResult | null
  loading: boolean
  disabled: boolean
  onAnalyze: () => void
}

export function MatchAnalysis({
  analysis,
  loading,
  disabled,
  onAnalyze,
}: MatchAnalysisProps) {
  return (
    <div className="section-stack">
      <div className="section-heading">
        <div>
          <h2>岗位匹配分析</h2>
          <p>评分用于梳理沟通重点，不代表录用概率</p>
        </div>
      </div>
      <button className="primary-button" onClick={onAnalyze} disabled={disabled || loading}>
        {loading ? '正在分析…' : '分析岗位匹配度'}
      </button>

      {!analysis ? (
        <div className="empty-state small">
          <strong>等待分析</strong>
          <span>AI 将结合本地简历和当前岗位给出建议。</span>
        </div>
      ) : (
        <div className="analysis-result">
          <div className="score-card">
            <div className="score-ring" style={{ '--score': analysis.score } as React.CSSProperties}>
              <strong>{analysis.score}</strong>
              <span>/ 100</span>
            </div>
            <div>
              <span className="eyebrow">沟通建议</span>
              <strong className={`advice advice-${analysis.advice}`}>{analysis.advice}</strong>
              <small>{analysis.source === 'mock' ? 'Mock 分析' : 'AI 分析'}</small>
            </div>
          </div>

          <div className="analysis-block">
            <h3>匹配理由</h3>
            <ol>{analysis.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ol>
          </div>
          <div className="analysis-block">
            <h3>最应该强调</h3>
            <p>{analysis.highlight}</p>
          </div>
          <div className="analysis-block">
            <h3>建议补足</h3>
            <div className="skill-tags">
              {analysis.missingSkills.map((skill) => <span key={skill}>{skill}</span>)}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
