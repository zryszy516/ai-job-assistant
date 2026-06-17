import type { GreetingItem, GreetingStyle } from '../../types/ai'

interface GreetingGeneratorProps {
  greetings: GreetingItem[]
  style: GreetingStyle
  loading: boolean
  disabled: boolean
  onStyleChange: (style: GreetingStyle) => void
  onGenerate: () => void
  onCopy: (text: string) => void
  onFill: (text: string) => void
}

const styleOptions: Array<[GreetingStyle, string]> = [
  ['natural', '自然'],
  ['technical', '技术'],
  ['proactive', '积极'],
]

export function GreetingGenerator({
  greetings,
  style,
  loading,
  disabled,
  onStyleChange,
  onGenerate,
  onCopy,
  onFill,
}: GreetingGeneratorProps) {
  return (
    <div className="section-stack">
      <div className="section-heading">
        <div>
          <h2>生成打招呼语</h2>
          <p>生成后请确认内容，再决定是否使用</p>
        </div>
      </div>

      <div className="tone-picker">
        <span>偏好语气</span>
        <div>
          {styleOptions.map(([value, label]) => (
            <button
              className={style === value ? 'selected' : ''}
              onClick={() => onStyleChange(value)}
              key={value}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <button className="primary-button" onClick={onGenerate} disabled={disabled || loading}>
        {loading ? '正在生成…' : '生成 3 个版本'}
      </button>

      {greetings.length === 0 ? (
        <div className="empty-state small">
          <strong>还没有生成话术</strong>
          <span>请先保存简历，并确认已读取岗位信息。</span>
        </div>
      ) : (
        <div className="result-list">
          {greetings.map((greeting) => (
            <article className="result-card" key={greeting.id}>
              <div className="result-title">
                <strong>{greeting.title}</strong>
                <span>{greeting.content.length} 字</span>
              </div>
              <p>{greeting.content}</p>
              <div className="card-actions">
                <button className="ghost-button" onClick={() => onCopy(greeting.content)}>复制</button>
                <button className="secondary-button" onClick={() => onFill(greeting.content)}>
                  填入聊天框
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
