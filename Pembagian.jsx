import PageHero from '../components/PageHero'
import NewPatientDistribution from '../components/NewPatientDistribution'
import ReassessmentShare from '../components/ReassessmentShare'

const SHARE_ICON = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="6" cy="12" r="2.5" />
    <circle cx="18" cy="6" r="2.5" />
    <circle cx="18" cy="18" r="2.5" />
    <path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6" />
  </svg>
)

export default function Pembagian({ tab = 'ulang' }) {
  return (
    <>
      <PageHero
        title="Pembagian"
        subtitle="Bagi pasien asesmen ulang dan pasien baru ke apoteker yang bertugas"
        icon={SHARE_ICON}
        breadcrumb={['Beranda', 'Pembagian']}
        tabs={[
          { to: '/pembagian', label: 'Asesmen Ulang', end: true },
          { to: '/pembagian/baru', label: 'Pasien Baru' },
        ]}
      />
      <div className="page page-body">{tab === 'baru' ? <NewPatientDistribution /> : <ReassessmentShare />}</div>
    </>
  )
}
