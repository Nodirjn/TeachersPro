/** Texts of the public /start page, in the five interface languages. */
import type { Language } from '@/i18n'

export type Audience = 'tutor' | 'center' | 'university'

export interface Feature {
  icon: string
  title: string
  text: string
  soon?: boolean
}

export interface StartText {
  nav: { login: string; start: string }
  hero: { badge: string; title: string; text: string; cta: string; demo: string; trial: string }
  who: { title: string; sub: string; pick: string }
  audiences: Record<Audience, { icon: string; title: string; text: string; features: Feature[] }>
  how: { title: string; steps: { icon: string; title: string; text: string }[] }
  langs: { title: string; text: string }
  price: {
    title: string
    setup: string
    setupText: string
    platform: string
    platformText: string
    ai: string
    aiText: string
    month: string
    once: string
    note: string
  }
  form: {
    title: string
    sub: string
    audience: string
    name: string
    school: string
    contact: string
    students: string
    target: string
    ui: string
    telegram: string
    devId: string
    submit: string
    done: string
    errors: Record<string, string>
  }
  soon: string
}

const uz: StartText = {
  nav: { login: 'Kirish', start: 'Bepul boshlash' },
  hero: {
    badge: 'Telegram Mini App · istalgan til',
    title: 'O‘z o‘quv ilovangiz — Telegram ichida, 10 daqiqada',
    text: 'Kurslar, so‘z o‘yinlari, marafonlar, reyting va AI speaking. O‘z nomingiz, ranglaringiz va botingiz bilan. Dasturchi kerak emas.',
    cta: 'Bepul boshlash',
    demo: 'Imkoniyatlarni ko‘rish',
    trial: '14 kun bepul · karta talab qilinmaydi',
  },
  who: {
    title: 'Kim uchun?',
    sub: 'O‘zingizga mosini tanlang — imkoniyatlarni batafsil ko‘rsatamiz.',
    pick: 'Shu men uchun',
  },
  audiences: {
    tutor: {
      icon: '🧑‍🏫',
      title: 'Xususiy ustozlar',
      text: 'O‘z o‘quvchilaringiz uchun brendli ilova.',
      features: [
        {
          icon: '📱',
          title: 'O‘z ilovangiz',
          text: 'Nomingiz, logotipingiz, ranglaringiz va Telegram botingiz.',
        },
        {
          icon: '🧱',
          title: 'Bo‘lim quruvchi',
          text: 'Excel yuklang — so‘z yo‘li, unit o‘yinlari, fe’l shakllari tayyor. Istalgan tilda.',
        },
        {
          icon: '🎮',
          title: '5 xil o‘yin va Battle',
          text: 'Flashcards, test, juftlash, yozish va sinfdosh bilan 1 ga 1 bellashuv.',
        },
        {
          icon: '🏃',
          title: 'Marafonlar',
          text: 'Kunlik vazifa, ketma-ket kunlar, ball poygasi yoki bo‘limni tugatish.',
        },
        {
          icon: '🗣️',
          title: 'AI speaking',
          text: 'O‘quvchi ovoz yuboradi, AI baholaydi (ixtiyoriy qo‘shimcha).',
        },
        {
          icon: '📊',
          title: 'Natijalar',
          text: 'Har bir o‘quvchining progressi, xatolari va reytingi.',
        },
      ],
    },
    center: {
      icon: '🏫',
      title: 'O‘quv markazlari',
      text: 'Bir nechta ustoz, guruhlar va kurslar bitta joyda.',
      features: [
        {
          icon: '👥',
          title: 'Ustozlar va yordamchilar',
          text: 'Bir nechta admin, har biri o‘z ishini ko‘radi.',
        },
        {
          icon: '🗂️',
          title: 'Guruhlar va so‘rovlar',
          text: 'O‘quvchi guruhini tanlab so‘rov yuboradi, siz tasdiqlaysiz.',
        },
        {
          icon: '📚',
          title: 'Kurslar',
          text: 'Unit, dars, video va mashqlar; kursga materiallar biriktiriladi.',
        },
        {
          icon: '📣',
          title: 'E’lonlar va eslatmalar',
          text: 'Bot orqali hammaga yoki bitta guruhga xabar.',
        },
        {
          icon: '🏆',
          title: 'Reyting va marafonlar',
          text: 'Markaz bo‘yicha raqobat — o‘quvchilar har kuni qaytadi.',
        },
        {
          icon: '🌐',
          title: '5 tilda interfeys',
          text: 'O‘zbek, rus, ingliz, koreys, turk — o‘quvchi o‘zi tanlaydi.',
        },
        {
          icon: '📈',
          title: 'Umumiy ko‘rinish',
          text: 'Faol o‘quvchilar, tekshirilishi kerak bo‘lgan ishlar, jurnal.',
        },
      ],
    },
    university: {
      icon: '🎓',
      title: 'Universitet va akademik',
      text: 'Kafedra, PhD tayyorlov va til markazlari uchun.',
      features: [
        {
          icon: '🏛️',
          title: 'Kafedra kurslari',
          text: 'Faqat kursga yozilganlar ko‘radigan materiallar.',
        },
        {
          icon: '📝',
          title: 'Grammatika to‘plamlari',
          text: 'Javoblar serverda tekshiriladi; kitobni JSON bilan import qilish.',
        },
        {
          icon: '📖',
          title: 'Reading va resurslar',
          text: 'Matnlar, kutubxona, havolalar, PDF va audio.',
        },
        { icon: '🧾', title: 'Jurnal', text: 'Har bir talaba bo‘yicha natijalar bir jadvalda.' },
        {
          icon: '🧩',
          title: 'H5P, Quizlet, Wordwall',
          text: 'Mavjud mashqlaringizni ilova ichida oching.',
        },
        {
          icon: '🔒',
          title: 'Ma’lumotlar ajratilgan',
          text: 'Har bir tashkilotning ma’lumoti faqat o‘zida.',
        },
        {
          icon: '🔗',
          title: 'LTI va SSO',
          text: 'Moodle va universitet hisobi orqali kirish.',
          soon: true,
        },
      ],
    },
  },
  how: {
    title: 'Qanday ishlaydi',
    steps: [
      { icon: '✍️', title: 'Ro‘yxatdan o‘ting', text: 'Telegram orqali, 1 daqiqa.' },
      { icon: '🎨', title: 'Sozlang', text: 'Nom, rang, tillar va kerakli bo‘limlar.' },
      { icon: '📥', title: 'Kontent qo‘shing', text: 'Excel yuklang yoki shablondan boshlang.' },
      {
        icon: '🚀',
        title: 'O‘quvchilarni taklif qiling',
        text: 'Botingiz havolasini yuboring — tamom.',
      },
    ],
  },
  langs: { title: 'Istalgan tilni o‘rgating', text: 'So‘zlar shu tilda talaffuz qilinadi.' },
  price: {
    title: 'Narxlar',
    setup: 'Ishga tushirish',
    setupText: 'Bir marta · 1 oy platforma kiradi',
    platform: 'Platforma',
    platformText: 'Server, bot, barcha bo‘limlar',
    ai: 'AI speaking',
    aiText: 'Ixtiyoriy · alohida yoqiladi',
    month: '/oy',
    once: 'bir marta',
    note: '6 oy oldindan −10%, 12 oy −20%. To‘lanmasa 5 kun kutiladi, keyin ilova to‘xtaydi.',
  },
  form: {
    title: 'Bepul boshlash',
    sub: 'Maktabingiz darhol ochiladi — 14 kun bepul.',
    audience: 'Siz kimsiz?',
    name: 'Ismingiz',
    school: 'Maktab / markaz / kafedra nomi',
    contact: 'Telefon yoki @username',
    students: 'Taxminan nechta o‘quvchi',
    target: 'Qaysi tilni o‘rgatasiz',
    ui: 'O‘quvchilar ilovasi tillari',
    telegram: 'Telegram orqali tasdiqlang',
    devId: 'Telegram ID (faqat sinov rejimida)',
    submit: 'Maktabni ochish',
    done: 'Tayyor! Admin panelga o‘tyapmiz…',
    errors: {
      telegram_required: 'Avval Telegram orqali tasdiqlang.',
      too_many_signups: 'Juda ko‘p urinish. Birozdan keyin qayta urinib ko‘ring.',
      already: 'Sizda allaqachon maktab bor — “Kirish” orqali kiring.',
      generic: 'Xatolik. Maydonlarni tekshirib qayta urinib ko‘ring.',
    },
  },
  soon: 'tez orada',
}

const en: StartText = {
  nav: { login: 'Sign in', start: 'Start free' },
  hero: {
    badge: 'Telegram Mini App · any language',
    title: 'Your own learning app — inside Telegram, in 10 minutes',
    text: 'Courses, word games, marathons, leaderboards and AI speaking. Your name, your colours, your bot. No developers needed.',
    cta: 'Start free',
    demo: 'See what it does',
    trial: '14 days free · no card needed',
  },
  who: {
    title: 'Who is it for?',
    sub: 'Pick yours — we’ll show what you get in detail.',
    pick: 'This is me',
  },
  audiences: {
    tutor: {
      icon: '🧑‍🏫',
      title: 'Private tutors',
      text: 'A branded app for your own students.',
      features: [
        { icon: '📱', title: 'Your own app', text: 'Your name, logo, colours and Telegram bot.' },
        {
          icon: '🧱',
          title: 'Section builder',
          text: 'Upload Excel — a word path, unit games, verb forms. Any language.',
        },
        {
          icon: '🎮',
          title: '5 games and Battle',
          text: 'Flashcards, quiz, match, spelling and 1-vs-1 duels with classmates.',
        },
        {
          icon: '🏃',
          title: 'Marathons',
          text: 'Daily tasks, days in a row, points races or finishing a section.',
        },
        {
          icon: '🗣️',
          title: 'AI speaking',
          text: 'Students send voice, AI gives feedback (optional add-on).',
        },
        { icon: '📊', title: 'Results', text: 'Every student’s progress, mistakes and rank.' },
      ],
    },
    center: {
      icon: '🏫',
      title: 'Learning centres',
      text: 'Many teachers, groups and courses in one place.',
      features: [
        {
          icon: '👥',
          title: 'Teachers and assistants',
          text: 'Several admins, each sees their work.',
        },
        {
          icon: '🗂️',
          title: 'Groups and requests',
          text: 'Students pick their group and ask to join; you approve.',
        },
        {
          icon: '📚',
          title: 'Courses',
          text: 'Units, lessons, video and practice; attach materials to a course.',
        },
        {
          icon: '📣',
          title: 'Announcements and reminders',
          text: 'Message everyone or one group through the bot.',
        },
        {
          icon: '🏆',
          title: 'Leaderboards and marathons',
          text: 'Centre-wide competition that brings students back daily.',
        },
        {
          icon: '🌐',
          title: 'Interface in 5 languages',
          text: 'Uzbek, Russian, English, Korean, Turkish — students choose.',
        },
        { icon: '📈', title: 'Overview', text: 'Active students, work to check, gradebook.' },
      ],
    },
    university: {
      icon: '🎓',
      title: 'Universities and academia',
      text: 'For departments, PhD preparation and language centres.',
      features: [
        {
          icon: '🏛️',
          title: 'Department courses',
          text: 'Materials only enrolled students can open.',
        },
        {
          icon: '📝',
          title: 'Grammar sets',
          text: 'Answers checked on the server; import a whole book as JSON.',
        },
        {
          icon: '📖',
          title: 'Reading and resources',
          text: 'Texts, a library, links, PDFs and audio.',
        },
        { icon: '🧾', title: 'Gradebook', text: 'Every student’s results in one table.' },
        {
          icon: '🧩',
          title: 'H5P, Quizlet, Wordwall',
          text: 'Open the activities you already have inside the app.',
        },
        { icon: '🔒', title: 'Separate data', text: 'Each organisation’s data stays its own.' },
        {
          icon: '🔗',
          title: 'LTI and SSO',
          text: 'Sign in through Moodle and university accounts.',
          soon: true,
        },
      ],
    },
  },
  how: {
    title: 'How it works',
    steps: [
      { icon: '✍️', title: 'Sign up', text: 'With Telegram, in a minute.' },
      { icon: '🎨', title: 'Set it up', text: 'Name, colours, languages and sections.' },
      { icon: '📥', title: 'Add content', text: 'Upload Excel or start from a template.' },
      { icon: '🚀', title: 'Invite students', text: 'Send your bot’s link — done.' },
    ],
  },
  langs: { title: 'Teach any language', text: 'Words are pronounced in that language.' },
  price: {
    title: 'Pricing',
    setup: 'Launch',
    setupText: 'Once · includes 1 month of platform',
    platform: 'Platform',
    platformText: 'Server, bot, every section',
    ai: 'AI speaking',
    aiText: 'Optional · switched on separately',
    month: '/mo',
    once: 'once',
    note: '6 months ahead −10%, 12 months −20%. If unpaid, 5 days of grace, then the app pauses.',
  },
  form: {
    title: 'Start free',
    sub: 'Your school opens right away — 14 days free.',
    audience: 'Who are you?',
    name: 'Your name',
    school: 'School / centre / department name',
    contact: 'Phone or @username',
    students: 'About how many students',
    target: 'Which language do you teach',
    ui: 'Languages of the student app',
    telegram: 'Confirm with Telegram',
    devId: 'Telegram ID (test mode only)',
    submit: 'Open my school',
    done: 'Done! Opening the admin panel…',
    errors: {
      telegram_required: 'Confirm with Telegram first.',
      too_many_signups: 'Too many attempts. Try again a bit later.',
      already: 'You already have a school — use “Sign in”.',
      generic: 'Something went wrong. Check the fields and try again.',
    },
  },
  soon: 'soon',
}

const ru: StartText = {
  nav: { login: 'Войти', start: 'Начать бесплатно' },
  hero: {
    badge: 'Telegram Mini App · любой язык',
    title: 'Своё учебное приложение — в Telegram, за 10 минут',
    text: 'Курсы, игры со словами, марафоны, рейтинг и AI speaking. Ваше имя, цвета и бот. Без программистов.',
    cta: 'Начать бесплатно',
    demo: 'Посмотреть возможности',
    trial: '14 дней бесплатно · без карты',
  },
  who: {
    title: 'Для кого?',
    sub: 'Выберите своё — покажем возможности подробно.',
    pick: 'Это про меня',
  },
  audiences: {
    tutor: {
      icon: '🧑‍🏫',
      title: 'Частные преподаватели',
      text: 'Приложение с вашим брендом для ваших учеников.',
      features: [
        { icon: '📱', title: 'Своё приложение', text: 'Ваше имя, логотип, цвета и Telegram-бот.' },
        {
          icon: '🧱',
          title: 'Конструктор разделов',
          text: 'Загрузите Excel — путь слов, игры по юнитам, формы глаголов. Любой язык.',
        },
        {
          icon: '🎮',
          title: '5 игр и Battle',
          text: 'Карточки, тест, пары, написание и дуэли 1 на 1.',
        },
        {
          icon: '🏃',
          title: 'Марафоны',
          text: 'Ежедневные задания, дни подряд, гонка баллов или прохождение раздела.',
        },
        {
          icon: '🗣️',
          title: 'AI speaking',
          text: 'Ученик присылает голос, AI оценивает (доп. опция).',
        },
        { icon: '📊', title: 'Результаты', text: 'Прогресс, ошибки и место каждого ученика.' },
      ],
    },
    center: {
      icon: '🏫',
      title: 'Учебные центры',
      text: 'Преподаватели, группы и курсы в одном месте.',
      features: [
        {
          icon: '👥',
          title: 'Преподаватели и ассистенты',
          text: 'Несколько админов, каждый видит своё.',
        },
        {
          icon: '🗂️',
          title: 'Группы и заявки',
          text: 'Ученик выбирает группу и подаёт заявку, вы подтверждаете.',
        },
        {
          icon: '📚',
          title: 'Курсы',
          text: 'Юниты, уроки, видео и практика; материалы привязываются к курсу.',
        },
        {
          icon: '📣',
          title: 'Объявления и напоминания',
          text: 'Сообщение всем или одной группе через бота.',
        },
        {
          icon: '🏆',
          title: 'Рейтинг и марафоны',
          text: 'Соревнование по центру — ученики возвращаются каждый день.',
        },
        {
          icon: '🌐',
          title: 'Интерфейс на 5 языках',
          text: 'Узбекский, русский, английский, корейский, турецкий.',
        },
        { icon: '📈', title: 'Обзор', text: 'Активные ученики, работы на проверку, журнал.' },
      ],
    },
    university: {
      icon: '🎓',
      title: 'Университеты и академия',
      text: 'Для кафедр, подготовки к PhD и языковых центров.',
      features: [
        { icon: '🏛️', title: 'Курсы кафедры', text: 'Материалы видят только записанные студенты.' },
        {
          icon: '📝',
          title: 'Наборы по грамматике',
          text: 'Проверка на сервере; импорт целой книги в JSON.',
        },
        {
          icon: '📖',
          title: 'Reading и ресурсы',
          text: 'Тексты, библиотека, ссылки, PDF и аудио.',
        },
        { icon: '🧾', title: 'Журнал', text: 'Результаты каждого студента в одной таблице.' },
        {
          icon: '🧩',
          title: 'H5P, Quizlet, Wordwall',
          text: 'Ваши готовые задания внутри приложения.',
        },
        { icon: '🔒', title: 'Раздельные данные', text: 'Данные каждой организации — только её.' },
        {
          icon: '🔗',
          title: 'LTI и SSO',
          text: 'Вход через Moodle и университетский аккаунт.',
          soon: true,
        },
      ],
    },
  },
  how: {
    title: 'Как это работает',
    steps: [
      { icon: '✍️', title: 'Регистрация', text: 'Через Telegram, за минуту.' },
      { icon: '🎨', title: 'Настройка', text: 'Название, цвета, языки и разделы.' },
      { icon: '📥', title: 'Контент', text: 'Загрузите Excel или начните с шаблона.' },
      { icon: '🚀', title: 'Пригласите учеников', text: 'Отправьте ссылку на бота — готово.' },
    ],
  },
  langs: { title: 'Учите любому языку', text: 'Слова озвучиваются на этом языке.' },
  price: {
    title: 'Цены',
    setup: 'Запуск',
    setupText: 'Один раз · включает 1 месяц платформы',
    platform: 'Платформа',
    platformText: 'Сервер, бот, все разделы',
    ai: 'AI speaking',
    aiText: 'По желанию · включается отдельно',
    month: '/мес',
    once: 'разово',
    note: 'За 6 месяцев −10%, за 12 месяцев −20%. При неоплате 5 дней отсрочки, затем приложение приостанавливается.',
  },
  form: {
    title: 'Начать бесплатно',
    sub: 'Школа откроется сразу — 14 дней бесплатно.',
    audience: 'Кто вы?',
    name: 'Ваше имя',
    school: 'Название школы / центра / кафедры',
    contact: 'Телефон или @username',
    students: 'Примерно сколько учеников',
    target: 'Какой язык вы преподаёте',
    ui: 'Языки приложения для учеников',
    telegram: 'Подтвердите через Telegram',
    devId: 'Telegram ID (только тестовый режим)',
    submit: 'Открыть школу',
    done: 'Готово! Открываем админ-панель…',
    errors: {
      telegram_required: 'Сначала подтвердите через Telegram.',
      too_many_signups: 'Слишком много попыток. Попробуйте позже.',
      already: 'У вас уже есть школа — нажмите «Войти».',
      generic: 'Ошибка. Проверьте поля и попробуйте снова.',
    },
  },
  soon: 'скоро',
}

const ko: StartText = {
  nav: { login: '로그인', start: '무료로 시작' },
  hero: {
    badge: '텔레그램 미니 앱 · 모든 언어',
    title: '나만의 학습 앱 — 텔레그램 안에서, 10분 만에',
    text: '강좌, 단어 게임, 마라톤, 순위, AI 말하기. 내 이름, 내 색상, 내 봇으로. 개발자가 필요 없어요.',
    cta: '무료로 시작',
    demo: '기능 보기',
    trial: '14일 무료 · 카드 필요 없음',
  },
  who: {
    title: '누구를 위한 건가요?',
    sub: '해당하는 것을 고르면 자세히 보여드려요.',
    pick: '바로 저예요',
  },
  audiences: {
    tutor: {
      icon: '🧑‍🏫',
      title: '개인 강사',
      text: '내 학생들을 위한 브랜드 앱.',
      features: [
        { icon: '📱', title: '나만의 앱', text: '이름, 로고, 색상, 텔레그램 봇.' },
        {
          icon: '🧱',
          title: '섹션 만들기',
          text: 'Excel 업로드 — 단어 길, 단원 게임, 동사 활용. 모든 언어.',
        },
        {
          icon: '🎮',
          title: '5가지 게임과 Battle',
          text: '플래시카드, 퀴즈, 짝 맞추기, 받아쓰기, 1:1 대결.',
        },
        { icon: '🏃', title: '마라톤', text: '매일 과제, 연속 학습, 포인트 레이스, 섹션 완주.' },
        { icon: '🗣️', title: 'AI 말하기', text: '학생이 음성을 보내면 AI가 피드백 (선택).' },
        { icon: '📊', title: '결과', text: '학생별 진도, 오답, 순위.' },
      ],
    },
    center: {
      icon: '🏫',
      title: '학원',
      text: '여러 강사, 반, 강좌를 한곳에서.',
      features: [
        { icon: '👥', title: '강사와 조교', text: '여러 관리자, 각자 자기 업무를 봅니다.' },
        { icon: '🗂️', title: '반과 신청', text: '학생이 반을 골라 신청하고 승인합니다.' },
        { icon: '📚', title: '강좌', text: '단원, 수업, 영상, 연습; 강좌에 자료 연결.' },
        { icon: '📣', title: '공지와 알림', text: '봇으로 전체 또는 한 반에 메시지.' },
        { icon: '🏆', title: '순위와 마라톤', text: '학원 전체 경쟁으로 매일 돌아오게.' },
        {
          icon: '🌐',
          title: '5개 언어 인터페이스',
          text: '우즈벡어, 러시아어, 영어, 한국어, 터키어.',
        },
        { icon: '📈', title: '한눈에 보기', text: '활동 학생, 확인할 과제, 성적부.' },
      ],
    },
    university: {
      icon: '🎓',
      title: '대학교와 연구기관',
      text: '학과, 박사 과정 준비, 언어 센터를 위해.',
      features: [
        { icon: '🏛️', title: '학과 강좌', text: '수강생만 여는 자료.' },
        { icon: '📝', title: '문법 세트', text: '서버에서 채점; 교재 전체를 JSON으로 가져오기.' },
        { icon: '📖', title: '읽기와 자료', text: '텍스트, 도서관, 링크, PDF, 오디오.' },
        { icon: '🧾', title: '성적부', text: '학생별 결과를 한 표에.' },
        { icon: '🧩', title: 'H5P, Quizlet, Wordwall', text: '기존 활동을 앱 안에서 열기.' },
        { icon: '🔒', title: '분리된 데이터', text: '기관마다 데이터는 따로.' },
        { icon: '🔗', title: 'LTI와 SSO', text: 'Moodle과 대학 계정으로 로그인.', soon: true },
      ],
    },
  },
  how: {
    title: '이렇게 작동해요',
    steps: [
      { icon: '✍️', title: '가입', text: '텔레그램으로 1분.' },
      { icon: '🎨', title: '설정', text: '이름, 색상, 언어, 섹션.' },
      { icon: '📥', title: '내용 추가', text: 'Excel 업로드 또는 템플릿.' },
      { icon: '🚀', title: '학생 초대', text: '봇 링크를 보내면 끝.' },
    ],
  },
  langs: { title: '어떤 언어든 가르치세요', text: '단어는 그 언어로 발음됩니다.' },
  price: {
    title: '가격',
    setup: '시작 비용',
    setupText: '한 번 · 플랫폼 1개월 포함',
    platform: '플랫폼',
    platformText: '서버, 봇, 모든 섹션',
    ai: 'AI 말하기',
    aiText: '선택 · 따로 켭니다',
    month: '/월',
    once: '1회',
    note: '6개월 선결제 −10%, 12개월 −20%. 미납 시 5일 유예 후 앱이 일시 중지됩니다.',
  },
  form: {
    title: '무료로 시작',
    sub: '학교가 바로 열립니다 — 14일 무료.',
    audience: '어떤 분이세요?',
    name: '이름',
    school: '학교 / 학원 / 학과 이름',
    contact: '전화번호 또는 @username',
    students: '학생 수 (대략)',
    target: '가르치는 언어',
    ui: '학생 앱 언어',
    telegram: '텔레그램으로 확인',
    devId: '텔레그램 ID (테스트 모드 전용)',
    submit: '학교 열기',
    done: '완료! 관리자 패널로 이동합니다…',
    errors: {
      telegram_required: '먼저 텔레그램으로 확인하세요.',
      too_many_signups: '시도가 너무 많아요. 잠시 후 다시 해 주세요.',
      already: '이미 학교가 있어요 — “로그인”을 누르세요.',
      generic: '오류가 났어요. 입력을 확인하고 다시 시도하세요.',
    },
  },
  soon: '곧 출시',
}

const tr: StartText = {
  nav: { login: 'Giriş', start: 'Ücretsiz başla' },
  hero: {
    badge: 'Telegram Mini App · her dil',
    title: 'Kendi eğitim uygulamanız — Telegram içinde, 10 dakikada',
    text: 'Kurslar, kelime oyunları, maratonlar, sıralama ve AI konuşma. Sizin adınız, renkleriniz ve botunuz. Yazılımcı gerekmez.',
    cta: 'Ücretsiz başla',
    demo: 'Neler yapabildiğini gör',
    trial: '14 gün ücretsiz · kart gerekmez',
  },
  who: { title: 'Kimler için?', sub: 'Size uyanı seçin — ayrıntılı gösterelim.', pick: 'Bu benim' },
  audiences: {
    tutor: {
      icon: '🧑‍🏫',
      title: 'Özel öğretmenler',
      text: 'Kendi öğrencileriniz için markalı uygulama.',
      features: [
        {
          icon: '📱',
          title: 'Kendi uygulamanız',
          text: 'Adınız, logonuz, renkleriniz ve Telegram botunuz.',
        },
        {
          icon: '🧱',
          title: 'Bölüm oluşturucu',
          text: 'Excel yükleyin — kelime yolu, ünite oyunları, fiil çekimleri. Her dilde.',
        },
        {
          icon: '🎮',
          title: '5 oyun ve Battle',
          text: 'Kartlar, test, eşleştirme, yazma ve 1’e 1 düello.',
        },
        {
          icon: '🏃',
          title: 'Maratonlar',
          text: 'Günlük görev, art arda gün, puan yarışı veya bölüm bitirme.',
        },
        {
          icon: '🗣️',
          title: 'AI konuşma',
          text: 'Öğrenci ses gönderir, AI değerlendirir (isteğe bağlı).',
        },
        { icon: '📊', title: 'Sonuçlar', text: 'Her öğrencinin ilerlemesi, hataları ve sırası.' },
      ],
    },
    center: {
      icon: '🏫',
      title: 'Kurs merkezleri',
      text: 'Öğretmenler, gruplar ve kurslar tek yerde.',
      features: [
        {
          icon: '👥',
          title: 'Öğretmenler ve asistanlar',
          text: 'Birden çok yönetici, herkes kendi işini görür.',
        },
        {
          icon: '🗂️',
          title: 'Gruplar ve başvurular',
          text: 'Öğrenci grubunu seçip başvurur, siz onaylarsınız.',
        },
        {
          icon: '📚',
          title: 'Kurslar',
          text: 'Üniteler, dersler, video ve alıştırma; kursa materyal bağlama.',
        },
        {
          icon: '📣',
          title: 'Duyurular ve hatırlatmalar',
          text: 'Bot ile herkese veya bir gruba mesaj.',
        },
        {
          icon: '🏆',
          title: 'Sıralama ve maratonlar',
          text: 'Merkez çapında yarış, öğrenciler her gün döner.',
        },
        { icon: '🌐', title: '5 dilde arayüz', text: 'Özbekçe, Rusça, İngilizce, Korece, Türkçe.' },
        {
          icon: '📈',
          title: 'Genel bakış',
          text: 'Aktif öğrenciler, kontrol edilecek işler, not defteri.',
        },
      ],
    },
    university: {
      icon: '🎓',
      title: 'Üniversite ve akademi',
      text: 'Bölümler, doktora hazırlığı ve dil merkezleri için.',
      features: [
        {
          icon: '🏛️',
          title: 'Bölüm dersleri',
          text: 'Yalnızca kayıtlı öğrencilerin açtığı materyaller.',
        },
        {
          icon: '📝',
          title: 'Dilbilgisi setleri',
          text: 'Cevaplar sunucuda kontrol edilir; kitabı JSON ile içe aktarın.',
        },
        {
          icon: '📖',
          title: 'Okuma ve kaynaklar',
          text: 'Metinler, kütüphane, bağlantılar, PDF ve ses.',
        },
        { icon: '🧾', title: 'Not defteri', text: 'Her öğrencinin sonuçları tek tabloda.' },
        {
          icon: '🧩',
          title: 'H5P, Quizlet, Wordwall',
          text: 'Mevcut etkinliklerinizi uygulama içinde açın.',
        },
        { icon: '🔒', title: 'Ayrı veriler', text: 'Her kurumun verisi yalnızca kendisinde.' },
        {
          icon: '🔗',
          title: 'LTI ve SSO',
          text: 'Moodle ve üniversite hesabıyla giriş.',
          soon: true,
        },
      ],
    },
  },
  how: {
    title: 'Nasıl çalışır',
    steps: [
      { icon: '✍️', title: 'Kaydolun', text: 'Telegram ile, bir dakikada.' },
      { icon: '🎨', title: 'Ayarlayın', text: 'Ad, renkler, diller ve bölümler.' },
      { icon: '📥', title: 'İçerik ekleyin', text: 'Excel yükleyin veya şablonla başlayın.' },
      {
        icon: '🚀',
        title: 'Öğrencileri davet edin',
        text: 'Botunuzun bağlantısını gönderin — bitti.',
      },
    ],
  },
  langs: { title: 'Her dili öğretin', text: 'Kelimeler o dilde seslendirilir.' },
  price: {
    title: 'Fiyatlar',
    setup: 'Kurulum',
    setupText: 'Bir kez · 1 ay platform dahil',
    platform: 'Platform',
    platformText: 'Sunucu, bot, tüm bölümler',
    ai: 'AI konuşma',
    aiText: 'İsteğe bağlı · ayrıca açılır',
    month: '/ay',
    once: 'bir kez',
    note: '6 ay peşin −%10, 12 ay −%20. Ödenmezse 5 gün beklenir, sonra uygulama durur.',
  },
  form: {
    title: 'Ücretsiz başla',
    sub: 'Okulunuz hemen açılır — 14 gün ücretsiz.',
    audience: 'Siz kimsiniz?',
    name: 'Adınız',
    school: 'Okul / merkez / bölüm adı',
    contact: 'Telefon veya @kullanıcıadı',
    students: 'Yaklaşık öğrenci sayısı',
    target: 'Hangi dili öğretiyorsunuz',
    ui: 'Öğrenci uygulamasının dilleri',
    telegram: 'Telegram ile onaylayın',
    devId: 'Telegram ID (yalnızca test modu)',
    submit: 'Okulumu aç',
    done: 'Hazır! Yönetim paneli açılıyor…',
    errors: {
      telegram_required: 'Önce Telegram ile onaylayın.',
      too_many_signups: 'Çok fazla deneme. Biraz sonra tekrar deneyin.',
      already: 'Zaten bir okulunuz var — “Giriş”i kullanın.',
      generic: 'Bir hata oldu. Alanları kontrol edip tekrar deneyin.',
    },
  },
  soon: 'yakında',
}

export const START_TEXT: Record<Language, StartText> = { uz, en, ru, ko, tr }
