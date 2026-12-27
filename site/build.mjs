// MoTTIS marketing site: static, bilingual (Arabic at site/, English at site/en/), no tracking, no build step to serve.
// Run: node site/build.mjs   → writes site/*.html and site/en/*.html from the content below.
// Screenshots (fictional demo data only): node site/shots.mjs
// Rules: no customer logos, no testimonials, no numbers we cannot back. Contact details are placeholders.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'https://mohamedaboyonis.github.io/Aboyonis-TRS-Dashboard/site/'; // public GitHub Pages address
const CONTACT = { email: 'hello@example.com', phone: '+000 0000 0000' }; // PLACEHOLDERS — replace before launch
const APP = '../ops.html'; // the demo app (fictional data) next to the site on the same Pages

const PAGES = ['index', 'oil-gas', 'construction', 'facility-management', 'pricing', 'how-it-works'];
const T = {
  ar: {
    dir: 'rtl', other: 'en', otherLabel: 'English', brand: 'MoTTIS',
    nav: { index: 'الرئيسية', 'oil-gas': 'النفط والغاز', construction: 'الإنشاءات', 'facility-management': 'إدارة المرافق', pricing: 'الأسعار', 'how-it-works': 'كيف يعمل' },
    demo: 'جرّب النسخة التجريبية', contact: 'تواصل معنا', placeholder: 'بيانات تواصل مؤقتة', status: 'حالة الصفحة',
    ready: 'جاهزة', draft: 'مسودة — تحتاج مراجعة', footer: 'MoTTIS منصة عمليات للشركات الميدانية. كل الصور من بيانات تجريبية وهمية.',
    shotAlt: (f) => `لقطة من التطبيق ببيانات تجريبية وهمية — ${f}`,
  },
  en: {
    dir: 'ltr', other: 'ar', otherLabel: 'العربية', brand: 'MoTTIS',
    nav: { index: 'Home', 'oil-gas': 'Oil & Gas', construction: 'Construction', 'facility-management': 'Facility management', pricing: 'Pricing', 'how-it-works': 'How it works' },
    demo: 'Try the demo', contact: 'Contact us', placeholder: 'placeholder contact details', status: 'Page status',
    ready: 'Ready', draft: 'Draft — needs review', footer: 'MoTTIS is an operations platform for field-service companies. Every screenshot uses fictional demo data.',
    shotAlt: (f) => `App screenshot with fictional demo data — ${f}`,
  },
};

// Page content. Each feature line describes something the app does today; "not yet" lists say what it does not do.
const C = {
  index: {
    status: 'ready', shot: 'oil-gas',
    ar: { title: 'MoTTIS — منصة عمليات للشركات الميدانية', desc: 'الدوام، الطواقم، المهام، شهادات المعدات، السلامة وتطبيق جوال للفنيين — بالعربية والإنجليزية.',
      h1: 'منصة واحدة لتشغيل شركتك الميدانية', lead: 'من سجل الدوام حتى الفاتورة: مكتب ومشرفون وفنيون على نفس البيانات، بمصطلحات مجالك.',
      sections: [
        ['ماذا يقدّم', ['سجل دوام شهري بالرموز (حضور، إجازات، بدلات) مع اعتماد الفترة وإقفالها.', 'المهام والمواقع والطواقم، مع إرسال المهمة عبر واتساب.', 'المعدات: الشهادات، الصيانة، تجهيز الورشة وتنبيهات الانتهاء.', 'شهادات وإجازات الموظفين وتخطيط الطاقم.', 'السلامة: البلاغات والإجراءات التصحيحية وأحاديث السلامة.', 'المالية: العقود وبنود الأسعار والفواتير والرواتب.', 'تطبيق جوال بسيط للفني: يدخل برقمه الوظيفي ويعمل بدون إنترنت ثم يرسل لاحقًا.', 'عربي (من اليمين لليسار) وإنجليزي في كل الشاشات.']],
        ['اختر مجالك', null],
      ] },
    en: { title: 'MoTTIS — operations platform for field-service companies', desc: 'Timesheets, crews, jobs, equipment certificates, HSE and a technician phone app — in Arabic and English.',
      h1: 'One platform to run your field-service company', lead: 'From the timesheet to the invoice: office, supervisors and technicians on the same data, in your field\'s words.',
      sections: [
        ['What it does', ['Monthly timesheet with codes (present, leave, allowances), period review and lock.', 'Jobs, sites and crews, with job dispatch over WhatsApp.', 'Equipment: certificates, maintenance, workshop preparation and expiry alerts.', 'People\'s certificates, leave and crew planning.', 'HSE: reports, corrective actions and toolbox talks.', 'Finance: contracts, rate cards, invoices and payroll.', 'A simple phone app for technicians: sign in with the employee number, works offline and sends later.', 'Arabic (right-to-left) and English on every screen.']],
        ['Choose your field', null],
      ] },
  },
  'oil-gas': {
    status: 'ready', shot: 'oil-gas',
    ar: { title: 'MoTTIS للنفط والغاز — الحفارات والطواقم والمعدات', desc: 'حفارات، مهام WBS، الأفراد بالموقع، تدوير الطواقم وشهادات المعدات لشركات خدمات النفط والغاز.',
      h1: 'لشركات خدمات النفط والغاز', lead: 'المجال الذي بُني عليه التطبيق: حفارات ومهام WBS وأفراد بالموقع وتدوير طواقم.',
      sections: [
        ['التخصصات', ['تنزيل الأنابيب (TRS)', 'الحفر', 'السلك الكهربائي (Wireline)', 'الورشة / الفحص', 'التسميت', 'الأنابيب الملفوفة', 'الحفر الموجّه', 'اختبار الآبار', 'تأجير العدد والملحقات']],
        ['ما يعمل اليوم', ['لوحة الحفارات (الأسطول) مع المواعيد المستهدفة وتنبيهات التأخر.', 'الأفراد بالموقع يوميًا داخل البلد وخارجه.', 'شهادات المعدات (COC، اختبار الحمل، NDT) والصيانة والحجر.', 'تحديثات من الموقع: مراحل العمل، التأخير وسببه، بلاغات السلامة وطلب أداة أو شخص.', 'تذكرة الخدمة والتقرير اليومي.']],
        ['ملاحظة', ['قوائم الشهادات والمهارات لكل تخصص نقطة بداية قابلة للتعديل؛ بعض التخصصات (Wireline، التسميت، الأنابيب الملفوفة، الحفر الموجّه، اختبار الآبار) تحتاج مراجعة من مختص قبل الاعتماد.']],
      ] },
    en: { title: 'MoTTIS for Oil & Gas — rigs, crews and equipment', desc: 'Rigs, WBS jobs, POB, crew rotation and equipment certificates for oil & gas service companies.',
      h1: 'For oil & gas service companies', lead: 'The field the app was built on: rigs, WBS jobs, people on board and crew rotation.',
      sections: [
        ['Specialities', ['Tubular Running Services (TRS)', 'Drilling', 'Wireline', 'Workshop / Inspection', 'Cementing', 'Coiled Tubing', 'Directional Drilling', 'Well Testing', 'Rental Tools & Accessories']],
        ['What works today', ['Rig fleet board with target dates and late alerts.', 'Daily POB, in country and abroad.', 'Equipment certificates (COC, load test, NDT), maintenance and quarantine.', 'Field updates: work phase, delay and reason, safety reports, asking for a tool or a person.', 'Service ticket and daily report.']],
        ['Note', ['Certificate and skill lists per speciality are an editable starting point; some specialities (Wireline, Cementing, Coiled Tubing, Directional Drilling, Well Testing) need review by a specialist before use.']],
      ] },
  },
  construction: {
    status: 'draft', shot: 'construction',
    ar: { title: 'MoTTIS للإنشاءات والمقاولات — المشاريع والعمالة والمعدات', desc: 'المشاريع والمواقع، العمالة اليومية، الطواقم، المعدات الثقيلة وشهادات السلامة لشركات المقاولات.',
      h1: 'لشركات الإنشاءات والمقاولات', lead: 'نفس المنصة بمصطلحات المقاولات: مواقع ورموز مشاريع وعمالة بالموقع.',
      sections: [
        ['ما يعمل اليوم', ['المشاريع والمهام لكل موقع، مع رمز المشروع في سجل الدوام.', 'العمالة بالموقع يوميًا وتخطيط الطاقم حسب المهارة.', 'شهادات العمال (العمل على ارتفاع، السقالات، الرفع…) وتنبيهات الانتهاء.', 'المعدات وشهادات الفحص والصيانة.', 'السلامة وأحاديث الصباح بقوالب مقاولات قابلة للتعديل.']],
        ['غير موجود بعد', ['تصاريح العمل.', 'إدارة مقاولي الباطن.', 'جداول الكميات والمستخلصات.']],
        ['ملاحظة', ['القوائم الأولية (المهارات، الشهادات، أحاديث السلامة) مسودة تحتاج مراجعة من مختص في المقاولات.']],
      ] },
    en: { title: 'MoTTIS for Construction & Contracting — projects, manpower, equipment', desc: 'Projects and sites, daily manpower, crews, heavy equipment and safety certificates for contractors.',
      h1: 'For construction & contracting companies', lead: 'The same platform in contracting words: sites, project codes and manpower on site.',
      sections: [
        ['What works today', ['Projects and jobs per site, with the project code in the timesheet.', 'Daily manpower on site and crew planning by skill.', 'Worker certificates (height, scaffolding, rigging…) with expiry alerts.', 'Equipment with inspection certificates and maintenance.', 'HSE and toolbox talks with editable contracting templates.']],
        ['Not built yet', ['Permits to work.', 'Subcontractor management.', 'Bills of quantities and progress claims.']],
        ['Note', ['Starting lists (skills, certificates, toolbox talks) are a draft that needs review by a construction professional.']],
      ] },
  },
  'facility-management': {
    status: 'draft', shot: 'facility',
    ar: { title: 'MoTTIS لإدارة المرافق والصيانة — أوامر العمل والصيانة الوقائية', desc: 'أوامر العمل، الصيانة الوقائية للأصول، الفرق الميدانية وعقود الخدمة لشركات إدارة المرافق.',
      h1: 'لشركات إدارة المرافق والصيانة', lead: 'أوامر عمل لكل موقع، وأولوية لكل أمر، وفرق ميدانية بتطبيق جوال.',
      sections: [
        ['ما يعمل اليوم', ['أوامر العمل لكل موقع وعميل، مع الأولوية (P1 حتى P4 قابلة للتعديل).', 'الصيانة الوقائية: مواعيد الصيانة وشهادات الأصول وتنبيهات التأخر.', 'الفني يسجّل الوصول، التشخيص، الإصلاح والتسليم من الجوال.', 'عقود الخدمة وبنود الأسعار والفواتير.']],
        ['غير موجود بعد', ['مؤقت اتفاقية مستوى الخدمة (SLA).', 'بوابة لطلبات العملاء.', 'جرد قطع الغيار.']],
        ['ملاحظة', ['القوائم الأولية مسودة تحتاج مراجعة من مختص في إدارة المرافق.']],
      ] },
    en: { title: 'MoTTIS for Facility Management — work orders and preventive maintenance', desc: 'Work orders, preventive maintenance of assets, field teams and service contracts for FM companies.',
      h1: 'For facility management & maintenance companies', lead: 'Work orders per site, a priority on each, and field teams with a phone app.',
      sections: [
        ['What works today', ['Work orders per site and client, with a priority (P1 to P4, editable).', 'Preventive maintenance: due dates, asset certificates and overdue alerts.', 'Technicians log arrival, diagnosis, repair and hand-over from the phone.', 'Service contracts, rate cards and invoices.']],
        ['Not built yet', ['SLA timers.', 'A customer request portal.', 'Spare-parts inventory.']],
        ['Note', ['Starting lists are a draft that needs review by a facility management professional.']],
      ] },
  },
  pricing: {
    status: 'draft', shot: null,
    ar: { title: 'أسعار MoTTIS (أمثلة مؤقتة)', desc: 'خطط أسعار مؤقتة لمنصة MoTTIS — ليست عرضًا.',
      h1: 'الأسعار', lead: 'الأرقام أدناه أمثلة مؤقتة وليست عرض سعر. تواصل معنا لعرض فعلي.',
      plans: [['البداية', '000', 'حتى 25 موظفًا · مجال واحد · سحابة'], ['النمو', '000', 'حتى 150 موظفًا · كل الوحدات · تطبيق الفنيين'], ['المؤسسات', '—', 'عدد غير محدود · خيار الاستضافة الذاتية (قيد الإعداد)']], per: 'شهريًا (مثال)' },
    en: { title: 'MoTTIS pricing (placeholder figures)', desc: 'Placeholder pricing plans for the MoTTIS platform — not an offer.',
      h1: 'Pricing', lead: 'The figures below are placeholders, not a quote. Contact us for a real offer.',
      plans: [['Starter', '000', 'Up to 25 people · one field · cloud'], ['Growth', '000', 'Up to 150 people · every module · technician app'], ['Enterprise', '—', 'No limit · self-hosting option (in preparation)']], per: 'per month (example)' },
  },
  'how-it-works': {
    status: 'ready', shot: 'facility',
    ar: { title: 'كيف يعمل MoTTIS', desc: 'خمس خطوات: اختر مجالك، أضف المواقع والموظفين، الفنيون على الجوال، المكتب يعتمد، التقارير والفواتير.',
      h1: 'كيف يعمل', lead: 'خمس خطوات من أول يوم.',
      steps: ['اختر مجال شركتك: النفط والغاز، الإنشاءات، إدارة المرافق أو مجال عام. تتغير المصطلحات والقائمة والقوائم الأولية، ويمكن تعديل كل شيء.', 'أضف العملاء والمواقع والموظفين، أو استوردهم من Excel.', 'الفنيون يفتحون التطبيق على الجوال ويدخلون برقمهم الوظيفي: بداية ونهاية اليوم، تحديثات الموقع، الإجازات والشهادات.', 'المكتب والمشرفون يراجعون ويعتمدون الدوام والطلبات، والصلاحيات حسب القسم يفرضها الخادم.', 'التقرير اليومي، الملخصات، الفواتير والرواتب من نفس البيانات.'] },
    en: { title: 'How MoTTIS works', desc: 'Five steps: choose your field, add sites and people, technicians on the phone, the office approves, reports and invoices.',
      h1: 'How it works', lead: 'Five steps from day one.',
      steps: ['Choose your company\'s field: Oil & Gas, Construction, Facility management or a general field. Words, menu and starting lists change, and everything stays editable.', 'Add clients, sites and people, or import them from Excel.', 'Technicians open the app on their phone and sign in with their employee number: start and finish of the day, field updates, leave and certificates.', 'The office and supervisors review and approve timesheets and requests; department rights are enforced by the server.', 'Daily report, summaries, invoices and payroll from the same data.'] },
  },
};
const FIELDS = [['oil-gas', '🛢', 'oil-gas'], ['construction', '🏗', 'construction'], ['facility-management', '🏢', 'facility']];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const file = (page) => (page === 'index' ? 'index.html' : `${page}.html`);
function render(lang, page) {
  const L = T[lang], c = C[page][lang], meta = C[page];
  const up = lang === 'en' ? '../' : '';
  const here = `${BASE}${lang === 'en' ? 'en/' : ''}${page === 'index' ? '' : file(page)}`;
  const alt = (lg) => `${BASE}${lg === 'en' ? 'en/' : ''}${page === 'index' ? '' : file(page)}`;
  const shot = meta.shot && existsSync(path.join(dir, 'assets/shots', `${meta.shot}-${lang}.jpg`)) ? `assets/shots/${meta.shot}-${lang}.jpg` : null;
  const ogImg = `${BASE}${shot || `assets/shots/oil-gas-${lang}.jpg`}`;
  const nav = PAGES.map((p) => `<a href="${file(p)}"${p === page ? ' aria-current="page"' : ''}>${esc(L.nav[p])}</a>`).join('');
  const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  let body = '';
  for (const [h, items] of c.sections || []) {
    body += items ? `<section><h2>${esc(h)}</h2>${list(items)}</section>` : `<section><h2>${esc(h)}</h2><div class="cards">${FIELDS.map(([p, ico]) => `<a class="card" href="${file(p)}"><span class="ico" aria-hidden="true">${ico}</span><b>${esc(L.nav[p])}</b><span class="muted">${esc(C[p][lang].desc)}</span></a>`).join('')}</div></section>`;
  }
  if (c.plans) body += `<section><div class="cards">${c.plans.map(([n, p, d]) => `<div class="card plan"><b>${esc(n)}</b><span class="price">${esc(p)}<small> ${p === '—' ? '' : esc(c.per)}</small></span><span class="muted">${esc(d)}</span></div>`).join('')}</div></section>`;
  if (c.steps) body += `<section><ol class="steps">${c.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></section>`;
  const statusBadge = `<span class="badge ${meta.status}">${esc(L.status)}: ${esc(meta.status === 'ready' ? L.ready : L.draft)}</span>`;
  return `<!doctype html>
<html lang="${lang}" dir="${L.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(c.title)}</title>
<meta name="description" content="${esc(c.desc)}">
<link rel="canonical" href="${here}">
<link rel="alternate" hreflang="ar" href="${alt('ar')}">
<link rel="alternate" hreflang="en" href="${alt('en')}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="MoTTIS">
<meta property="og:title" content="${esc(c.title)}">
<meta property="og:description" content="${esc(c.desc)}">
<meta property="og:url" content="${here}">
<meta property="og:image" content="${ogImg}">
<meta property="og:locale" content="${lang === 'ar' ? 'ar_AR' : 'en_US'}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(c.title)}">
<meta name="twitter:description" content="${esc(c.desc)}">
<meta name="twitter:image" content="${ogImg}">
<link rel="icon" href="${up}assets/icon.svg">
<link rel="stylesheet" href="${up}assets/site.css">
</head>
<body>
<header class="top"><a class="brand" href="${file('index')}">MoTTIS</a><nav>${nav}</nav>
<a class="lang" href="${lang === 'en' ? '../' : 'en/'}${file(page)}" hreflang="${L.other}" lang="${L.other}">${L.otherLabel}</a></header>
<main>
<section class="hero"><h1>${esc(c.h1)}</h1><p class="lead">${esc(c.lead)}</p>
<p class="cta"><a class="btn primary" href="${up}${APP}">${esc(L.demo)}</a> <a class="btn" href="#contact">${esc(L.contact)}</a></p>${statusBadge}</section>
${shot ? `<figure class="shot"><img src="${up}${shot}" width="1280" height="800" loading="lazy" alt="${esc(L.shotAlt(L.nav[page] || 'MoTTIS'))}"></figure>` : ''}
${body}
<section id="contact" class="contact"><h2>${esc(L.contact)}</h2>
<p><a href="mailto:${CONTACT.email}">${CONTACT.email}</a> · <span dir="ltr">${CONTACT.phone}</span> <span class="muted">(${esc(L.placeholder)})</span></p></section>
</main>
<footer><p>${esc(L.footer)}</p></footer>
</body>
</html>
`;
}
mkdirSync(path.join(dir, 'en'), { recursive: true });
for (const lang of ['ar', 'en']) for (const p of PAGES) writeFileSync(path.join(dir, lang === 'en' ? 'en' : '', file(p)), render(lang, p));
const urls = ['ar', 'en'].flatMap((lg) => PAGES.map((p) => `${BASE}${lg === 'en' ? 'en/' : ''}${p === 'index' ? '' : file(p)}`));
writeFileSync(path.join(dir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`);
console.log(`site: ${PAGES.length * 2} pages written`);
