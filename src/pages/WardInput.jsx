import PageHero from '../components/PageHero'
import WardBulkInput from '../components/WardBulkInput'

export default function WardInput() {
  return (
    <>
      <PageHero
        title="Input per Ruangan"
        subtitle="Tempel banyak pasien satu ruangan sekaligus menjadi asesmen"
        breadcrumb={['Beranda', 'Asesmen Pasien', 'Input per Ruangan']}
        tabs={[
          { to: '/assessments', label: 'Asesmen Saya', end: true },
          { to: '/assessments/ruangan', label: 'Input per Ruangan' },
        ]}
      />
      <div className="page page-body">
        <WardBulkInput />
      </div>
    </>
  )
}
