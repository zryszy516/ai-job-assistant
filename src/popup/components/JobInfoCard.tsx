import type { JobInfo } from '../../types/job'

interface JobInfoCardProps {
  jobInfo: JobInfo
  loading: boolean
  isBossPage: boolean
  onRefresh: () => void
}

const fields: Array<[keyof JobInfo, string]> = [
  ['title', '岗位'],
  ['company', '公司'],
  ['salary', '薪资'],
  ['location', '地点'],
  ['experience', '经验'],
  ['education', '学历'],
  ['recruiter', '招聘者'],
  ['companyInfo', '公司信息'],
]

export function JobInfoCard({
  jobInfo,
  loading,
  isBossPage,
  onRefresh,
}: JobInfoCardProps) {
  const hasInfo = fields.some(([key]) => jobInfo[key])

  if (!isBossPage) {
    return (
      <div className="section-stack">
        <div className="section-heading">
          <div>
            <h2>注入测试</h2>
            <p>Content Script 已在当前页面运行</p>
          </div>
        </div>
        <div className="test-page-notice">
          当前不是 BOSS 岗位页面，仅用于插件注入测试。
        </div>
      </div>
    )
  }

  return (
    <div className="section-stack">
      <div className="section-heading">
        <div>
          <h2>当前岗位</h2>
          <p>信息仅从当前页面读取</p>
        </div>
        <button className="secondary-button compact" onClick={onRefresh} disabled={loading}>
          {loading ? '读取中…' : '重新读取'}
        </button>
      </div>

      {!hasInfo ? (
        <div className="empty-state">
          <strong>暂未读取到岗位信息</strong>
          <span>请确认已打开 BOSS 直聘岗位详情，再点击重新读取。</span>
        </div>
      ) : (
        <>
          <div className="info-grid">
            {fields.map(([key, label]) => jobInfo[key] && (
              <div className={key === 'companyInfo' ? 'info-item wide' : 'info-item'} key={key}>
                <span>{label}</span>
                <strong>{jobInfo[key]}</strong>
              </div>
            ))}
          </div>
          {jobInfo.description && (
            <div className="description-card">
              <span className="eyebrow">岗位描述</span>
              <p>{jobInfo.description}</p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
