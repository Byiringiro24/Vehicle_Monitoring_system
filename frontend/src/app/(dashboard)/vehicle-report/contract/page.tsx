'use client';
/**
 * AMASEZERANO YO GUKORESHA MOTO — Contract Generator
 *
 * Generates the exact format of the ValQuor/ARTIC motorcycle lease contract.
 * - Select a MotoDriver from the database
 * - System fills in their details automatically
 * - Preview on screen, then print or export PDF
 * - Both Kinyarwanda (original) and English versions
 */
import { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motoApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { FileText, Printer, Download, User, Calendar, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

type Lang = 'rw' | 'en';

export default function ContractPage() {
  const { user } = useAuthStore();
  const orgName  = (user as any)?.organization?.name ?? 'ValQuor Ltd';
  const printRef = useRef<HTMLDivElement>(null);

  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [contractDate,     setContractDate]     = useState(new Date().toISOString().slice(0, 10));
  const [startDate,        setStartDate]        = useState(new Date().toISOString().slice(0, 10));
  const [lang,             setLang]             = useState<Lang>('rw');

  const { data: drivers = [] } = useQuery({
    queryKey: ['moto-drivers-contract'],
    queryFn:  () => motoApi.listDrivers({ status: 'ACTIVE' }),
  });
  const driverList = Array.isArray(drivers) ? drivers : (drivers as any)?.data ?? [];
  const driver     = driverList.find((d: any) => d.id === selectedDriverId) as any;

  async function exportPdf() {
    const { jsPDF } = await import('jspdf');
    const el = document.getElementById('contract-print');
    if (!el) return;

    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    // Use html method for exact rendering
    doc.html(el, {
      callback: (d) => d.save(`contract-${driver?.firstName ?? 'driver'}-${contractDate}.pdf`),
      x: 10, y: 10, width: 190, windowWidth: el.scrollWidth,
    });
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Contract Generator</h1>
          <p className="text-gray-500 text-sm mt-0.5">AMASEZERANO YO GUKORESHA MOTO Y'AMASHANYARAZI</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setLang(l => l === 'rw' ? 'en' : 'rw')}
            className="flex items-center gap-1.5 px-4 py-2 border border-gray-200 dark:border-gray-700 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition">
            {lang === 'rw' ? '🇷🇼 Kinyarwanda' : '🇬🇧 English'}
          </button>
          <button onClick={() => window.print()}
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl transition">
            <Printer size={14}/> Print
          </button>
          <button onClick={exportPdf}
            className="flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-xl transition">
            <Download size={14}/> PDF
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 space-y-4 no-print">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
              Select Driver
            </label>
            <select value={selectedDriverId} onChange={e => setSelectedDriverId(e.target.value)}
              className="w-full border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300">
              <option value="">— Choose a driver —</option>
              {driverList.map((d: any) => (
                <option key={d.id} value={d.id}>
                  {d.firstName} {d.lastName} ({d.phone})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
              Contract Date
            </label>
            <input type="date" value={contractDate} onChange={e => setContractDate(e.target.value)}
              className="w-full border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300"/>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
              Start Date
            </label>
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
              className="w-full border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300"/>
          </div>
        </div>
        {!selectedDriverId && (
          <p className="text-sm text-amber-600 dark:text-amber-400 flex items-center gap-2">
            <span className="text-lg">ℹ️</span> Select a driver above to populate the contract with their details.
          </p>
        )}
      </div>

      {/* ── Printable Contract ─────────────────────────────────────────── */}
      <div ref={printRef} id="contract-print"
        className="bg-white rounded-2xl border border-gray-200 shadow-sm print:border-0 print:shadow-none print:rounded-none"
        style={{ fontFamily: 'Times New Roman, serif', color: '#000' }}>

        <div className="p-8 max-w-[720px] mx-auto space-y-5">

          {/* Logo + Title */}
          <div className="text-center space-y-2 border-b-2 border-gray-900 pb-5">
            {/* Logo placeholder — will show org logo if uploaded */}
            <div className="flex justify-center mb-3">
              <div className="border-2 border-gray-900 rounded-xl p-3 inline-block">
                <p className="text-2xl font-black tracking-wider">CV</p>
              </div>
            </div>
            <p className="text-xs font-semibold text-gray-600 uppercase tracking-widest">{orgName}</p>
            <h1 className="text-lg font-black uppercase tracking-wide">
              {lang === 'rw'
                ? "AMASEZERANO YO GUKORESHA MOTO Y'AMASHANYARAZI"
                : 'ELECTRIC MOTORCYCLE USAGE AGREEMENT'}
            </h1>
          </div>

          {/* Contract date + parties */}
          <div className="space-y-3 text-sm leading-relaxed">
            <p>
              {lang === 'rw'
                ? <>Aya masezerano yakozwe ku itariki <strong>{new Date(contractDate).toLocaleDateString('fr-RW', { day: 'numeric', month: 'long', year: 'numeric' })}</strong> hagati ya:</>
                : <>This agreement is made on <strong>{new Date(contractDate).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })}</strong> between:</>
              }
            </p>

            <div className="ml-4 space-y-2">
              <p><strong>1. {orgName}</strong>{lang === 'rw' ? ', sosiyete yanditswe mu Rwanda, ihagarariwe na' : ', a company incorporated in Rwanda, represented by'} <strong>INEZA SANO Irenée</strong>, {lang === 'rw' ? 'yitwa muri aya masezerano' : 'hereinafter referred to as'} "<strong>{lang === 'rw' ? "Nyir'ikinyabiziga" : 'Vehicle Owner'}</strong>"</p>
              <p>
                <strong>{lang === 'rw' ? '2. Bwana/Madame' : '2. Mr./Mrs.'}</strong>{' '}
                <span className={cn('border-b border-gray-900 inline-block min-w-[200px] text-center',
                  driver ? 'font-semibold' : 'text-gray-400')}>
                  {driver ? `${driver.firstName} ${driver.lastName}` : '……………………………………………………………'}
                </span>
              </p>
              <p>
                {lang === 'rw' ? 'Indangamuntu No.' : 'National ID No.'}{' '}
                <span className={cn('border-b border-gray-900 inline-block min-w-[160px] text-center',
                  driver?.nationalId ? 'font-semibold' : 'text-gray-400')}>
                  {driver?.nationalId ?? '…………………………………………'}
                </span>
              </p>
              <p>
                {lang === 'rw' ? 'Telefoni:' : 'Phone:'}{' '}
                <span className={cn('border-b border-gray-900 inline-block min-w-[140px] text-center',
                  driver?.phone ? 'font-semibold' : 'text-gray-400')}>
                  {driver?.phone ?? '……………………………………'}
                </span>
                {'  '}
                {lang === 'rw' ? 'Aderesi:' : 'Address:'}{' '}
                <span className={cn('border-b border-gray-900 inline-block min-w-[160px] text-center',
                  driver?.address ? 'font-semibold' : 'text-gray-400')}>
                  {driver?.address ?? '………………………………………'}
                </span>
              </p>
              <p>{lang === 'rw' ? 'Yitwa muri aya masezerano' : 'hereinafter referred to as'} "<strong>{lang === 'rw' ? 'Umushoferi' : 'Driver'}</strong>"</p>
            </div>
          </div>

          {/* Articles */}
          {[
            {
              num: 1,
              title: lang === 'rw' ? "Intego y'Amasezerano" : 'Purpose of the Agreement',
              body: lang === 'rw'
                ? <p>{`Nyir'ikinyabiziga aha Umushoferi moto y'amashanyarazi (`}<strong>{driver?.bikeModel ?? 'SPIRO M…..'}</strong>{`) ifite Plaki `}<strong className={driver?.plateNumber ? '' : 'text-gray-400'}>{driver?.plateNumber ?? '……………………'}</strong>{` ngo ayikoreshe mu bikorwa byo gutwara abantu gusa ku nyungu, hakurikijwe amabwiriza akurikira ari mu ngingo 8.`}</p>
                : <p>{`The Vehicle Owner provides the Driver with an electric motorcycle (`}<strong>{driver?.bikeModel ?? 'SPIRO M…..'}</strong>{`) with Plate `}<strong className={driver?.plateNumber ? '' : 'text-gray-400'}>{driver?.plateNumber ?? '……………………'}</strong>{` for exclusive use in passenger transport activities, subject to the rules in Article 8.`}</p>,
            },
            {
              num: 2,
              title: lang === 'rw' ? 'Ubwishyu bwa Buri Munsi' : 'Daily Payment',
              body: lang === 'rw'
                ? <ul className="list-disc ml-5 space-y-1">
                    <li>Umushoferi azajya yishyura Amafaranga y'u Rwanda <strong>{driver?.dailyRate ? `ibihumbi ${(driver.dailyRate/1000).toFixed(0)}` : 'bitandatu'} ({driver?.dailyRate?.toLocaleString() ?? '6,000'} Frw)</strong> buri munsi cyangwa <strong>{driver?.weeklyRate ? `${(driver.weeklyRate/1000).toFixed(0)},000 Frw` : '7,000 Frw'}</strong> iminsi 6 mu cyumweru.</li>
                    <li>Ubwishyu bugomba gukorwa buri munsi mbere ya saa tatu z'ijoro (9:00 PM), hakoreshejwe amafaranga mu ntoki cyangwa Mobile Money.</li>
                    <li>Kudatanga ubwishyu nta mpamvu zifatika bituma amasezerano ahagarikwa kandi moto igasubizwa Nyirayo nta nteguza itanzwe.</li>
                  </ul>
                : <ul className="list-disc ml-5 space-y-1">
                    <li>The Driver shall pay <strong>RWF {driver?.dailyRate?.toLocaleString() ?? '6,000'} per day</strong> or <strong>RWF {driver?.weeklyRate?.toLocaleString() ?? '7,000'}</strong> for 6 days per week.</li>
                    <li>Payment must be made daily before 9:00 PM via cash or Mobile Money.</li>
                    <li>Failure to pay without valid reason results in immediate contract termination and return of the motorcycle.</li>
                  </ul>,
            },
            {
              num: 3,
              title: lang === 'rw' ? 'Gusana no Kubungabunga' : 'Maintenance & Care',
              body: lang === 'rw'
                ? <ul className="list-disc ml-5 space-y-1">
                    <li>Umushoferi azajya akoresha moto ibyangiritse nk'uko byumvikanywe haruguru.</li>
                    <li>Umushoferi agomba gutangaza ako kanya iyo moto yangiritse cyangwa ifite ikibazo.</li>
                    <li>Nta wemerewe gusimbuza cyangwa guhindura ibice bya moto utabiherewe uburenganzira n'{orgName}.</li>
                    <li>Umushoferi agomba kwiyishyurira kontervisiyon za polisi n'andi makosa yose yakorewe mu muhanda.</li>
                  </ul>
                : <ul className="list-disc ml-5 space-y-1">
                    <li>The Driver shall use the motorcycle responsibly as agreed.</li>
                    <li>Any damage or malfunction must be reported immediately.</li>
                    <li>No parts may be replaced or modified without written consent from {orgName}.</li>
                    <li>The Driver is personally responsible for all traffic fines and violations.</li>
                  </ul>,
            },
            {
              num: 4,
              title: lang === 'rw' ? 'Imikoreshereze ya Moto' : 'Vehicle Usage',
              body: lang === 'rw'
                ? <ul className="list-disc ml-5 space-y-1">
                    <li>Moto izakoreshwa mu bikorwa byemewe gutwara abantu gusa kandi mu gihugu cy'u Rwanda.</li>
                    <li>Umushoferi agomba kugendera ku mategeko y'umuhanda, gusukura moto, no kuyicharge neza.</li>
                    <li>Moto ntigomba gutizwa cyangwa gutangirwa undi muntu atabiherewe uburenganzira.</li>
                    <li>Nta mushoferi wemerewe kujyana moto hanze y'umujyi wa Kigali atabimenyesheje ubuyobozi.</li>
                  </ul>
                : <ul className="list-disc ml-5 space-y-1">
                    <li>The motorcycle shall be used exclusively for licensed passenger transport within Rwanda.</li>
                    <li>The Driver must comply with all traffic laws, keep the vehicle clean and properly charged.</li>
                    <li>The motorcycle may not be lent or transferred to any third party.</li>
                    <li>Taking the motorcycle outside Kigali requires prior notice to management.</li>
                  </ul>,
            },
            {
              num: 5,
              title: lang === 'rw' ? "Igihe cy'Amasezerano n'Iseswa" : 'Duration & Termination',
              body: lang === 'rw'
                ? <ul className="list-disc ml-5 space-y-1">
                    <li>Ayamasezerano atangiye kuva ku itariki ya <strong>{new Date(startDate).toLocaleDateString('fr-RW', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>.</li>
                    <li>Umushoferi ashobora guhagarika aya masezerano yanditse mbere y'iminsi 7.</li>
                    <li>Nyir'ikinyabiziga ashobora guhagarika amasezerano ako kanya mu gihe Umushoferi yarenze ku mategeko, atishyura ku gihe, cyangwa ayikoresha nabi.</li>
                  </ul>
                : <ul className="list-disc ml-5 space-y-1">
                    <li>This agreement commences on <strong>{new Date(startDate).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>.</li>
                    <li>The Driver may terminate with 7 days written notice.</li>
                    <li>The Vehicle Owner may terminate immediately if the Driver violates any terms, fails to pay, or misuses the vehicle.</li>
                  </ul>,
            },
            {
              num: 6,
              title: lang === 'rw' ? 'Gusubiza Moto' : 'Return of Vehicle',
              body: <p>{lang === 'rw'
                ? "Iyo amasezerano arangiye cyangwa ahagaritswe, Umushoferi agomba gusubiza moto iri mu buryo bwiza. Umushoferi usheshe amasezerano agomba no gusubiza umwenda w'akazi (jule)."
                : 'Upon termination, the Driver must return the motorcycle in good condition. The Driver must also return the riding safety equipment (helmet/jacket) provided at assignment.'
              }</p>,
            },
            {
              num: 7,
              title: lang === 'rw' ? "Uburyo bwo Gukemura Impaka" : 'Dispute Resolution',
              body: <p>{lang === 'rw'
                ? "Impaka zose zishobora kuvuka muri aya masezerano zizakemurwa mu bwumvikane, naho bidashobotse zikajyanwa mu buyobozi bw'inzego z'ibanze cyangwa inkiko z'igihugu."
                : 'All disputes arising from this agreement shall first be resolved amicably. If that fails, they shall be referred to the competent local authorities or courts of Rwanda.'
              }</p>,
            },
          ].map(article => (
            <div key={article.num} className="space-y-1.5">
              <h2 className="font-bold text-sm uppercase">
                {article.num}. {article.title}
              </h2>
              <div className="text-sm leading-relaxed ml-4">{article.body}</div>
            </div>
          ))}

          {/* Important note */}
          <div className="border-2 border-gray-900 p-3 text-xs font-semibold uppercase leading-relaxed">
            {lang === 'rw'
              ? "AYA MASEZERANO KU MUGEREKA HAJYAHO: KOPI Y'INDANGAMUNTU + KOPI Y'URUHUSHYA RWO GUTWARA IBINYABIZIGA KATEGORI B. AYA MASEZERANO YIFASHISHWA MU GUHAGARIKISHA URUHUSHYA RWO GUTWARA IBINYABIZIGA MU GIHE UMUSHOFERI ASHYIZE IBIRARANE CYANGWA ATISHYUYE KONTERVISIYON."
              : "THIS AGREEMENT MUST BE ACCOMPANIED BY: COPY OF NATIONAL ID + COPY OF CATEGORY B DRIVING LICENSE. THIS AGREEMENT IS USED TO SUSPEND THE DRIVER'S LICENSE IN CASE OF UNPAID FINES OR OUTSTANDING DEBTS."
            }
          </div>

          {/* Signatures */}
          <div className="grid grid-cols-2 gap-8 pt-6">
            <div className="space-y-4">
              <p className="font-bold text-sm">
                {lang === 'rw' ? "Ku ruhande rw'" : 'On behalf of'} {orgName}
              </p>
              <div className="border-b-2 border-gray-900 h-16"/>
              <div className="text-xs space-y-1">
                <p><strong>{lang === 'rw' ? 'Izina:' : 'Name:'}</strong> INEMA DIVINE (Operations Assistant)</p>
                <p><strong>{lang === 'rw' ? 'Itariki:' : 'Date:'}</strong> {new Date(contractDate).toLocaleDateString()}</p>
              </div>
            </div>
            <div className="space-y-4">
              <p className="font-bold text-sm">
                {lang === 'rw' ? 'Ku ruhande rw\' Umushoferi' : 'Driver Signature'}
              </p>
              <div className="border-b-2 border-gray-900 h-16"/>
              <div className="text-xs space-y-1">
                <p><strong>{lang === 'rw' ? 'Izina:' : 'Name:'}</strong>{' '}
                  {driver ? `${driver.firstName} ${driver.lastName}` : '…………………………………'}
                </p>
                <p><strong>{lang === 'rw' ? 'Itariki:' : 'Date:'}</strong> {new Date(contractDate).toLocaleDateString()}</p>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="text-center text-xs text-gray-400 border-t border-gray-200 pt-4">
            {orgName} · ARTIC VMS · {lang === 'rw' ? 'Aya masezerano yakorwa na sisiteme ya' : 'Generated by'} ARTIC VMS
          </div>
        </div>
      </div>

      <style jsx global>{`
        @media print {
          body * { visibility: hidden; }
          #contract-print, #contract-print * { visibility: visible; }
          #contract-print { position: absolute; left: 0; top: 0; width: 100%; }
          .no-print { display: none !important; }
        }
      `}</style>
    </div>
  );
}
