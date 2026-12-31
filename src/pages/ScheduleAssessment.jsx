import PageHero from '../components/PageHero'
import ReassessmentPanel from '../components/ReassessmentPanel'

export default function ScheduleAssessment() {
  return (
    <>
      <PageHero title="Jadwal Asesmen" subtitle="Pilih pasien dan tentukan tanggal asesmen ulang" />
      <div className="page page-body">
        <ReassessmentPanel />
      </div>
    </>
  )
}
