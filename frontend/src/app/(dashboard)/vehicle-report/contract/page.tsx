'use client';
/**
 * Contract Generator — ARTIC VMS
 *
 * Supports two driver contract types:
 * 1. VERSEMENT — Driver pays the company a daily/weekly/monthly rate.
 *    Uses AMASEZERANO YO GUKORESHA MOTO Y'AMASHANYARAZI template.
 * 2. SALARY    — Company pays the driver a fixed monthly salary.
 *    Uses employment contract template.
 *
 * Also supports customer contracts (vehicle rental / agreement).
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motoApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { FileText, Printer, Download, Users, Bike } from 'lucide-react';
import { cn } from '@/lib/utils';

type Lang = 'rw' | 'en';
type ContractTab = 'versement' | 'salary' | 'customer';

export default function ContractPage() {
  const { user } = useAuthStore();
  const orgName  = (user as any)?.organization?.name ?? 'ValQuor Ltd';

  const [tab,            setTab]            = useState<ContractTab>('versement');
  const [selectedId,     setSelectedId]     = useState('');
  const [contractDate,   setContractDate]   = useState(new Date().toISOString().slice(0, 10));
  const [startDate,      setStartDate]      = useState(new Date().toISOString().slice(0, 10));
  const [lang,           setLang]           = useState<Lang>('rw');

  const { data: driversData = [] } = useQuery({
    queryKey: ['moto-drivers-contract'],
    queryFn:  () => motoApi.listDrivers({ status: 'ACTIVE' }),
  });
  const allDrivers = Array.isArray(driversData) ? driversData : (driversData as any)?.data ?? [];

  // Filter by contract type for the active tab
  const versementDrivers = allDrivers.filter((d: any) =>
    !d.contractType || d.contractType === 'VERSEMENT'
  );
  const salaryDrivers = allDrivers.filter((d: any) =>
    d.contractType === 'SALARY'
  );

  const displayList = tab === 'versement' ? versementDrivers : tab === 'salary' ? salaryDrivers : [];
  const driver = displayList.find((d: any) => d.id === selectedId) as any;

  const fmtDate = (d: string, locale: string) =>
    new Date(d).toLocaleDateString(locale === 'rw' ? 'fr-RW' : 'en-US', {
      day: 'numeric', month: 'long', year: 'numeric',
    });

  async function exportPdf() {
    // Use the backend Word export instead — much better quality
    try {
      const { exportApi } = await import('@/lib/api');
      const r = await exportApi.driverContract(selectedId);
      const url = URL.createObjectURL(r.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AMASEZERANO-${driver?.firstName ?? 'driver'}-${contractDate}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Fallback: print the HTML version
      window.print();
    }
  }

  return (
    <div className="space-y-5">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Contract Generator</h1>
          <p className="text-gray-500 text-sm mt-0.5">Generate driver & customer contracts automatically</p>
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
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl transition">
            <Download size={14}/> Word (.docx)
          </button>
        </div>
      </div>

      {/* ── Contract type tabs ───────────────────────────────────────────── */}
      <div className="flex gap-2 no-print">
        {([
          { key: 'versement', label: 'Versement Driver', sub: 'Pays daily/weekly/monthly rate', icon: <Bike size={16}/> },
          { key: 'salary',    label: 'Salary Driver',    sub: 'Company pays driver salary',      icon: <Users size={16}/> },
          { key: 'customer',  label: 'Customer Contract',sub: 'Vehicle rental / agreement',      icon: <FileText size={16}/> },
        ] as { key: ContractTab; label: string; sub: string; icon: React.ReactNode }[]).map(t => (
          <button
            key={t.key}
            onClick={() => { setTab(t.key); setSelectedId(''); }}
            className={cn(
              'flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-medium transition',
              tab === t.key
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
            )}
          >
            {t.icon}
            <div className="text-left">
              <p className="leading-none">{t.label}</p>
              <p className={cn('text-[10px] leading-none mt-0.5', tab === t.key ? 'text-indigo-200' : 'text-gray-400')}>{t.sub}</p>
            </div>
          </button>
        ))}
      </div>

      {/* ── Controls ─────────────────────────────────────────────────────── */}
      {tab !== 'customer' && (
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 space-y-4 no-print">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">
                Select Driver ({tab === 'versement' ? 'Versement' : 'Salary'})
              </label>
              <select value={selectedId} onChange={e => setSelectedId(e.target.value)}
                className="w-full border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300">
                <option value="">— Choose a driver —</option>
                {displayList.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.firstName} {d.lastName} ({d.phone})
                    {d.plateNumber ? ` — ${d.plateNumber}` : ''}
                  </option>
                ))}
              </select>
              {displayList.length === 0 && (
                <p className="text-xs text-amber-600 mt-1">
                  No {tab} drivers found. Register a driver with this contract type first.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">Contract Date</label>
              <input type="date" value={contractDate} onChange={e => setContractDate(e.target.value)}
                className="w-full border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300"/>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1.5 uppercase tracking-wide">Start Date</label>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
                className="w-full border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-300"/>
            </div>
          </div>
          {!selectedId && (
            <p className="text-sm text-amber-600 dark:text-amber-400 flex items-center gap-2">
              <span>ℹ️</span> Select a driver above to populate the contract with their details.
            </p>
          )}
        </div>
      )}

      {/* ── Contract preview ─────────────────────────────────────────────── */}
      {tab === 'versement' && (
        <VersementContract
          driver={driver}
          orgName={orgName}
          contractDate={contractDate}
          startDate={startDate}
          lang={lang}
          fmtDate={fmtDate}
        />
      )}
      {tab === 'salary' && (
        <SalaryContract
          driver={driver}
          orgName={orgName}
          contractDate={contractDate}
          startDate={startDate}
          lang={lang}
          fmtDate={fmtDate}
        />
      )}
      {tab === 'customer' && (
        <CustomerContractPlaceholder lang={lang} orgName={orgName} />
      )}

      <style jsx global>{`
        @media print {
          @page { size: A4 portrait; margin: 15mm 20mm 20mm 20mm; }
          body * { visibility: hidden; }
          #contract-print, #contract-print * { visibility: visible; }
          #contract-print {
            position: fixed;
            left: 0; top: 0;
            width: 100%;
            font-family: 'Times New Roman', serif;
            font-size: 11pt;
            color: #000;
          }
          .no-print { display: none !important; }
          h1, h2, h3 { page-break-after: avoid; }
          p, li { orphans: 3; widows: 3; }
          table { page-break-inside: avoid; }
        }
      `}</style>
    </div>
  );
}

// ─── VERSEMENT CONTRACT (AMASEZERANO) ────────────────────────────────────────

function VersementContract({ driver, orgName, contractDate, startDate, lang, fmtDate }: {
  driver: any; orgName: string; contractDate: string; startDate: string;
  lang: Lang; fmtDate: (d: string, l: string) => string;
}) {
  const freq = driver?.versementFrequency ?? driver?.paymentType ?? 'DAILY';
  const rateLabel = freq === 'WEEKLY'
    ? `${driver?.weeklyRate?.toLocaleString() ?? '42,000'} RWF / week (6 days)`
    : freq === 'MONTHLY'
      ? `${(driver?.dailyRate ? driver.dailyRate * 26 : 156000).toLocaleString()} RWF / month`
      : `${driver?.dailyRate?.toLocaleString() ?? '6,000'} RWF / day`;

  return (
    <div id="contract-print"
      className="bg-white rounded-2xl border border-gray-200 shadow-sm print:border-0 print:shadow-none print:rounded-none"
      style={{ fontFamily: 'Times New Roman, serif', color: '#000' }}>
      <div className="p-8 max-w-[720px] mx-auto space-y-5">

        {/* Title */}
        <div className="text-center space-y-2 border-b-2 border-gray-900 pb-5">
          <div className="flex justify-center mb-3">
            <div className="border-2 border-gray-900 rounded-xl px-4 py-2 inline-block">
              <p className="text-2xl font-black tracking-wider">CV</p>
            </div>
          </div>
          <p className="text-xs font-semibold text-gray-600 uppercase tracking-widest">{orgName}</p>
          <h1 className="text-lg font-black uppercase tracking-wide">
            {lang === 'rw'
              ? "AMASEZERANO YO GUKORESHA MOTO Y'AMASHANYARAZI"
              : "ELECTRIC MOTORCYCLE USAGE AGREEMENT (VERSEMENT)"}
          </h1>
          <p className="text-xs text-gray-500 font-medium">
            {lang === 'rw' ? 'Ubwoko bw\'amasezerano: VERSEMENT (Umushoferi yishyura isosiyete)' : 'Contract Type: VERSEMENT — Driver pays the company'}
          </p>
        </div>

        {/* Parties */}
        <div className="space-y-3 text-sm leading-relaxed">
          <p>{lang === 'rw'
            ? <>Aya masezerano yakozwe ku itariki <strong>{fmtDate(contractDate, lang)}</strong> hagati ya:</>
            : <>This agreement is made on <strong>{fmtDate(contractDate, lang)}</strong> between:</>}
          </p>
          <div className="ml-4 space-y-2">
            <p>
              <strong>1. {orgName}</strong>{' '}
              {lang === 'rw' ? ', ihagarariwe na' : ', represented by'}{' '}
              <strong>INEZA SANO Irenée</strong>, {lang === 'rw' ? 'yitwa' : 'hereinafter referred to as'} "<strong>{lang === 'rw' ? "Nyir'ikinyabiziga" : 'Vehicle Owner'}</strong>"
            </p>
            <p>
              <strong>2.</strong>{' '}
              <span className={cn('border-b border-gray-900 inline-block min-w-[200px] text-center', driver ? 'font-semibold' : 'text-gray-400')}>
                {driver ? `${driver.firstName} ${driver.lastName}` : '……………………………………………………'}
              </span>
              {' · '}
              {lang === 'rw' ? 'Indangamuntu:' : 'ID:'}{' '}
              <span className={cn('border-b border-gray-900 inline-block min-w-[140px] text-center', driver?.nationalId ? 'font-semibold' : 'text-gray-400')}>
                {driver?.nationalId ?? '…………………………'}
              </span>
              {' · '}
              {lang === 'rw' ? 'Tel:' : 'Tel:'}{' '}
              <span className={cn('border-b border-gray-900 inline-block min-w-[120px] text-center', driver?.phone ? 'font-semibold' : 'text-gray-400')}>
                {driver?.phone ?? '…………………'}
              </span>
            </p>
            <p>{lang === 'rw' ? 'Yitwa' : 'hereinafter referred to as'} "<strong>{lang === 'rw' ? 'Umushoferi' : 'Driver'}</strong>"</p>
          </div>
        </div>

        {/* Articles */}
        {[
          {
            num: 1,
            title: lang === 'rw' ? "Intego y'Amasezerano" : 'Purpose',
            body: <p>{lang === 'rw'
              ? <>{`Nyir'ikinyabiziga aha Umushoferi moto y'amashanyarazi (`}<strong>{driver?.bikeModel ?? 'SPIRO M…..'}</strong>{`) ifite Plaki `}<strong className={driver?.plateNumber ? '' : 'text-gray-400'}>{driver?.plateNumber ?? '……………………'}</strong>{` ngo ayikoreshe mu bikorwa byo gutwara abantu gusa.`}</>
              : <>{`The Vehicle Owner provides the Driver with an electric motorcycle (`}<strong>{driver?.bikeModel ?? 'SPIRO M…..'}</strong>{`) with Plate `}<strong className={driver?.plateNumber ? '' : 'text-gray-400'}>{driver?.plateNumber ?? '……………………'}</strong>{` for exclusive use in passenger transport.`}</>
            }</p>,
          },
          {
            num: 2,
            title: lang === 'rw' ? 'Ubwishyu (Versement)' : 'Payment (Versement)',
            body: <ul className="list-disc ml-5 space-y-1">
              <li>{lang === 'rw'
                ? <><strong>Ikiguzi:</strong> {rateLabel}</>
                : <><strong>Rate:</strong> {rateLabel}</>}
              </li>
              <li>{lang === 'rw'
                ? 'Ubwishyu bugomba gukorwa mbere ya saa tatu z\'ijoro (9:00 PM), hakoreshejwe amafaranga mu ntoki cyangwa Mobile Money.'
                : 'Payment must be made daily before 9:00 PM via cash or Mobile Money.'}
              </li>
              <li>{lang === 'rw'
                ? 'Kudatanga ubwishyu nta mpamvu zifatika bituma amasezerano ahagarikwa kandi moto igasubizwa nta nteguza.'
                : 'Failure to pay without valid reason results in immediate contract termination and return of the motorcycle.'}
              </li>
            </ul>,
          },
          {
            num: 3,
            title: lang === 'rw' ? 'Kubungabunga Moto' : 'Vehicle Care & Maintenance',
            body: <ul className="list-disc ml-5 space-y-1">
              <li>{lang === 'rw' ? 'Umushoferi agomba gutangaza ako kanya iyo moto yangiritse.' : 'The Driver must report any damage immediately.'}</li>
              <li>{lang === 'rw' ? 'Nta wemerewe gusimbuza ibice bya moto utabiherewe uburenganzira.' : 'No parts may be replaced without written consent from management.'}</li>
              <li>{lang === 'rw' ? 'Umushoferi azajya yishyurira kontervisiyon n\'andi makosa y\'umuhanda.' : 'The Driver is personally responsible for all traffic fines and violations.'}</li>
            </ul>,
          },
          {
            num: 4,
            title: lang === 'rw' ? 'Imikoreshereze' : 'Usage Rules',
            body: <ul className="list-disc ml-5 space-y-1">
              <li>{lang === 'rw' ? 'Moto izakoreshwa mu gutwara abantu gusa mu Rwanda.' : 'The motorcycle shall be used exclusively for passenger transport within Rwanda.'}</li>
              <li>{lang === 'rw' ? 'Moto ntigomba gutizwa undi muntu.' : 'The motorcycle may not be lent to any third party.'}</li>
              <li>{lang === 'rw' ? 'Kujyana moto hanze y\'Kigali bisaba uruhushya rw\'ubuyobozi.' : 'Taking the motorcycle outside Kigali requires prior approval from management.'}</li>
            </ul>,
          },
          {
            num: 5,
            title: lang === 'rw' ? "Igihe n'Iseswa" : 'Duration & Termination',
            body: <ul className="list-disc ml-5 space-y-1">
              <li>{lang === 'rw'
                ? <><strong>Itariki yo gutangira:</strong> {fmtDate(startDate, lang)}</>
                : <><strong>Start date:</strong> {fmtDate(startDate, lang)}</>}
              </li>
              <li>{lang === 'rw' ? 'Umushoferi ashobora guhagarika aya masezerano yanditse mbere y\'iminsi 7.' : 'The Driver may terminate with 7 days written notice.'}</li>
              <li>{lang === 'rw' ? 'Isosiyete ishobora guhagarika amasezerano ako kanya mu gihe Umushoferi arenze ku mategeko.' : 'The company may terminate immediately upon breach of any terms.'}</li>
            </ul>,
          },
          {
            num: 6,
            title: lang === 'rw' ? 'Inshingano z\'Abajyanama (Referrals)' : 'Referral Obligations',
            body: <div className="space-y-2">
              <p className="text-sm">{lang === 'rw'
                ? 'Umushoferi agomba gutanga inzira 2 zo gutumanahana / referrals:'
                : 'The Driver must provide 2 referral contacts:'}
              </p>
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="space-y-1">
                  <p><strong>1.</strong> {lang === 'rw' ? 'Izina:' : 'Name:'}{' '}
                    <span className={cn('border-b border-gray-900 inline-block min-w-[120px] text-center', driver?.referral1Name ? 'font-semibold' : 'text-gray-400')}>
                      {driver?.referral1Name ?? '…………………………'}
                    </span>
                  </p>
                  <p>{lang === 'rw' ? 'Tel:' : 'Tel:'}{' '}
                    <span className={cn('border-b border-gray-900 inline-block min-w-[100px] text-center', driver?.referral1Phone ? 'font-semibold' : 'text-gray-400')}>
                      {driver?.referral1Phone ?? '…………………'}
                    </span>
                  </p>
                </div>
                <div className="space-y-1">
                  <p><strong>2.</strong> {lang === 'rw' ? 'Izina:' : 'Name:'}{' '}
                    <span className={cn('border-b border-gray-900 inline-block min-w-[120px] text-center', driver?.referral2Name ? 'font-semibold' : 'text-gray-400')}>
                      {driver?.referral2Name ?? '…………………………'}
                    </span>
                  </p>
                  <p>{lang === 'rw' ? 'Tel:' : 'Tel:'}{' '}
                    <span className={cn('border-b border-gray-900 inline-block min-w-[100px] text-center', driver?.referral2Phone ? 'font-semibold' : 'text-gray-400')}>
                      {driver?.referral2Phone ?? '…………………'}
                    </span>
                  </p>
                </div>
              </div>
            </div>,
          },
        ].map(a => (
          <div key={a.num} className="space-y-1.5">
            <h2 className="font-bold text-sm uppercase">{a.num}. {a.title}</h2>
            <div className="text-sm leading-relaxed ml-4">{a.body}</div>
          </div>
        ))}

        {/* Important note */}
        <div className="border-2 border-gray-900 p-3 text-xs font-semibold uppercase leading-relaxed">
          {lang === 'rw'
            ? "AYA MASEZERANO KU MUGEREKA HAJYAHO: KOPI Y'INDANGAMUNTU + KOPI Y'URUHUSHYA RWO GUTWARA IBINYABIZIGA KATEGORI B."
            : "THIS AGREEMENT MUST BE ACCOMPANIED BY: COPY OF NATIONAL ID + COPY OF CATEGORY B DRIVING LICENSE."}
        </div>

        {/* Signatures */}
        <div className="grid grid-cols-2 gap-8 pt-6">
          <div className="space-y-4">
            <p className="font-bold text-sm">{lang === 'rw' ? "Ku ruhande rw'" : 'On behalf of'} {orgName}</p>
            <div className="border-b-2 border-gray-900 h-16"/>
            <div className="text-xs space-y-1">
              <p><strong>{lang === 'rw' ? 'Izina:' : 'Name:'}</strong> INEMA DIVINE (Operations Assistant)</p>
              <p><strong>{lang === 'rw' ? 'Itariki:' : 'Date:'}</strong> {new Date(contractDate).toLocaleDateString()}</p>
            </div>
          </div>
          <div className="space-y-4">
            <p className="font-bold text-sm">{lang === 'rw' ? "Ku ruhande rw'Umushoferi" : 'Driver Signature'}</p>
            <div className="border-b-2 border-gray-900 h-16"/>
            <div className="text-xs space-y-1">
              <p><strong>{lang === 'rw' ? 'Izina:' : 'Name:'}</strong>{' '}
                {driver ? `${driver.firstName} ${driver.lastName}` : '…………………………………'}
              </p>
              <p><strong>{lang === 'rw' ? 'Itariki:' : 'Date:'}</strong> {new Date(contractDate).toLocaleDateString()}</p>
            </div>
          </div>
        </div>

        <div className="text-center text-xs text-gray-400 border-t border-gray-200 pt-4">
          {orgName} · ARTIC VMS · {lang === 'rw' ? 'Yakorwa na' : 'Generated by'} ARTIC VMS · {new Date().toLocaleDateString()}
        </div>
      </div>
    </div>
  );
}

// ─── SALARY CONTRACT ─────────────────────────────────────────────────────────

function SalaryContract({ driver, orgName, contractDate, startDate, lang, fmtDate }: {
  driver: any; orgName: string; contractDate: string; startDate: string;
  lang: Lang; fmtDate: (d: string, l: string) => string;
}) {
  const salary = driver?.salaryAmount ? `RWF ${Number(driver.salaryAmount).toLocaleString()}` : 'RWF ……………………';
  const payDay = driver?.salaryPayDay ? `the ${driver.salaryPayDay}${['st','nd','rd'][driver.salaryPayDay-1] ?? 'th'} of each month` : 'the 25th of each month';

  return (
    <div id="contract-print"
      className="bg-white rounded-2xl border border-gray-200 shadow-sm print:border-0 print:shadow-none print:rounded-none"
      style={{ fontFamily: 'Times New Roman, serif', color: '#000' }}>
      <div className="p-8 max-w-[720px] mx-auto space-y-5">

        {/* Title */}
        <div className="text-center space-y-2 border-b-2 border-gray-900 pb-5">
          <div className="flex justify-center mb-3">
            <div className="border-2 border-gray-900 rounded-xl px-4 py-2 inline-block">
              <p className="text-2xl font-black tracking-wider">CV</p>
            </div>
          </div>
          <p className="text-xs font-semibold text-gray-600 uppercase tracking-widest">{orgName}</p>
          <h1 className="text-lg font-black uppercase tracking-wide">
            {lang === 'rw' ? 'AMASEZERANO Y\'AKAZI — UMUSHOFERI W\'IMISHAHARA' : 'EMPLOYMENT CONTRACT — MOTORCYCLE DRIVER (SALARY)'}
          </h1>
          <p className="text-xs text-gray-500 font-medium">
            {lang === 'rw' ? 'Ubwoko bw\'amasezerano: SALARY (Isosiyete yishyura umushoferi)' : 'Contract Type: SALARY — Company pays the driver'}
          </p>
        </div>

        {/* Parties */}
        <div className="space-y-3 text-sm leading-relaxed">
          <p>{lang === 'rw'
            ? <>Aya masezerano y'akazi yakozwe ku itariki <strong>{fmtDate(contractDate, lang)}</strong> hagati ya:</>
            : <>This employment agreement is made on <strong>{fmtDate(contractDate, lang)}</strong> between:</>}
          </p>
          <div className="ml-4 space-y-2">
            <p>
              <strong>1. {orgName}</strong>{' '}
              {lang === 'rw' ? '(Umukoresha / Employer)' : '(hereinafter "Employer")'}
            </p>
            <p>
              <strong>2.</strong>{' '}
              <span className={cn('border-b border-gray-900 inline-block min-w-[200px] text-center', driver ? 'font-semibold' : 'text-gray-400')}>
                {driver ? `${driver.firstName} ${driver.lastName}` : '……………………………………………………'}
              </span>
              {' — '}
              {lang === 'rw' ? 'ID:' : 'ID:'}{' '}
              <span className={cn('border-b border-gray-900 inline-block min-w-[130px] text-center', driver?.nationalId ? 'font-semibold' : 'text-gray-400')}>
                {driver?.nationalId ?? '………………………'}
              </span>
              {' — Tel:'}{' '}
              <span className={cn('border-b border-gray-900 inline-block min-w-[110px] text-center', driver?.phone ? 'font-semibold' : 'text-gray-400')}>
                {driver?.phone ?? '……………………'}
              </span>
            </p>
            <p>{lang === 'rw' ? '(Umukozi / Employee)' : '(hereinafter "Employee")'}</p>
          </div>
        </div>

        {/* Articles */}
        {[
          {
            num: 1, title: lang === 'rw' ? 'Inshingano z\'Akazi' : 'Job Responsibilities',
            body: <ul className="list-disc ml-5 space-y-1 text-sm">
              <li>{lang === 'rw' ? 'Gutwara abagenzi mu mwanya wahawe n\'isosiyete.' : 'Transport passengers as assigned by the company.'}</li>
              <li>{lang === 'rw' ? 'Kubungabunga moto neza no kuyiha isosiyete mu buryo bwiza iyo amasezerano yarangiye.' : 'Maintain the motorcycle and return it in good condition at contract end.'}</li>
              <li>{lang === 'rw' ? 'Kubahiriza amategeko yose y\'umuhanda.' : 'Comply with all traffic laws and company regulations.'}</li>
              <li>{lang === 'rw' ? 'Gutangaza ubuyobozi amasaha 24 mbere yo gusaba uruhushya rwo gutinya cyangwa gutabara.' : 'Report absences or incidents to management within 24 hours.'}</li>
            </ul>,
          },
          {
            num: 2, title: lang === 'rw' ? 'Umushahara n\'Ibihembo' : 'Salary & Benefits',
            body: <ul className="list-disc ml-5 space-y-1 text-sm">
              <li>{lang === 'rw'
                ? <><strong>Umushahara wa buri kwezi:</strong> <strong>{salary}</strong></>
                : <><strong>Monthly salary:</strong> <strong>{salary}</strong></>}
              </li>
              <li>{lang === 'rw'
                ? `Umushahara utangwa ${driver?.salaryPayDay ? `ku munsi wa ${driver.salaryPayDay} buri kwezi` : 'ku munsi wa 25 buri kwezi'}.`
                : `Salary is paid on ${payDay}.`}
              </li>
              <li>{lang === 'rw' ? 'Ibizamini bya ya mpushya zo gutwara ibinyabiziga n\'inyandiko z\'isosiyete birishyurwa n\'isosiyete.' : 'Driving license renewals and company-required documents are covered by the company.'}</li>
            </ul>,
          },
          {
            num: 3, title: lang === 'rw' ? 'Igihe n\'Amasaha y\'Akazi' : 'Working Hours & Schedule',
            body: <ul className="list-disc ml-5 space-y-1 text-sm">
              <li>{lang === 'rw'
                ? <>Igihe cy'akazi: <strong>{fmtDate(startDate, lang)}</strong> kugeza amasezerano arangiye cyangwa ahagaritswe.</>
                : <>Employment period: <strong>{fmtDate(startDate, lang)}</strong> until terminated.</>}
              </li>
              <li>{lang === 'rw' ? 'Amasaha y\'akazi ateganyijwe n\'isosiyete hashingiwe ku bikorwa bya buri munsi.' : 'Work hours are assigned by the company based on daily operational needs.'}</li>
              <li>{lang === 'rw' ? 'Inzigo yo gusaba kuruhuka: iminsi 7 mbere y\'iminsi y\'uruhuka.' : 'Annual leave requests must be submitted 7 days in advance.'}</li>
            </ul>,
          },
          {
            num: 4, title: lang === 'rw' ? 'Iseswa ry\'Amasezerano' : 'Termination',
            body: <ul className="list-disc ml-5 space-y-1 text-sm">
              <li>{lang === 'rw' ? 'Umukozi ashobora guhagarika akazi yanditse mbere y\'iminsi 14.' : 'The Employee may resign with 14 days written notice.'}</li>
              <li>{lang === 'rw' ? 'Isosiyete ishobora guhagarika amasezerano nta nteguza mu gihe umukozi arenze ku mategeko cyangwa ateye isosiyete inenge.' : 'The Employer may terminate immediately for misconduct, violation of rules, or repeated tardiness.'}</li>
            </ul>,
          },
        ].map(a => (
          <div key={a.num} className="space-y-1.5">
            <h2 className="font-bold text-sm uppercase">{a.num}. {a.title}</h2>
            <div className="text-sm leading-relaxed ml-4">{a.body}</div>
          </div>
        ))}

        {/* Signatures */}
        <div className="grid grid-cols-2 gap-8 pt-6">
          <div className="space-y-4">
            <p className="font-bold text-sm">{lang === 'rw' ? 'Umukoresha' : 'Employer'} — {orgName}</p>
            <div className="border-b-2 border-gray-900 h-16"/>
            <div className="text-xs space-y-1">
              <p><strong>{lang === 'rw' ? 'Izina:' : 'Name:'}</strong> INEZA SANO Irenée</p>
              <p><strong>{lang === 'rw' ? 'Itariki:' : 'Date:'}</strong> {new Date(contractDate).toLocaleDateString()}</p>
            </div>
          </div>
          <div className="space-y-4">
            <p className="font-bold text-sm">{lang === 'rw' ? 'Umukozi / Employee' : 'Employee Signature'}</p>
            <div className="border-b-2 border-gray-900 h-16"/>
            <div className="text-xs space-y-1">
              <p><strong>{lang === 'rw' ? 'Izina:' : 'Name:'}</strong>{' '}
                {driver ? `${driver.firstName} ${driver.lastName}` : '…………………………………'}
              </p>
              <p><strong>{lang === 'rw' ? 'Itariki:' : 'Date:'}</strong> {new Date(contractDate).toLocaleDateString()}</p>
            </div>
          </div>
        </div>

        <div className="text-center text-xs text-gray-400 border-t border-gray-200 pt-4">
          {orgName} · ARTIC VMS · {lang === 'rw' ? 'Yakorwa na' : 'Generated by'} ARTIC VMS · {new Date().toLocaleDateString()}
        </div>
      </div>
    </div>
  );
}

// ─── CUSTOMER CONTRACT PLACEHOLDER ───────────────────────────────────────────

function CustomerContractPlaceholder({ lang, orgName }: { lang: Lang; orgName: string }) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-8 text-center space-y-4">
      <FileText size={48} className="mx-auto text-gray-300 dark:text-gray-600" />
      <div>
        <h2 className="text-lg font-semibold text-gray-700 dark:text-gray-300">
          {lang === 'rw' ? 'Amasezerano y\'Abakiriya' : 'Customer Contract'}
        </h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 max-w-md mx-auto">
          {lang === 'rw'
            ? 'Amasezerano y\'abakiriya (amasezerano yo gukodesha imodoka) azaboneka vuba. Jya ku rupapuro rw\'Amasezerano muri menyu ya Contracts.'
            : 'Customer vehicle rental and service agreements are managed in the Contracts section. Navigate to Contracts in the main menu to view and manage customer agreements.'}
        </p>
      </div>
      <a href="/agreements"
        className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl transition">
        <FileText size={14}/>
        {lang === 'rw' ? 'Jya ku Amasezerano' : 'Go to Agreements'}
      </a>
    </div>
  );
}
