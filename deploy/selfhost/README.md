# تشغيل ذاتي داخل الشركة · Self-hosted server

[العربية](#العربية) · [English](#english)

---

<div dir="rtl">

## العربية

هذه الحزمة تشغّل خادم التطبيق كاملًا على جهاز داخل الشركة، بدون أي خدمة سحابية. الخادم مبني على Supabase مفتوح المصدر عبر Docker. يعمل عليه كل ما يعمل على Supabase Cloud:
- التحديثات اللحظية.
- دخول الفنيين بالرقم الوظيفي وكلمة السر.
- صلاحيات الأدوار من الخادم.
- قفل الأيام.
- التنبيهات اليومية.

### ما الذي يعمل داخل الحزمة

| الخدمة | الدور | منشورة للخارج؟ |
|---|---|---|
| `caddy` | بوابة HTTPS الوحيدة؛ تقدّم `ops.html` وتمرّر `/auth` و`/functions` و`/realtime` | نعم — 80 و443 فقط |
| `kong` | بوابة الـ API الداخلية (مفاتيح anon / service_role) | لا |
| `auth` | تسجيل الدخول (GoTrue) | لا |
| `rest` | PostgREST — تستعمله الدوال من الداخل فقط؛ `/rest/v1` مغلق أمام الأجهزة (403) | لا |
| `realtime` | القنوات الخاصة (`ops:<company>:…`)، الوضع: قنوات خاصة فقط | لا |
| `functions` | Edge Runtime يشغّل `ops-sync` و`ops-admin` فقط | لا |
| `db` | PostgreSQL 17 (صورة supabase/postgres) | **لا** — لا يوجد `ports` للقاعدة |
| `studio` + `meta` | لوحة قاعدة البيانات (اختيارية، profile `studio`) | 127.0.0.1:3000 فقط |

أُزيلت عمدًا خدمات لا يستعملها التطبيق: Storage (الصور تُحفظ داخل البيانات)، وimgproxy، وsupavisor، وanalytics.
كل الصور مثبتة بالإصدار والـ digest في `docker-compose.yml`.

### المتطلبات (لـ 200 مستخدم تقريبًا)

| | الحد الأدنى | المقترح |
|---|---|---|
| المعالج | 2 vCPU | 4 vCPU |
| الذاكرة | 4 GB | 8 GB |
| التخزين | 40 GB SSD | 100 GB SSD (القاعدة + 14 يومًا من النسخ + الصور) |
| النظام | Linux x86_64 حديث (Ubuntu 22.04/24.04، RHEL 9، Debian 12) + Docker Engine 24+ مع Compose v2 | |

القياس الفعلي في بيئة الاختبار: الحزمة كلها وهي خاملة تستهلك نحو 830 MB ذاكرة. حجم الصور 4 GB تقريبًا.
تقدير الـ 200 مستخدم **غير مختبر تحت حمل**، وأساسه:
- كل جهاز يفتح اتصال WebSocket واحدًا؛
- الدوال تُستدعى فقط عند الحفظ؛
- القاعدة صغيرة، أقل من 1 GB في السنة لشركة بهذا الحجم.

راقب `docker stats` في الأسابيع الأولى.

### المنافذ والجدار الناري

| المنفذ | من أين | لماذا |
|---|---|---|
| 443/tcp (و443/udp لـ HTTP/3، اختياري) | شبكة الشركة / VPN / الإنترنت حسب الحاجة | التطبيق نفسه |
| 80/tcp | نفس المصدر | تحويل إلى HTTPS، وشهادة Let's Encrypt (وضع `acme`) |
| 22/tcp | أجهزة IT فقط | الإدارة عبر SSH |

لا تفتح 5432 أو 8000 أو 3000 أو 4000 أو 9000. هذه المنافذ ليست منشورة أصلًا، ولا تغيّر ذلك.

### DNS والشهادة

1. سجّل اسمًا يشير إلى الخادم، مثل `ops.example.local` في DNS الداخلي أو `ops.example.com` في DNS عام.
2. اختر وضع الشهادة في `.env` (`TLS_MODE`):
   - **`acme`**: شهادة Let's Encrypt تلقائية تتجدد وحدها. تحتاج أن يصل الإنترنت إلى الخادم على 80 و443، وأن يكون الاسم في DNS عام.
   - **`internal`**: للشبكات المغلقة. ينشئ Caddy جهة شهادات داخلية. شغّل `./scripts/export-ca.sh` وثبّت الملف `certs/ops-root-ca.crt` على كل جهاز:
     - Windows: عبر GPO ← Trusted Root Certification Authorities؛
     - Android: الإعدادات ← الأمان ← تثبيت شهادة CA؛
     - iPhone: افتح الملف ← الإعدادات ← عام ← حول ← إعدادات الثقة؛
     - أو عبر MDM.
   - **`custom`**: شهادة الشركة. ضع `cert.pem` (السلسلة كاملة) و`key.pem` في `./certs/`. إذا كانت جهة الشهادات داخلية، اضبط `HEALTHCHECK_CA=/certs/<root>.pem` لكي يثق بها فحص الصحة.

يجب استعمال HTTPS دائمًا. المتصفحات لا تسمح بتثبيت التطبيق ولا بالعمل دون اتصال إلا عبر HTTPS.

### التثبيت خطوة بخطوة

```bash
# 1) على الخادم: Docker + Compose v2
curl -fsSL https://get.docker.com | sh        # أو حزم التوزيعة الرسمية

# 2) انسخ المستودع (أو حزمة الإصدار) إلى /opt/ops
sudo git clone <repo-url> /opt/ops && cd /opt/ops/deploy/selfhost

# 3) الأسرار: ينشئ .env بكلمات سر عشوائية ومفاتيح JWT (anon و service_role) — صلاحياته 600
./scripts/generate-secrets.sh
nano .env      # SITE_DOMAIN و TLS_MODE و ACME_EMAIL واسم الشركة ورقم المدير

# 4) التثبيت الكامل
./scripts/init.sh
```

ما يفعله `init.sh` بالترتيب:
1. يسحب الصور ويشغّل الخدمات.
2. يطبّق كل ملفات `supabase/migrations` بالترتيب. كل ملف داخل transaction، ويُسجَّل في `selfhost.migrations` مع الـ checksum.
3. يفعّل وضع "قنوات خاصة فقط" في Realtime.
4. يتحقق من وجود سياسات `ops_rt_read` و`ops_rt_send`، وجداول `ops_pins` و`ops_alerts` وRLS عليها، وأن المفتاح العام لا يقرأ `ops_pins`.
5. ينشر `ops-sync` و`ops-admin` في الـ Edge Runtime المحلي.
6. ينشئ أول شركة وأول مدير بكلمة سر مؤقتة **تُطبع مرة واحدة**. التطبيق يُلزم المدير بتغييرها عند أول دخول.
7. يجهّز `ops.html` بعنوان الخادم والمفتاح العام ورابط دخول الشركة.
8. يشغّل فحص الصحة.

انسخ كلمة السر المؤقتة فورًا. بعد ذلك افتح `https://<SITE_DOMAIN>/` وادخل بالرقم الوظيفي `ADMIN_EMP_NO` وكلمة السر المؤقتة، ثم اختر كلمة سر جديدة.

### تجهيز التطبيق بعنوان الخادم (preset)

`configure-app.sh` يضيف هذا الجزء داخل `ops.html` قبل `</head>`، فيفتح كل جهاز مباشرة على شاشة دخول هذا الخادم بدون رابط إعداد:

```html
<script type="application/json" id="ops-cloud-preset">
{"url":"https://ops.example.local","anonKey":"<ANON_KEY العام>","company":"co_main","join":"<32 hex>"}
</script>
```

- `anonKey` هو المفتاح **العام**، ونشره آمن.
- مفتاح `service_role` لا يُكتب أبدًا في أي ملف يصل للمتصفح. السكربت يرفض العمل لو ظهر المفتاح في الناتج.
- الـ preset لا يُطبَّق إلا إذا لم يكن الجهاز مربوطًا بخادم من قبل، فلا يغيّر إعداد جهاز قائم.
- بعد أي تحديث لـ `ops/ops.html`، أعد تشغيل `./scripts/configure-app.sh`. هذا يحدث تلقائيًا ضمن `upgrade.sh`.

### إضافة الموظفين

من داخل التطبيق: الإدارة ← الموظفون ← حسابات الدخول. الفني يدخل برقمه الوظيفي فقط على الهاتف، وموظف المكتب برقمه الوظيفي وكلمة سره. خانة "إنشاء حساب" في شاشة الدخول معطلة عمدًا، لأن `DISABLE_SIGNUP=true` والحسابات يصدرها المدير فقط.

### النسخ الاحتياطي

```bash
./scripts/backup.sh            # يدويًا
sudo cp systemd/ops-backup.* /etc/systemd/system/ && sudo systemctl daemon-reload
sudo systemctl enable --now ops-backup.timer      # يوميًا 02:30 (عدّل WorkingDirectory إن لم يكن /opt/ops)
# أو cron:  30 2 * * *  cd /opt/ops/deploy/selfhost && ./scripts/backup.sh >>/var/log/ops-backup.log 2>&1
```

- **القاعدة**: `backups/ops-<وقت>.dump`، بصيغة `pg_dump -Fc` تشمل المخططات `public` و`auth` و`selfhost`، مع ملف `.sha256`. السكربت يتأكد أن الملف قابل للقراءة قبل اعتماده.
- **الشهادات**: `backups/caddy-<وقت>.tar.gz`. في وضع `internal` يحتوي جهة الشهادات التي تثق بها الأجهزة؛ لو فُقدت، يجب تثبيت شهادة جديدة على كل جهاز.
- **الاحتفاظ**: `BACKUP_RETAIN_DAYS` (الافتراضي 14 يومًا).
- **ملف `.env` ليس ضمن النسخ عمدًا**، لأنه يحتوي الأسرار. احفظ نسخة منه في خزنة كلمات السر.
- **ملفات التخزين**: التطبيق لا يستعمل Supabase Storage. الصور والمرفقات محفوظة داخل بيانات القاعدة، فنسخة القاعدة تكفي. لو فعّلتم Storage لاحقًا، انسخوا مجلد الـ volume الخاص بها (`docker volume inspect`) بنفس الجدول، أو استعملوا S3 داخليًا مع نسخه الخاص.
- انسخ مجلد `backups/` إلى خارج الخادم (NAS أو نظام النسخ في الشركة). يوجد سطر `rsync` جاهز في `systemd/ops-backup.service`.

### الاسترجاع

```bash
./scripts/restore.sh backups/ops-20270101-023000.dump        # يطلب كتابة RESTORE للتأكيد
./scripts/restore.sh <dump> --caddy backups/caddy-….tar.gz   # مع الشهادات (خادم جديد)
```

الخطوات بالترتيب:
1. التحقق من الـ checksum.
2. نسخة أمان من الوضع الحالي.
3. إيقاف الخدمات.
4. `pg_restore` في transaction واحدة: إما ينجح كله أو لا يتغير شيء.
5. إعادة سياسات Realtime.
6. التحقق من المخطط.
7. إعادة تجهيز `ops.html`.
8. فحص الصحة.

**الاسترجاع على خادم جديد:**
1. ثبّت الحزمة.
2. ضع ملف `.env` الأصلي من الخزنة. بهذا تبقى جلسات الأجهزة والروابط صالحة.
3. شغّل `./scripts/init.sh --no-bootstrap`.
4. شغّل `./scripts/restore.sh <dump> --caddy <tar>`.

### اختبار الاسترجاع (على بيئة منفصلة) — مرة كل 3 أشهر على الأقل

1. خادم تجريبي، أو نفس الخادم بنسخة ثانية من المجلد مع `COMPOSE_PROJECT_NAME=ops-restore` و`HTTP_PORT=8080` و`HTTPS_PORT=8443` في `.env` الخاص بها.
2. `./scripts/generate-secrets.sh` ثم `./scripts/init.sh --no-bootstrap`، والنتيجة المتوقعة `HEALTH: PASS`.
3. انسخ آخر ملف `ops-*.dump` مع ملف `.sha256` الخاص به، ثم شغّل `./scripts/restore.sh <dump> --yes`. يجب أن تنتهي بـ `HEALTH: PASS` و`restore complete`.
4. تحقق من البيانات:
   ```bash
   docker compose exec -T db psql -U supabase_admin -d postgres -c "select id from ops_companies; select count(*) from ops_members; select count(*) from ops_alerts;"
   ```
   الأعداد يجب أن تطابق الخادم الأصلي.
5. افتح `https://<الاسم>:8443/`، وادخل بحساب مدير **بكلمة سره الحالية**، وتأكد من وجود الموظفين وأوامر العمل. ثم سجّل دخول فني برقمه الوظيفي.
6. احذف البيئة التجريبية: `docker compose down -v`.

### الترقية

```bash
cd /opt/ops && git pull            # أو انسخ حزمة الإصدار الجديدة
cd deploy/selfhost && ./scripts/upgrade.sh
```

خطوات `upgrade.sh`:
1. فحص الصحة أولًا، ويرفض البدء على نظام معطوب إلا مع `--force`.
2. نسخة احتياطية باسم `pre-upgrade`.
3. سحب الصور المثبتة في الملف الجديد.
4. الـ migrations الجديدة فقط. لو فشل أحدها يُلغى كاملًا ويتوقف التحديث بدون أي تغيير في الكود.
5. نشر الدوال، مع الاحتفاظ بالإصدار السابق.
6. `ops.html` جديد، مع الاحتفاظ بالنسخة السابقة.
7. فحص الصحة. لو فشل، **تعود الدوال والتطبيق تلقائيًا** إلى الإصدار السابق.

القاعدة لا تُرجَع تلقائيًا، لأن الـ migrations إضافية فقط. أمر الإرجاع يُطبع لك إن احتجته:
`./scripts/restore.sh backups/ops-…-pre-upgrade.dump`

الرجوع اليدوي: `./scripts/upgrade.sh --rollback [<dump>]`. الدوال وحدها: `./scripts/deploy-functions.sh --rollback`.

### فحص الصحة

```bash
./scripts/healthcheck.sh      # كود الخروج 0 = PASS، 1 = FAIL
```

ما يفحصه:
- كل الحاويات، واتصال القاعدة، والـ migrations والسياسات وRLS.
- عبر HTTPS، أي نفس طريق الهواتف:
  - `ops.html` يُقدَّم ولا يحتوي مفتاح الخدمة؛
  - `/rest/v1` و`/realtime/v1/api` و`/auth/v1/admin` مغلقة (403)؛
  - تسجيل دخول بكلمة سر؛
  - استدعاء `ops-sync`؛
  - دخول المدير غرفة الشركة الخاصة؛
  - وصول إشارة تغيير لحظيًا؛
  - رفض الفني من غرفة المدير؛
  - دخول الفني غرفته.
- ينشئ شركة وحسابين مؤقتين ثم يحذفهم في النهاية.

للمراقبة الدورية: `systemctl enable --now ops-health.timer`، كل 5 دقائق. أو استدعِ السكربت من Zabbix أو Nagios.

اختبار قبول بالمتصفح (اختياري، من جهاز عليه Node + Playwright، على خادم تجريبي فقط لأنه يضيف موظفًا وأمر عمل):
`SITE=https://… ADMIN_NO=ADM001 ADMIN_PW='<المؤقتة>' NEW_PW='<جديدة>' node deploy/selfhost/tests/app-e2e.mjs`

### التحصين (Hardening)

- **القاعدة غير منشورة**: لا يوجد `ports` لـ `db`. للوصول الإداري استعمل `docker compose exec db psql -U supabase_admin`.
- **Studio**: لا تنشره أبدًا. يعمل فقط مع `docker compose --profile studio up -d` على `127.0.0.1:3000`، ويُفتح عبر نفق SSH: `ssh -L 3000:127.0.0.1:3000 <server>`. أوقفه بعد الاستعمال.
- **SSH**: مفاتيح فقط (`PasswordAuthentication no`)، بدون دخول root، مع 2FA (مثل `libpam-google-authenticator` أو بوابة bastion للشركة)، وfail2ban.
- **الجدار الناري**: افتح 80 و443 و22 (من شبكة IT) فقط، مثل `ufw default deny incoming`. تنبيه: Docker يتجاوز ufw للمنافذ المنشورة، لكن هنا المنشور فقط 80 و443 و127.0.0.1:3000.
- **تحديثات النظام**: `unattended-upgrades` (Ubuntu/Debian) أو `dnf-automatic` (RHEL)، وتحديث Docker دوريًا.
- **2FA للتطبيق**: كلمات سر الموظفين تُدار من التطبيق، وأي حساب يُقفل بعد محاولات خاطئة متكررة. Supabase Auth يدعم TOTP، لكن واجهة التطبيق لا تطلبه حاليًا. الحماية الإضافية تكون بإتاحة الخادم داخل VPN أو الشبكة فقط.
- **تدوير المفاتيح** (سنويًا، أو فورًا عند تسرّب):
  1. `./scripts/backup.sh`
  2. `./scripts/generate-secrets.sh --force`: أسرار ومفاتيح جديدة، مع الإبقاء على الإعدادات غير السرية.
  3. `docker compose up -d --force-recreate`
  4. `./scripts/configure-app.sh && ./scripts/healthcheck.sh`

  النتيجة: كل الأجهزة تسجّل الدخول من جديد، ويُعاد تحميل `ops.html` الجديد بالمفتاح العام الجديد. البيانات وكلمات سر الموظفين لا تتأثر. تنبيه: تغيير `POSTGRES_PASSWORD` على قاعدة قائمة يحتاج تغيير كلمة سر الأدوار داخلها أيضًا. يمكن تركه كما هو لأن القاعدة غير منشورة أصلًا.
- **الأسرار**: `.env` بصلاحيات 600 ولا يدخل git (موجود في `.gitignore`). مفتاح `service_role` لا يغادر الخادم.

### المراقبة والسجلات

- `docker compose ps`، و`docker stats`، و`./scripts/healthcheck.sh`.
- السجلات: `docker compose logs -f --tail=200 caddy functions auth realtime`.
  - سجلات Caddy بصيغة JSON (طلبات HTTPS).
  - كل الحاويات تستخدم json-file مع تدوير (20MB × 5).
- مساحة القاعدة تظهر في فحص الصحة (`database: size`). راقب أيضًا مساحة القرص ومجلد `backups/`.

### تقدير الجهد

| المهمة | الوقت |
|---|---|
| تجهيز الخادم (نظام، Docker، جدار ناري، SSH) | 2–4 ساعات |
| DNS والشهادة (أطول في وضع internal بسبب توزيع الشهادة على الأجهزة عبر MDM/GPO) | 1–4 ساعات |
| `init.sh` + أول دخول + فحص | 30–60 دقيقة |
| جدولة النسخ ونسخها خارج الخادم + اختبار استرجاع أول | 2–3 ساعات |
| المراقبة (ops-health أو Zabbix) | 1–2 ساعة |
| **الإجمالي** | **يوم إلى يومي عمل لمهندس واحد** |
| التشغيل الشهري: التحديثات، مراجعة النسخ، اختبار استرجاع ربع سنوي | 2–4 ساعات/شهر |

### الحدود والافتراضات

- الدوال تنزّل حزمة npm واحدة (`@supabase/supabase-js`) عند أول تشغيل. على خادم بلا إنترنت:
  - اضبط `NPM_CONFIG_REGISTRY` على مرآة داخلية؛
  - أو `HTTPS_PROXY` مع `FUNCTIONS_CA_BUNDLE` لو كان البروكسي يفحص HTTPS.

  التشغيل بلا إنترنت تمامًا **لم يُختبر**.
- لا يوجد خادم بريد افتراضيًا. إعادة تعيين كلمة السر تتم من المدير داخل التطبيق. SMTP اختياري.
- لا يوجد Storage ولا connection pooler. التطبيق لا يحتاجهما.
- متغيرات البيئة في الـ shell تتغلب على `.env` (سلوك Docker Compose). شغّل السكربتات من shell نظيف.
- إعداد Supabase Cloud "Allow public access" لـ Realtime يقابله هنا `private_only=true` على مستوى الخادم.
- التنبيهات اليومية تعمل كما في السحابة، لأنها داخل `ops-sync` والقاعدة ولا تعتمد على cron سحابي.
- ما يعتمد على السحابة ولا يعمل هنا:
  - لوحة Supabase السحابية والنسخ التلقائي (PITR)؛ بديلها `backup.sh`؛
  - سجلات Logflare/analytics؛ بديلها سجلات Docker؛
  - البريد المدمج في Supabase.

</div>

---

## English

This package runs the whole app server on a machine inside the company, using open-source Supabase in Docker, with no cloud service. Everything that works on Supabase Cloud works here:
- live updates;
- technician sign-in by employee number and password;
- server-side role permissions;
- day locks;
- daily alerts.

### What runs

| Service | Role | Exposed? |
|---|---|---|
| `caddy` | the only HTTPS entry; serves `ops.html`, proxies `/auth`, `/functions`, `/realtime` | yes — 80/443 only |
| `kong` | internal API gateway (anon / service_role keys) | no |
| `auth` | sign-in (GoTrue) | no |
| `rest` | PostgREST, used by the functions internally; `/rest/v1` is closed to devices (403) | no |
| `realtime` | private channels (`ops:<company>:…`), private-only mode | no |
| `functions` | Edge Runtime serving only `ops-sync` and `ops-admin` | no |
| `db` | PostgreSQL 17 (supabase/postgres image) | **no** — no `ports` at all |
| `studio` + `meta` | database console (optional, profile `studio`) | 127.0.0.1:3000 only |

Left out on purpose because the app does not use them: Storage (photos are stored inside the data), imgproxy, supavisor and analytics. Every image is pinned by version and digest.

### Requirements (about 200 users)

| | Minimum | Recommended |
|---|---|---|
| CPU | 2 vCPU | 4 vCPU |
| RAM | 4 GB | 8 GB |
| Disk | 40 GB SSD | 100 GB SSD |
| OS | recent Linux x86_64 + Docker Engine 24+ with Compose v2 | |

Measured in the test environment: the idle stack uses about 830 MB RAM, and the images take about 4 GB.
The 200-user sizing was **not load-tested**. It assumes:
- one WebSocket per device;
- function calls only on save;
- a small database.

Watch `docker stats` during the first weeks.

### Ports and firewall

- Open 443/tcp (and 443/udp for HTTP/3, optional) for the app.
- Open 80/tcp for the HTTPS redirect and Let's Encrypt.
- Open 22/tcp from IT only.

Never open 5432, 8000, 3000, 4000 or 9000. They are not published.

### DNS and certificate

1. Point a name at the server.
2. Pick `TLS_MODE` in `.env`:
   - **`acme`**: automatic Let's Encrypt. The server must be reachable from the internet on 80/443 and the name must be in public DNS.
   - **`internal`**: for closed networks; Caddy runs its own CA. Run `./scripts/export-ca.sh` and install `certs/ops-root-ca.crt` on every device (GPO, MDM, or by hand on Android and iOS).
   - **`custom`**: the company certificate. Put `cert.pem` (full chain) and `key.pem` in `./certs/`. For a private company CA, also set `HEALTHCHECK_CA=/certs/<root>.pem`.

HTTPS is mandatory: browsers only allow installing the app and offline use over HTTPS.

### Install, step by step

```bash
curl -fsSL https://get.docker.com | sh
sudo git clone <repo-url> /opt/ops && cd /opt/ops/deploy/selfhost
./scripts/generate-secrets.sh     # writes .env (mode 600): random passwords + anon/service_role JWTs
nano .env                         # SITE_DOMAIN, TLS_MODE, ACME_EMAIL, company name, admin employee number
./scripts/init.sh
```

`init.sh` does the following, in order:
1. Pulls the images and starts the stack.
2. Applies `supabase/migrations` in order. Each file runs in a transaction and is recorded with its checksum in `selfhost.migrations`.
3. Sets Realtime to private channels only.
4. Verifies `ops_rt_read`/`ops_rt_send`, `ops_pins` and `ops_alerts` (with RLS), and that the anon key cannot read `ops_pins`.
5. Deploys `ops-sync` and `ops-admin`.
6. Creates the first company and administrator, with a one-time password **printed once**. The app forces a new password at first sign-in.
7. Pre-configures `ops.html`.
8. Runs the health check.

### App preset

`configure-app.sh` writes `<script type="application/json" id="ops-cloud-preset">{"url","anonKey","company","join"}</script>` into `ops.html`, so devices open straight on this server's sign-in screen.
- Only the **public** anon key goes there. The script refuses to run if the service_role key would appear.
- The preset applies only on devices that are not already connected to a server.
- `upgrade.sh` re-runs it.

### Backups

- Run `./scripts/backup.sh`, or schedule it daily with `systemd/ops-backup.timer` or cron (see the Arabic section).
- It writes:
  - a `pg_dump -Fc` of `public`, `auth` and `selfhost`, with `.sha256`, checked for readability;
  - a tarball of Caddy's data (certificates and the internal CA).
- Retention is `BACKUP_RETAIN_DAYS` (default 14).
- `.env` is deliberately **not** included; keep it in the password vault.
- The app has no Storage files: photos live in the database, so the dump is complete. If you add Storage later, back up its volume on the same schedule.
- Copy `backups/` off the server.

### Restore

`./scripts/restore.sh <dump> [--yes] [--caddy <tar>]` runs these steps:
1. Checksum check.
2. Safety backup of the current state.
3. Stops the services.
4. `pg_restore` in a single transaction (all or nothing).
5. Re-applies the Realtime policies.
6. Verifies the schema.
7. Re-configures `ops.html`.
8. Health check.

On a new server:
1. Use the original `.env` (sessions and links stay valid).
2. Run `init.sh --no-bootstrap`.
3. Run `restore.sh`.

**Restore test (at least quarterly, separate environment):**
1. Make a second copy of the folder with `COMPOSE_PROJECT_NAME=ops-restore`, `HTTP_PORT=8080` and `HTTPS_PORT=8443`.
2. Run `generate-secrets.sh` and `init.sh --no-bootstrap`.
3. Run `restore.sh <latest dump> --yes`, then expect `HEALTH: PASS`.
4. Compare the row counts.
5. Sign in as an admin with their **current** password and check the people and jobs; sign in a technician by employee number.
6. Run `docker compose down -v`.

### Upgrade

`git pull && ./scripts/upgrade.sh` runs:
1. A health check first.
2. A `pre-upgrade` backup.
3. A pull of the pinned images.
4. New migrations only. A failed one is rolled back and the upgrade stops before any code changes.
5. A deploy of the functions, keeping the previous release.
6. A new `ops.html`, keeping the previous copy.
7. A health check. On failure the functions and the app are **rolled back automatically**.

The database is not restored automatically, because migrations are additive; the exact `restore.sh` command is printed if you need it. To go back by hand: `./scripts/upgrade.sh --rollback [<dump>]`.

### Health check

`./scripts/healthcheck.sh` prints PASS/FAIL per check and exits 0 or 1. It checks:
- the containers, the DB, and the migrations, policies and RLS;
- over HTTPS:
  - the app is served without the service key;
  - internal APIs return 403;
  - password sign-in works;
  - `ops-sync` answers;
  - the admin joins the private room;
  - a live change signal arrives;
  - a technician is refused the admin room and joins their own room.

It uses throw-away accounts and deletes them at the end. Run it every 5 minutes with `systemd/ops-health.timer` or call it from Zabbix or Nagios.

### Hardening

- The DB is not published; use `docker compose exec db psql`.
- Studio only via `--profile studio` on 127.0.0.1 and an SSH tunnel; stop it after use.
- SSH: keys only, no root login, 2FA, fail2ban.
- Firewall: only 80, 443 and 22. Docker bypasses ufw for published ports, but only 80 and 443 are published.
- Automatic OS updates; keep Docker updated.
- **App 2FA:** the app has employee passwords with lockout. TOTP exists in Supabase Auth but the app UI does not ask for it yet. Add protection by keeping the server on the internal network or VPN.
- **Key rotation:**
  1. Back up.
  2. Run `generate-secrets.sh --force`.
  3. Run `docker compose up -d --force-recreate`.
  4. Run `configure-app.sh` and `healthcheck.sh`.

  Every device signs in again. Data and passwords are kept. Changing `POSTGRES_PASSWORD` on an existing database also needs the role passwords changed inside it; you can leave it, since the DB is not exposed.

### Monitoring and logs

- `docker compose ps`, `docker stats` and `healthcheck.sh`.
- `docker compose logs -f caddy functions auth realtime`. Caddy logs JSON; all logs use json-file rotation (20 MB × 5).
- Watch disk space and `backups/`.

### Effort estimate

- About 1–2 working days for one engineer:
  - server: 2–4 h;
  - DNS and certificate: 1–4 h;
  - init: under 1 h;
  - backups and the first restore test: 2–3 h;
  - monitoring: 1–2 h.
- Then 2–4 h a month for operation.

### Limits and assumptions

- The functions fetch one npm package on first start. Without internet, use `NPM_CONFIG_REGISTRY` (an internal mirror) or `HTTPS_PROXY` with `FUNCTIONS_CA_BUNDLE`. A fully offline start was **not tested**.
- There is no mail server by default; admins reset passwords in the app.
- There is no Storage or connection pooler (the app does not need them).
- Shell environment variables override `.env` (a Docker Compose rule).
- The cloud's Realtime "Allow public access" setting maps to `private_only=true` here.
- Not available here: the Supabase Cloud dashboard, PITR backups (use `backup.sh` instead), Logflare analytics (use the Docker logs instead) and built-in e-mail.

### Files

| Path | Purpose |
|---|---|
| `docker-compose.yml` | the stack (pinned images) |
| `.env.example` | every setting, no secrets |
| `config/caddy/Caddyfile` | HTTPS, the three certificate modes, closes internal APIs, serves the app |
| `config/kong/` | gateway routes and keys |
| `config/functions/main/index.ts` | router: only `ops-sync` and `ops-admin` |
| `config/db/`, `config/realtime-entrypoint.sh` | database bootstrap (roles, JWT, Realtime schema) |
| `scripts/generate-secrets.sh` | random secrets + anon/service_role JWTs → `.env` |
| `scripts/init.sh` | full install |
| `scripts/migrate.sh` | ordered, tracked migrations + checks (`--verify`) |
| `scripts/deploy-functions.sh` | release folders, `--rollback` |
| `scripts/bootstrap.mjs` | first company + administrator |
| `scripts/configure-app.sh` | writes the preset into `ops.html` |
| `scripts/backup.sh`, `scripts/restore.sh` | backup / restore |
| `scripts/upgrade.sh` | safe upgrade with rollback |
| `scripts/healthcheck.sh`, `scripts/healthcheck.mjs` | PASS/FAIL health check |
| `scripts/export-ca.sh` | exports the internal root certificate |
| `systemd/` | daily backup timer, 5-minute health timer |
| `tests/app-e2e.mjs` | browser acceptance test (real app, two devices) |
