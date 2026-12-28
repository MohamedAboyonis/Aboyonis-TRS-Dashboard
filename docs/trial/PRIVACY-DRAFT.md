# سياسة الخصوصية — MoTTIS (مسودة)

> **مسودة غير نهائية — ليست نصًا قانونيًا معتمدًا.** تُراجع مع مختص قانوني، خصوصًا لقوانين حماية البيانات المطبقة (مثل قانون حماية البيانات الشخصية المصري رقم 151 لسنة 2020، أو نظام حماية البيانات الشخصية السعودي، أو GDPR إن وُجد مستخدمون في أوروبا).

آخر تحديث: [التاريخ] — المسؤول عن البيانات: [اسم الكيان]، [البريد].

## ما نجمعه

| أين | ماذا | لماذا | المدة |
|---|---|---|---|
| النسخة التجريبية العامة | لا شيء. البيانات وهمية وتبقى في متصفحك وتُمحى عند إغلاق الصفحة. | — | — |
| نموذج «اطلب نسخة كاملة» | الاسم، الشركة، البريد، الهاتف (اختياري)، حجم الفريق، المجال، الرسالة، اللغة، وبصمة مشفّرة (SHA-256 مع ملح سري) لعنوان الاتصال، لا العنوان نفسه | الرد على طلبك، ومنع الإغراق | [12 شهرًا] أو حتى تطلب الحذف |
| خانة التحقق (Cloudflare Turnstile) | تعالجها Cloudflare للتأكد من أنك لست برنامجًا آليًا | منع الإساءة | وفق سياسة Cloudflare |
| واتساب / البريد | ما ترسله أنت من تطبيقك | الرد عليك | وفق سياسة المزوّد |
| التجربة المجانية (المرحلة 2) | البريد، وكلمة المرور (مشفرة لدى Supabase Auth)، وبيانات الشركة التي تُدخلها | تقديم التجربة | 14 يومًا + [30] يومًا مهلة، ثم الحذف |

## مع من نشاركها

- **مزودو الخدمة فقط:**
  - Supabase (الاستضافة وقاعدة البيانات، المنطقة: [المنطقة]).
  - Cloudflare (التحقق).
  - GitHub Pages (استضافة الصفحات).
  - [مزود البريد].
- لا نبيع البيانات، ولا نستخدمها للإعلانات.

## حقوقك

- الاطلاع على بياناتك وتصحيحها وحذفها، والاعتراض على معالجتها: راسلنا على [البريد].
- نرد خلال [30] يومًا.

## الأمان

- جدول الطلبات لا يقرؤه أحد غير المالك.
- لا تقبل الدالة إلا الطلبات التي اجتازت التحقق، وفي حدود عدد معين.
- لا يُخزَّن عنوان الاتصال نفسه.

---

# Privacy Policy — MoTTIS (DRAFT)

> **Draft — not reviewed legal text.** To be reviewed by a qualified lawyer, including for the data protection laws that apply.

- **Public demo:**
  - collects nothing;
  - its invented data stays in your browser and is gone when the page closes.
- **"Request the full version" form:** stores what you type, plus a salted SHA-256 hash of your connection address (never the address itself).
  - Used only to answer you and to stop abuse.
  - Kept [12 months], or until you ask us to delete it.
- **Verification:** Cloudflare Turnstile checks that you are not a bot.
- **Trial (phase 2):**
  - your email and the company data you enter;
  - deleted [30] days after the 14-day trial ends.
- **Processors:**
  - Supabase;
  - Cloudflare;
  - GitHub Pages;
  - [email provider].
- **No sale, no ads.**
- **Your rights:** access, correction, deletion and objection, at [email].
