import type { ReactNode } from 'react'

interface FloatingPanelProps {
  open: boolean
  title?: string
  subtitle?: string
  children: ReactNode
  onToggle: () => void
}

export function FloatingPanel({
  open,
  title = 'AI 求职助手',
  subtitle,
  children,
  onToggle,
}: FloatingPanelProps) {
  return (
    <div className="assistant-root">
      {open && (
        <section className="assistant-panel" aria-label="AI 求职助手">
          <header className="panel-header">
            <div className="brand-mark">AI</div>
            <div className="header-copy">
              <strong>{title}</strong>
              <span>{subtitle || '读取岗位，准备你的下一次沟通'}</span>
            </div>
            <button className="icon-button" onClick={onToggle} aria-label="关闭面板">
              ×
            </button>
          </header>
          {children}
        </section>
      )}
      <button
        className={`floating-button ${open ? 'is-open' : ''}`}
        onClick={onToggle}
        aria-label={open ? '收起 AI 求职助手' : '打开 AI 求职助手'}
      >
        {open ? '×' : 'AI'}
      </button>
    </div>
  )
}
