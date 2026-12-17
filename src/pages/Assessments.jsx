import AssessmentsView from '../components/AssessmentsView'
import ExportPanel from '../components/ExportPanel'

export default function Assessments() {
  return (
    <>
      <AssessmentsView mode="mine" />
      <div className="page page-body">
        <ExportPanel selfOnly />
      </div>
    </>
  )
}
