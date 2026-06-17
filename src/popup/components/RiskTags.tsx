import type { RiskItem } from '../../types/job'

export function RiskTags({ risks }: { risks: RiskItem[] }) {
  return (
    <div className="risk-section">
      <div className="subheading">
        <h3>风险提示</h3>
        <span>仅供辅助判断</span>
      </div>
      {risks.length === 0 ? (
        <div className="safe-notice">未发现明显风险关键词</div>
      ) : (
        <div className="risk-list">
          {risks.map((risk) => (
            <div className="risk-card" key={risk.category}>
              <strong>{risk.label}</strong>
              <span>命中：{risk.keywords.join('、')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
