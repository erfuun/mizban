export interface IranCity {
  name: string;
  province: string;
}

/**
 * Major/provincial-capital cities surfaced at the top when the dropdown opens
 * without a search query, followed by all remaining cities sorted in Persian order.
 */
const PRIORITY_CITIES: readonly IranCity[] = [
  { name: "تهران", province: "تهران" },
  { name: "مشهد", province: "خراسان رضوی" },
  { name: "اصفهان", province: "اصفهان" },
  { name: "کرج", province: "البرز" },
  { name: "شیراز", province: "فارس" },
  { name: "تبریز", province: "آذربایجان شرقی" },
  { name: "قم", province: "قم" },
  { name: "اهواز", province: "خوزستان" },
  { name: "کرمانشاه", province: "کرمانشاه" },
  { name: "ارومیه", province: "آذربایجان غربی" },
  { name: "رشت", province: "گیلان" },
  { name: "زاهدان", province: "سیستان و بلوچستان" },
  { name: "همدان", province: "همدان" },
  { name: "کرمان", province: "کرمان" },
  { name: "یزد", province: "یزد" },
  { name: "اردبیل", province: "اردبیل" },
  { name: "بندرعباس", province: "هرمزگان" },
  { name: "اراک", province: "مرکزی" },
  { name: "زنجان", province: "زنجان" },
  { name: "سنندج", province: "کردستان" },
  { name: "قزوین", province: "قزوین" },
  { name: "خرم‌آباد", province: "لرستان" },
  { name: "گرگان", province: "گلستان" },
  { name: "ساری", province: "مازندران" },
  { name: "بجنورد", province: "خراسان شمالی" },
  { name: "بوشهر", province: "بوشهر" },
  { name: "بیرجند", province: "خراسان جنوبی" },
  { name: "ایلام", province: "ایلام" },
  { name: "شهرکرد", province: "چهارمحال و بختیاری" },
  { name: "سمنان", province: "سمنان" },
  { name: "یاسوج", province: "کهگیلویه و بویراحمد" },
];

const OTHER_CITIES: readonly IranCity[] = [
  // آذربایجان شرقی
  { name: "آذرشهر", province: "آذربایجان شرقی" },
  { name: "اسکو", province: "آذربایجان شرقی" },
  { name: "اهر", province: "آذربایجان شرقی" },
  { name: "بستان‌آباد", province: "آذربایجان شرقی" },
  { name: "بناب", province: "آذربایجان شرقی" },
  { name: "جلفا", province: "آذربایجان شرقی" },
  { name: "سراب", province: "آذربایجان شرقی" },
  { name: "سهند", province: "آذربایجان شرقی" },
  { name: "شبستر", province: "آذربایجان شرقی" },
  { name: "عجب‌شیر", province: "آذربایجان شرقی" },
  { name: "قره آغاج", province: "آذربایجان شرقی" },
  { name: "کلیبر", province: "آذربایجان شرقی" },
  { name: "مراغه", province: "آذربایجان شرقی" },
  { name: "مرند", province: "آذربایجان شرقی" },
  { name: "ملکان", province: "آذربایجان شرقی" },
  { name: "میانه", province: "آذربایجان شرقی" },
  { name: "هادی‌شهر", province: "آذربایجان شرقی" },
  { name: "هریس", province: "آذربایجان شرقی" },
  { name: "هشترود", province: "آذربایجان شرقی" },
  { name: "ورزقان", province: "آذربایجان شرقی" },

  // آذربایجان غربی
  { name: "اشنویه", province: "آذربایجان غربی" },
  { name: "بوکان", province: "آذربایجان غربی" },
  { name: "پلدشت", province: "آذربایجان غربی" },
  { name: "پیرانشهر", province: "آذربایجان غربی" },
  { name: "تکاب", province: "آذربایجان غربی" },
  { name: "چالدران", province: "آذربایجان غربی" },
  { name: "خوی", province: "آذربایجان غربی" },
  { name: "سردشت", province: "آذربایجان غربی" },
  { name: "سلماس", province: "آذربایجان غربی" },
  { name: "شاهین‌دژ", province: "آذربایجان غربی" },
  { name: "شوط", province: "آذربایجان غربی" },
  { name: "ماکو", province: "آذربایجان غربی" },
  { name: "مهاباد", province: "آذربایجان غربی" },
  { name: "میاندوآب", province: "آذربایجان غربی" },
  { name: "نقده", province: "آذربایجان غربی" },

  // اردبیل
  { name: "بیله‌سوار", province: "اردبیل" },
  { name: "پارس‌آباد", province: "اردبیل" },
  { name: "خلخال", province: "اردبیل" },
  { name: "سرعین", province: "اردبیل" },
  { name: "گرمی", province: "اردبیل" },
  { name: "مشگین‌شهر", province: "اردبیل" },
  { name: "نمین", province: "اردبیل" },
  { name: "نیر", province: "اردبیل" },
  { name: "کیوی", province: "اردبیل" },

  // اصفهان
  { name: "آران و بیدگل", province: "اصفهان" },
  { name: "اردستان", province: "اصفهان" },
  { name: "بهارستان", province: "اصفهان" },
  { name: "تیران", province: "اصفهان" },
  { name: "چادگان", province: "اصفهان" },
  { name: "خمینی‌شهر", province: "اصفهان" },
  { name: "خوانسار", province: "اصفهان" },
  { name: "داران", province: "اصفهان" },
  { name: "دهاقان", province: "اصفهان" },
  { name: "دولت‌آباد", province: "اصفهان" },
  { name: "زرین‌شهر", province: "اصفهان" },
  { name: "سمیرم", province: "اصفهان" },
  { name: "شاهین‌شهر", province: "اصفهان" },
  { name: "شهرضا", province: "اصفهان" },
  { name: "فلاورجان", province: "اصفهان" },
  { name: "فولادشهر", province: "اصفهان" },
  { name: "کاشان", province: "اصفهان" },
  { name: "گلپایگان", province: "اصفهان" },
  { name: "مبارکه", province: "اصفهان" },
  { name: "نائین", province: "اصفهان" },
  { name: "نجف‌آباد", province: "اصفهان" },
  { name: "نطنز", province: "اصفهان" },
  { name: "هرند", province: "اصفهان" },
  { name: "ورزنه", province: "اصفهان" },

  // البرز
  { name: "اشتهارد", province: "البرز" },
  { name: "چهارباغ", province: "البرز" },
  { name: "طالقان", province: "البرز" },
  { name: "فردیس", province: "البرز" },
  { name: "کردان", province: "البرز" },
  { name: "کمال‌شهر", province: "البرز" },
  { name: "گرمدره", province: "البرز" },
  { name: "ماهدشت", province: "البرز" },
  { name: "محمدشهر", province: "البرز" },
  { name: "مشکین‌دشت", province: "البرز" },
  { name: "نظرآباد", province: "البرز" },
  { name: "هشتگرد", province: "البرز" },

  // ایلام
  { name: "آبدانان", province: "ایلام" },
  { name: "ایوان", province: "ایلام" },
  { name: "بدره", province: "ایلام" },
  { name: "دره‌شهر", province: "ایلام" },
  { name: "دهلران", province: "ایلام" },
  { name: "سرابله", province: "ایلام" },
  { name: "مهران", province: "ایلام" },
  { name: "ملکشاهی", province: "ایلام" },

  // بوشهر
  { name: "اهرم", province: "بوشهر" },
  { name: "برازجان", province: "بوشهر" },
  { name: "بندر دیلم", province: "بوشهر" },
  { name: "بندر دیر", province: "بوشهر" },
  { name: "بندر کنگان", province: "بوشهر" },
  { name: "بندر گناوه", province: "بوشهر" },
  { name: "جم", province: "بوشهر" },
  { name: "خورموج", province: "بوشهر" },
  { name: "عسلویه", province: "بوشهر" },

  // تهران
  { name: "اسلام‌شهر", province: "تهران" },
  { name: "اندیشه", province: "تهران" },
  { name: "باغستان", province: "تهران" },
  { name: "باقرشهر", province: "تهران" },
  { name: "بومهن", province: "تهران" },
  { name: "پاکدشت", province: "تهران" },
  { name: "پردیس", province: "تهران" },
  { name: "پرند", province: "تهران" },
  { name: "پیشوا", province: "تهران" },
  { name: "تجریش", province: "تهران" },
  { name: "چهاردانگه", province: "تهران" },
  { name: "دماوند", province: "تهران" },
  { name: "رباط‌کریم", province: "تهران" },
  { name: "رودهن", province: "تهران" },
  { name: "ری", province: "تهران" },
  { name: "شاهدشهر", province: "تهران" },
  { name: "شریف‌آباد", province: "تهران" },
  { name: "شمشک", province: "تهران" },
  { name: "شهریار", province: "تهران" },
  { name: "صباشهر", province: "تهران" },
  { name: "صفادشت", province: "تهران" },
  { name: "فشم", province: "تهران" },
  { name: "فیروزکوه", province: "تهران" },
  { name: "قدس", province: "تهران" },
  { name: "قرچک", province: "تهران" },
  { name: "کهریزک", province: "تهران" },
  { name: "گلستان", province: "تهران" },
  { name: "لواسان", province: "تهران" },
  { name: "ملارد", province: "تهران" },
  { name: "نسیم‌شهر", province: "تهران" },
  { name: "نصیرشهر", province: "تهران" },
  { name: "ورامین", province: "تهران" },

  // چهارمحال و بختیاری
  { name: "اردل", province: "چهارمحال و بختیاری" },
  { name: "بروجن", province: "چهارمحال و بختیاری" },
  { name: "بن", province: "چهارمحال و بختیاری" },
  { name: "سامان", province: "چهارمحال و بختیاری" },
  { name: "شلمزار", province: "چهارمحال و بختیاری" },
  { name: "فارسان", province: "چهارمحال و بختیاری" },
  { name: "فرخ‌شهر", province: "چهارمحال و بختیاری" },
  { name: "لردگان", province: "چهارمحال و بختیاری" },
  { name: "هفشجان", province: "چهارمحال و بختیاری" },

  // خراسان جنوبی
  { name: "بشرویه", province: "خراسان جنوبی" },
  { name: "حاجی‌آباد (خراسان جنوبی)", province: "خراسان جنوبی" },
  { name: "خوسف", province: "خراسان جنوبی" },
  { name: "سرایان", province: "خراسان جنوبی" },
  { name: "سربیشه", province: "خراسان جنوبی" },
  { name: "طبس", province: "خراسان جنوبی" },
  { name: "فردوس", province: "خراسان جنوبی" },
  { name: "قاین", province: "خراسان جنوبی" },
  { name: "نهبندان", province: "خراسان جنوبی" },

  // خراسان رضوی
  { name: "بردسکن", province: "خراسان رضوی" },
  { name: "بجستان", province: "خراسان رضوی" },
  { name: "تایباد", province: "خراسان رضوی" },
  { name: "تربت جام", province: "خراسان رضوی" },
  { name: "تربت حیدریه", province: "خراسان رضوی" },
  { name: "جغتای", province: "خراسان رضوی" },
  { name: "چناران", province: "خراسان رضوی" },
  { name: "خلیل‌آباد", province: "خراسان رضوی" },
  { name: "خواف", province: "خراسان رضوی" },
  { name: "درگز", province: "خراسان رضوی" },
  { name: "رشتخوار", province: "خراسان رضوی" },
  { name: "سبزوار", province: "خراسان رضوی" },
  { name: "سرخس", province: "خراسان رضوی" },
  { name: "شاندیز", province: "خراسان رضوی" },
  { name: "طرقبه", province: "خراسان رضوی" },
  { name: "فریمان", province: "خراسان رضوی" },
  { name: "قوچان", province: "خراسان رضوی" },
  { name: "کاشمر", province: "خراسان رضوی" },
  { name: "کلات", province: "خراسان رضوی" },
  { name: "گناباد", province: "خراسان رضوی" },
  { name: "نیشابور", province: "خراسان رضوی" },

  // خراسان شمالی
  { name: "آشخانه", province: "خراسان شمالی" },
  { name: "اسفراین", province: "خراسان شمالی" },
  { name: "جاجرم", province: "خراسان شمالی" },
  { name: "راز", province: "خراسان شمالی" },
  { name: "شیروان", province: "خراسان شمالی" },
  { name: "فاروج", province: "خراسان شمالی" },
  { name: "گرمه", province: "خراسان شمالی" },

  // خوزستان
  { name: "آبادان", province: "خوزستان" },
  { name: "آغاجاری", province: "خوزستان" },
  { name: "امیدیه", province: "خوزستان" },
  { name: "اندیمشک", province: "خوزستان" },
  { name: "ایذه", province: "خوزستان" },
  { name: "باغ‌ملک", province: "خوزستان" },
  { name: "بندر امام خمینی", province: "خوزستان" },
  { name: "بندر ماهشهر", province: "خوزستان" },
  { name: "بهبهان", province: "خوزستان" },
  { name: "حمیدیه", province: "خوزستان" },
  { name: "خرمشهر", province: "خوزستان" },
  { name: "دزفول", province: "خوزستان" },
  { name: "رامشیر", province: "خوزستان" },
  { name: "رامهرمز", province: "خوزستان" },
  { name: "سوسنگرد", province: "خوزستان" },
  { name: "شادگان", province: "خوزستان" },
  { name: "شوش", province: "خوزستان" },
  { name: "شوشتر", province: "خوزستان" },
  { name: "گتوند", province: "خوزستان" },
  { name: "لالی", province: "خوزستان" },
  { name: "مسجدسلیمان", province: "خوزستان" },
  { name: "هفتکل", province: "خوزستان" },
  { name: "هندیجان", province: "خوزستان" },
  { name: "هویزه", province: "خوزستان" },

  // زنجان
  { name: "آب‌بر", province: "زنجان" },
  { name: "ابهر", province: "زنجان" },
  { name: "خرمدره", province: "زنجان" },
  { name: "زرین‌آباد", province: "زنجان" },
  { name: "سلطانیه", province: "زنجان" },
  { name: "قیدار", province: "زنجان" },
  { name: "ماه‌نشان", province: "زنجان" },

  // سمنان
  { name: "آرادان", province: "سمنان" },
  { name: "دامغان", province: "سمنان" },
  { name: "سرخه", province: "سمنان" },
  { name: "شاهرود", province: "سمنان" },
  { name: "شهمیرزاد", province: "سمنان" },
  { name: "گرمسار", province: "سمنان" },
  { name: "مهدی‌شهر", province: "سمنان" },
  { name: "میامی", province: "سمنان" },

  // سیستان و بلوچستان
  { name: "ایرانشهر", province: "سیستان و بلوچستان" },
  { name: "چابهار", province: "سیستان و بلوچستان" },
  { name: "خاش", province: "سیستان و بلوچستان" },
  { name: "راستک", province: "سیستان و بلوچستان" },
  { name: "زابل", province: "سیستان و بلوچستان" },
  { name: "زهک", province: "سیستان و بلوچستان" },
  { name: "سراوان", province: "سیستان و بلوچستان" },
  { name: "سرباز", province: "سیستان و بلوچستان" },
  { name: "سیب و سوران", province: "سیستان و بلوچستان" },
  { name: "فنوج", province: "سیستان و بلوچستان" },
  { name: "قصرقند", province: "سیستان و بلوچستان" },
  { name: "کنارک", province: "سیستان و بلوچستان" },
  { name: "مهرستان", province: "سیستان و بلوچستان" },
  { name: "میرجاوه", province: "سیستان و بلوچستان" },
  { name: "نیک‌شهر", province: "سیستان و بلوچستان" },
  { name: "هیرمند", province: "سیستان و بلوچستان" },

  // فارس
  { name: "آباده", province: "فارس" },
  { name: "ارسنجان", province: "فارس" },
  { name: "استهبان", province: "فارس" },
  { name: "اقلید", province: "فارس" },
  { name: "بوانات", province: "فارس" },
  { name: "پاسارگاد", province: "فارس" },
  { name: "جهرم", province: "فارس" },
  { name: "خرامه", province: "فارس" },
  { name: "خنج", province: "فارس" },
  { name: "داراب", province: "فارس" },
  { name: "زرقان", province: "فارس" },
  { name: "سپیدان", province: "فارس" },
  { name: "سروستان", province: "فارس" },
  { name: "صدرا", province: "فارس" },
  { name: "صفاشهر", province: "فارس" },
  { name: "فراشبند", province: "فارس" },
  { name: "فسا", province: "فارس" },
  { name: "فیروزآباد", province: "فارس" },
  { name: "قیر", province: "فارس" },
  { name: "کازرون", province: "فارس" },
  { name: "کوار", province: "فارس" },
  { name: "گراش", province: "فارس" },
  { name: "لار", province: "فارس" },
  { name: "لامرد", province: "فارس" },
  { name: "مرودشت", province: "فارس" },
  { name: "مهر", province: "فارس" },
  { name: "نورآباد ممسنی", province: "فارس" },
  { name: "نی‌ریز", province: "فارس" },

  // قزوین
  { name: "آبیک", province: "قزوین" },
  { name: "آوج", province: "قزوین" },
  { name: "الوند", province: "قزوین" },
  { name: "بوئین‌زهرا", province: "قزوین" },
  { name: "تاکستان", province: "قزوین" },
  { name: "محمدیه", province: "قزوین" },

  // کردستان
  { name: "بانه", province: "کردستان" },
  { name: "بیجار", province: "کردستان" },
  { name: "دهگلان", province: "کردستان" },
  { name: "دیواندره", province: "کردستان" },
  { name: "سروآباد", province: "کردستان" },
  { name: "سقز", province: "کردستان" },
  { name: "قروه", province: "کردستان" },
  { name: "کامیاران", province: "کردستان" },
  { name: "مریوان", province: "کردستان" },

  // کرمان
  { name: "انار", province: "کرمان" },
  { name: "بافت", province: "کرمان" },
  { name: "بردسیر", province: "کرمان" },
  { name: "بم", province: "کرمان" },
  { name: "جیرفت", province: "کرمان" },
  { name: "رابر", province: "کرمان" },
  { name: "راور", province: "کرمان" },
  { name: "رفسنجان", province: "کرمان" },
  { name: "رودبار جنوب", province: "کرمان" },
  { name: "زرند", province: "کرمان" },
  { name: "سیرجان", province: "کرمان" },
  { name: "شهربابک", province: "کرمان" },
  { name: "عنبرآباد", province: "کرمان" },
  { name: "فهرج", province: "کرمان" },
  { name: "قلعه‌گنج", province: "کرمان" },
  { name: "کهنوج", province: "کرمان" },
  { name: "کوهبنان", province: "کرمان" },
  { name: "ماهان", province: "کرمان" },
  { name: "منوجان", province: "کرمان" },

  // کرمانشاه
  { name: "اسلام‌آباد غرب", province: "کرمانشاه" },
  { name: "پاوه", province: "کرمانشاه" },
  { name: "تازه‌آباد", province: "کرمانشاه" },
  { name: "جوانرود", province: "کرمانشاه" },
  { name: "روانسر", province: "کرمانشاه" },
  { name: "سرپل ذهاب", province: "کرمانشاه" },
  { name: "سنقر", province: "کرمانشاه" },
  { name: "صحنه", province: "کرمانشاه" },
  { name: "قصر شیرین", province: "کرمانشاه" },
  { name: "کنگاور", province: "کرمانشاه" },
  { name: "گیلانغرب", province: "کرمانشاه" },
  { name: "هرسین", province: "کرمانشاه" },

  // کهگیلویه و بویراحمد
  { name: "باشت", province: "کهگیلویه و بویراحمد" },
  { name: "چرام", province: "کهگیلویه و بویراحمد" },
  { name: "دهدشت", province: "کهگیلویه و بویراحمد" },
  { name: "دوگنبدان", province: "کهگیلویه و بویراحمد" },
  { name: "سی‌سخت", province: "کهگیلویه و بویراحمد" },
  { name: "لیکک", province: "کهگیلویه و بویراحمد" },

  // گلستان
  { name: "آزادشهر", province: "گلستان" },
  { name: "آق‌قلا", province: "گلستان" },
  { name: "بندر ترکمن", province: "گلستان" },
  { name: "بندر گز", province: "گلستان" },
  { name: "رامیان", province: "گلستان" },
  { name: "علی‌آباد کتول", province: "گلستان" },
  { name: "کردکوی", province: "گلستان" },
  { name: "کلاله", province: "گلستان" },
  { name: "گالیکش", province: "گلستان" },
  { name: "گمیشان", province: "گلستان" },
  { name: "گنبد کاووس", province: "گلستان" },
  { name: "مراوه‌تپه", province: "گلستان" },
  { name: "مینودشت", province: "گلستان" },

  // گیلان
  { name: "آستارا", province: "گیلان" },
  { name: "آستانه اشرفیه", province: "گیلان" },
  { name: "املش", province: "گیلان" },
  { name: "بندر انزلی", province: "گیلان" },
  { name: "تالش", province: "گیلان" },
  { name: "خمام", province: "گیلان" },
  { name: "رضوانشهر", province: "گیلان" },
  { name: "رودبار", province: "گیلان" },
  { name: "رودسر", province: "گیلان" },
  { name: "سیاهکل", province: "گیلان" },
  { name: "شفت", province: "گیلان" },
  { name: "صومعه‌سرا", province: "گیلان" },
  { name: "فومن", province: "گیلان" },
  { name: "کلاچای", province: "گیلان" },
  { name: "لاهیجان", province: "گیلان" },
  { name: "لنگرود", province: "گیلان" },
  { name: "ماسال", province: "گیلان" },
  { name: "ماسوله", province: "گیلان" },
  { name: "منجیل", province: "گیلان" },

  // لرستان
  { name: "ازنا", province: "لرستان" },
  { name: "الشتر", province: "لرستان" },
  { name: "الیگودرز", province: "لرستان" },
  { name: "بروجرد", province: "لرستان" },
  { name: "پلدختر", province: "لرستان" },
  { name: "دورود", province: "لرستان" },
  { name: "سپیددشت", province: "لرستان" },
  { name: "کوهدشت", province: "لرستان" },
  { name: "نورآباد", province: "لرستان" },

  // مازندران
  { name: "آمل", province: "مازندران" },
  { name: "بابل", province: "مازندران" },
  { name: "بابلسر", province: "مازندران" },
  { name: "بهشهر", province: "مازندران" },
  { name: "تنکابن", province: "مازندران" },
  { name: "جویبار", province: "مازندران" },
  { name: "چالوس", province: "مازندران" },
  { name: "رامسر", province: "مازندران" },
  { name: "سلمان‌شهر", province: "مازندران" },
  { name: "سوادکوه", province: "مازندران" },
  { name: "فریدونکنار", province: "مازندران" },
  { name: "قائم‌شهر", province: "مازندران" },
  { name: "کلاردشت", province: "مازندران" },
  { name: "گلوگاه", province: "مازندران" },
  { name: "محمودآباد", province: "مازندران" },
  { name: "نکا", province: "مازندران" },
  { name: "نور", province: "مازندران" },
  { name: "نوشهر", province: "مازندران" },

  // مرکزی
  { name: "آشتیان", province: "مرکزی" },
  { name: "تفرش", province: "مرکزی" },
  { name: "خمین", province: "مرکزی" },
  { name: "خنداب", province: "مرکزی" },
  { name: "دلیجان", province: "مرکزی" },
  { name: "ساوه", province: "مرکزی" },
  { name: "شازند", province: "مرکزی" },
  { name: "فرمهین", province: "مرکزی" },
  { name: "کمیجان", province: "مرکزی" },
  { name: "محلات", province: "مرکزی" },
  { name: "مأمونیه", province: "مرکزی" },

  // هرمزگان
  { name: "ابوموسی", province: "هرمزگان" },
  { name: "بستک", province: "هرمزگان" },
  { name: "بندر جاسک", province: "هرمزگان" },
  { name: "بندر خمیر", province: "هرمزگان" },
  { name: "بندر لنگه", province: "هرمزگان" },
  { name: "پارسیان", province: "هرمزگان" },
  { name: "حاجی‌آباد", province: "هرمزگان" },
  { name: "دهبارز", province: "هرمزگان" },
  { name: "سیریک", province: "هرمزگان" },
  { name: "قشم", province: "هرمزگان" },
  { name: "کیش", province: "هرمزگان" },
  { name: "میناب", province: "هرمزگان" },

  // همدان
  { name: "اسدآباد", province: "همدان" },
  { name: "بهار", province: "همدان" },
  { name: "تویسرکان", province: "همدان" },
  { name: "رزن", province: "همدان" },
  { name: "فامنین", province: "همدان" },
  { name: "کبودرآهنگ", province: "همدان" },
  { name: "ملایر", province: "همدان" },
  { name: "نهاوند", province: "همدان" },

  // یزد
  { name: "ابرکوه", province: "یزد" },
  { name: "اردکان", province: "یزد" },
  { name: "اشکذر", province: "یزد" },
  { name: "بافق", province: "یزد" },
  { name: "بهاباد", province: "یزد" },
  { name: "تفت", province: "یزد" },
  { name: "مهریز", province: "یزد" },
  { name: "میبد", province: "یزد" },
  { name: "هرات", province: "یزد" },
];

const sortedOtherCities = [...OTHER_CITIES].sort((a, b) => a.name.localeCompare(b.name, "fa-IR"));

export const IRAN_CITIES: readonly IranCity[] = [...PRIORITY_CITIES, ...sortedOtherCities];

/**
 * Normalizes Persian/Arabic characters, diacritics, ZWNJ, and whitespace
 * so users find cities regardless of keyboard layout or spacing.
 */
export function normalizePersianSearch(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\u064A\u0649\u06D2]/g, "ی")
    .replace(/\u0643/g, "ک")
    .replace(/\u0629/g, "ه")
    .replace(/[\u0622\u0623\u0625]/g, "ا")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/\u200C+/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Matches a city against a search query by city name or province name,
 * tolerating space/ZWNJ differences (e.g. "بندرعباس" vs "بندر عباس").
 */
export function matchesIranCity(city: IranCity, query: string): boolean {
  const normalizedQuery = normalizePersianSearch(query);
  if (!normalizedQuery) return true;

  const compactQuery = normalizedQuery.replace(/\s+/g, "");
  const nameNorm = normalizePersianSearch(city.name);
  const provinceNorm = normalizePersianSearch(city.province);

  return (
    nameNorm.includes(normalizedQuery) ||
    nameNorm.replace(/\s+/g, "").includes(compactQuery) ||
    provinceNorm.includes(normalizedQuery) ||
    provinceNorm.replace(/\s+/g, "").includes(compactQuery)
  );
}
