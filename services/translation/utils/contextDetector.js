// ─────────────────────────────────────────────
//   Detector — weighted keyword scoring
// ─────────────────────────────────────────────

const contextProfiles = {

  islamic_mughal: {
    keywords: [
      // weight 3 — highly specific, only in this context
      { word: 'allah', weight: 3 }, { word: 'mughal', weight: 3 },
      { word: 'jahangir', weight: 3 }, { word: 'akbar', weight: 3 },
      { word: 'firman', weight: 3 }, { word: 'mansabdar', weight: 3 },
      { word: 'durbar', weight: 3 }, { word: 'dargah', weight: 3 },
      { word: 'farman', weight: 3 }, { word: 'jagir', weight: 3 },
      { word: 'subah', weight: 3 }, { word: 'khutba', weight: 3 },
      { word: 'aurangzeb', weight: 3 }, { word: 'wazir', weight: 3 },
      // weight 2 — specific but appear in related contexts
      { word: 'quran', weight: 2 }, { word: 'mosque', weight: 2 },
      { word: 'sultan', weight: 2 }, { word: 'caliph', weight: 2 },
      { word: 'jihad', weight: 2 }, { word: 'ramadan', weight: 2 },
      { word: 'hajj', weight: 2 }, { word: 'sufi', weight: 2 },
      { word: 'dervish', weight: 2 }, { word: 'mausoleum', weight: 2 },
      { word: 'persian', weight: 2 }, { word: 'vizier', weight: 2 },
      { word: 'diwan', weight: 2 }, { word: 'amir', weight: 2 },
      // weight 1 — common but relevant
      { word: 'islam', weight: 1 }, { word: 'muslim', weight: 1 },
      { word: 'prophet', weight: 1 }, { word: 'muhammad', weight: 1 },
      { word: 'throne', weight: 1 }, { word: 'imperial', weight: 1 },
      { word: 'emperor', weight: 1 }, { word: 'reign', weight: 1 },
      { word: 'accession', weight: 1 }, { word: 'majesty', weight: 1 },
    ],
    corrections: {
      hi: {
        'ईश्वर': 'अल्लाह', 'भगवान': 'अल्लाह', 'परमेश्वर': 'अल्लाह',
        'प्रभु': 'खुदा', 'देवता': 'अल्लाह', 'पूजा': 'इबादत',
        'मंदिर': 'मस्जिद', 'पुजारी': 'मौलवी', 'राजा': 'बादशाह',
        'महाराज': 'शहंशाह', 'राजकुमार': 'शहज़ादा',
        'सेना': 'फ़ौज', 'सैनिक': 'सिपाही', 'मंत्री': 'वज़ीर',
      },
      ur: {
        'خدا': 'اللہ', 'بھگوان': 'اللہ', 'مندر': 'مسجد',
        'پجاری': 'مولوی', 'راجہ': 'بادشاہ', 'فوج': 'لشکر',
      },
      fr: {
        'dieu': 'Allah', 'roi': 'sultan', 'temple': 'mosquée',
        'prêtre': 'mollah',
      },
      ar: {
        'إله': 'الله', 'ملك': 'سلطان', 'معبد': 'مسجد', 'كاهن': 'مولى',
      },
      es: {
        'dios': 'Alá', 'rey': 'sultán', 'templo': 'mezquita',
        'sacerdote': 'mulá',
      },
      de: {
        'Gott': 'Allah', 'König': 'Sultan', 'Tempel': 'Moschee',
        'Priester': 'Mullah',
      },
      mr: {
        'देव': 'अल्लाह', 'राजा': 'बादशाह', 'मंदिर': 'मशीद',
      },
    },
  },

  hindu_epic: {
    keywords: [
      { word: 'mahabharata', weight: 3 }, { word: 'ramayana', weight: 3 },
      { word: 'pandava', weight: 3 }, { word: 'kaurava', weight: 3 },
      { word: 'arjuna', weight: 3 }, { word: 'krishna', weight: 3 },
      { word: 'brahmin', weight: 3 }, { word: 'kshatriya', weight: 3 },
      { word: 'upanishad', weight: 3 }, { word: 'yagna', weight: 3 },
      { word: 'ashram', weight: 3 }, { word: 'moksha', weight: 3 },
      { word: 'brahma', weight: 2 }, { word: 'vishnu', weight: 2 },
      { word: 'shiva', weight: 2 }, { word: 'rama', weight: 2 },
      { word: 'vedas', weight: 2 }, { word: 'dharma', weight: 2 },
      { word: 'karma', weight: 2 }, { word: 'avatar', weight: 2 },
      { word: 'mandir', weight: 2 }, { word: 'puja', weight: 2 },
      { word: 'temple', weight: 1 }, { word: 'guru', weight: 1 },
    ],
    corrections: {
      hi: {
        'अल्लाह': 'भगवान', 'खुदा': 'ईश्वर', 'मस्जिद': 'मंदिर',
        'नमाज़': 'पूजा', 'मौलवी': 'पुजारी', 'बादशाह': 'राजा',
      },
      fr: { 'Allah': 'Dieu', 'mosquée': 'temple', 'mollah': 'brahmane' },
      es: { 'Alá': 'Dios', 'mezquita': 'templo', 'mulá': 'brahmán' },
      de: { 'Allah': 'Gott', 'Moschee': 'Tempel', 'Mullah': 'Brahmane' },
      mr: { 'अल्लाह': 'देव', 'मशीद': 'मंदिर', 'मौलवी': 'पुजारी' },
      ta: { 'அல்லா': 'கடவுள்', 'மசூதி': 'கோவில்' },
      te: { 'అల్లాహ్': 'దేవుడు', 'మసీదు': 'దేవాలయం' },
    },
  },

  christian_western: {
    keywords: [
      { word: 'crucifixion', weight: 3 }, { word: 'resurrection', weight: 3 },
      { word: 'apostle', weight: 3 }, { word: 'cathedral', weight: 3 },
      { word: 'baptism', weight: 3 }, { word: 'testament', weight: 3 },
      { word: 'monastery', weight: 3 }, { word: 'pope', weight: 3 },
      { word: 'crusade', weight: 3 }, { word: 'covenant', weight: 3 },
      { word: 'jesus', weight: 2 }, { word: 'christ', weight: 2 },
      { word: 'gospel', weight: 2 }, { word: 'bishop', weight: 2 },
      { word: 'sermon', weight: 2 }, { word: 'scripture', weight: 2 },
      { word: 'trinity', weight: 2 }, { word: 'salvation', weight: 2 },
      { word: 'bible', weight: 1 }, { word: 'church', weight: 1 },
      { word: 'prayer', weight: 1 }, { word: 'heaven', weight: 1 },
      { word: 'sin', weight: 1 }, { word: 'priest', weight: 1 },
    ],
    corrections: {
      hi: {
        'अल्लाह': 'प्रभु', 'भगवान': 'प्रभु यीशु',
        'मस्जिद': 'चर्च', 'मौलवी': 'पादरी', 'नमाज़': 'प्रार्थना',
      },
      fr: { 'Allah': 'Dieu', 'mosquée': 'église', 'mollah': 'prêtre' },
      ar: { 'الله': 'الرب', 'مسجد': 'كنيسة', 'مولى': 'قسيس' },
      es: { 'Alá': 'Dios', 'mezquita': 'iglesia', 'mulá': 'sacerdote' },
      de: { 'Allah': 'Gott', 'Moschee': 'Kirche', 'Mullah': 'Priester' },
      mr: { 'अल्लाह': 'प्रभू', 'मशीद': 'चर्च', 'मौलवी': 'पाद्री' },
    },
  },

  // ── MYSTERY / THRILLER ──────────────────────
  mystery_thriller: {
    keywords: [
      // weight 3 — dead giveaways
      { word: 'detective', weight: 3 }, { word: 'murder', weight: 3 },
      { word: 'forensic', weight: 3 }, { word: 'alibi', weight: 3 },
      { word: 'interrogation', weight: 3 }, { word: 'homicide', weight: 3 },
      { word: 'blackmail', weight: 3 }, { word: 'assassin', weight: 3 },
      { word: 'heist', weight: 3 }, { word: 'smuggle', weight: 3 },
      { word: 'kidnap', weight: 3 }, { word: 'ransom', weight: 3 },
      // weight 2
      { word: 'suspect', weight: 2 }, { word: 'clue', weight: 2 },
      { word: 'investigation', weight: 2 }, { word: 'evidence', weight: 2 },
      { word: 'witness', weight: 2 }, { word: 'motive', weight: 2 },
      { word: 'corpse', weight: 2 }, { word: 'inspector', weight: 2 },
      { word: 'conspiracy', weight: 2 }, { word: 'poison', weight: 2 },
      { word: 'spy', weight: 2 }, { word: 'trap', weight: 2 },
      { word: 'thriller', weight: 2 }, { word: 'chase', weight: 2 },
      // weight 1
      { word: 'crime', weight: 1 }, { word: 'mysterious', weight: 1 },
      { word: 'hidden', weight: 1 }, { word: 'secret', weight: 1 },
      { word: 'danger', weight: 1 }, { word: 'threat', weight: 1 },
    ],
    corrections: {
      hi: {
        'हत्या': 'क़त्ल', 'जासूस': 'गुप्तचर', 'सबूत': 'साक्ष्य',
        'गवाह': 'साक्षी', 'अपराध': 'जुर्म', 'जांच': 'तफ़्तीश',
        'संदिग्ध': 'मुलज़िम', 'शव': 'लाश',
      },
      fr: {
        'meurtre': 'homicide', 'détective': 'inspecteur',
        'preuve': 'indice', 'témoin': 'témoin oculaire',
      },
      ar: {
        'جريمة': 'جريمة قتل', 'محقق': 'مفتش', 'دليل': 'قرينة',
      },
      es: {
        'asesinato': 'homicidio', 'detective': 'inspector',
        'prueba': 'evidencia',
      },
      de: {
        'Mord': 'Tötungsdelikt', 'Detektiv': 'Ermittler',
        'Beweis': 'Indiz',
      },
      ur: {
        'قتل': 'خون', 'جاسوس': 'تفتیشی', 'ثبوت': 'شواہد',
      },
    },
  },

  // ── PSYCHOLOGICAL THRILLER ──────────────────
  psychological_thriller: {
    keywords: [
      { word: 'psychologist', weight: 3 }, { word: 'therapist', weight: 3 },
      { word: 'manipulation', weight: 3 }, { word: 'obsession', weight: 3 },
      { word: 'paranoia', weight: 3 }, { word: 'delusion', weight: 3 },
      { word: 'gaslighting', weight: 3 }, { word: 'trauma', weight: 3 },
      { word: 'hallucination', weight: 3 }, { word: 'disorder', weight: 3 },
      { word: 'psychiatrist', weight: 3 }, { word: 'asylum', weight: 3 },
      { word: 'therapy', weight: 2 }, { word: 'mental', weight: 2 },
      { word: 'anxiety', weight: 2 }, { word: 'unstable', weight: 2 },
      { word: 'breakdown', weight: 2 }, { word: 'identity', weight: 2 },
      { word: 'subconscious', weight: 2 }, { word: 'repressed', weight: 2 },
      { word: 'unreliable', weight: 2 }, { word: 'twisted', weight: 2 },
      { word: 'mind', weight: 1 }, { word: 'fear', weight: 1 },
      { word: 'dark', weight: 1 }, { word: 'isolation', weight: 1 },
    ],
    corrections: {
      hi: {
        'मनोवैज्ञानिक': 'मनोचिकित्सक', 'डर': 'मनोभय',
        'भ्रम': 'मानसिक भ्रम', 'इलाज': 'मनोचिकित्सा',
        'अकेलापन': 'मानसिक एकाकीपन',
      },
      fr: {
        'peur': 'terreur psychologique', 'illusion': 'délire mental',
        'thérapie': 'psychothérapie',
      },
      es: {
        'miedo': 'terror psicológico', 'ilusión': 'delirio mental',
        'terapia': 'psicoterapia',
      },
      de: {
        'Angst': 'psychologische Angst', 'Illusion': 'mentale Täuschung',
      },
      ar: {
        'خوف': 'رهاب نفسي', 'وهم': 'هلوسة', 'علاج': 'علاج نفسي',
      },
      ur: {
        'خوف': 'ذہنی خوف', 'وہم': 'نفسیاتی وہم',
      },
    },
  },

  romance_love: {
    keywords: [
      { word: 'beloved', weight: 3 }, { word: 'soulmate', weight: 3 },
      { word: 'heartbreak', weight: 3 }, { word: 'darling', weight: 3 },
      { word: 'sweetheart', weight: 3 }, { word: 'romance', weight: 3 },
      { word: 'passion', weight: 2 }, { word: 'desire', weight: 2 },
      { word: 'embrace', weight: 2 }, { word: 'longing', weight: 2 },
      { word: 'affection', weight: 2 }, { word: 'devotion', weight: 2 },
      { word: 'jealousy', weight: 2 }, { word: 'attraction', weight: 2 },
      { word: 'intimate', weight: 2 }, { word: 'tenderness', weight: 2 },
      { word: 'kiss', weight: 1 }, { word: 'love', weight: 1 },
      { word: 'heart', weight: 1 }, { word: 'wedding', weight: 1 },
      { word: 'marriage', weight: 1 }, { word: 'feelings', weight: 1 },
    ],
    corrections: {
      hi: {
        'प्यार': 'मुहब्बत', 'दिल': 'दिल-ए-नादान',
        'चुंबन': 'बोसा', 'प्रिय': 'महबूब',
        'आलिंगन': 'आग़ोश', 'तड़प': 'बेक़रारी',
      },
      ur: {
        'محبت': 'عشق', 'دل': 'قلب', 'پیارا': 'محبوب',
      },
      fr: {
        'amour': 'passion amoureuse', 'baiser': 'étreinte',
        'chéri': 'bien-aimé',
      },
      ar: { 'حب': 'عشق', 'قبلة': 'لثمة', 'حبيب': 'معشوق' },
      es: { 'amor': 'pasión', 'beso': 'abrazo apasionado' },
      de: { 'Liebe': 'Leidenschaft', 'Kuss': 'zärtliche Umarmung' },
      mr: { 'प्रेम': 'मुहब्बत', 'मिठी': 'आलिंगन' },
      ta: { 'காதல்': 'அன்பு', 'முத்தம்': 'தழுவல்' },
      te: { 'ప్రేమ': 'అనురాగం', 'ముద్దు': 'ఆలింగనం' },
    },
  },

  fiction_adventure: {
    keywords: [
      { word: 'dragon', weight: 3 }, { word: 'dungeon', weight: 3 },
      { word: 'wizard', weight: 3 }, { word: 'prophecy', weight: 3 },
      { word: 'artifact', weight: 3 }, { word: 'portal', weight: 3 },
      { word: 'quest', weight: 2 }, { word: 'magic', weight: 2 },
      { word: 'legend', weight: 2 }, { word: 'villain', weight: 2 },
      { word: 'spell', weight: 2 }, { word: 'curse', weight: 2 },
      { word: 'treasure', weight: 2 }, { word: 'realm', weight: 2 },
      { word: 'warrior', weight: 2 }, { word: 'ancient', weight: 2 },
      { word: 'hero', weight: 1 }, { word: 'journey', weight: 1 },
      { word: 'adventure', weight: 1 }, { word: 'kingdom', weight: 1 },
      { word: 'fate', weight: 1 }, { word: 'destiny', weight: 1 },
    ],
    corrections: {
      hi: {
        'जादू': 'जादूगरी', 'राजा': 'महाराजाधिराज',
        'खज़ाना': 'गुप्त खज़ाना', 'योद्धा': 'वीर योद्धा',
      },
      fr: {
        'magie': 'enchantement', 'héros': 'vaillant héros',
        'malédiction': 'sort ancien',
      },
      ar: { 'سحر': 'سحر قديم', 'بطل': 'فارس', 'كنز': 'كنز مخفي' },
      es: { 'magia': 'encantamiento', 'maldición': 'hechizo antiguo' },
      de: { 'Magie': 'Zauberei', 'Fluch': 'uralter Zauber' },
      ur: { 'جادو': 'جادوگری', 'لعنت': 'بددعا' },
      mr: { 'जादू': 'मायावी शक्ती', 'राजा': 'सम्राट' },
    },
  },

  horror: {
    keywords: [
      { word: 'possessed', weight: 3 }, { word: 'specter', weight: 3 },
      { word: 'vampire', weight: 3 }, { word: 'werewolf', weight: 3 },
      { word: 'paranormal', weight: 3 }, { word: 'occult', weight: 3 },
      { word: 'ritual', weight: 3 }, { word: 'sacrifice', weight: 3 },
      { word: 'crypt', weight: 3 }, { word: 'graveyard', weight: 3 },
      { word: 'ghost', weight: 2 }, { word: 'haunted', weight: 2 },
      { word: 'demon', weight: 2 }, { word: 'supernatural', weight: 2 },
      { word: 'sinister', weight: 2 }, { word: 'monster', weight: 2 },
      { word: 'terror', weight: 1 }, { word: 'darkness', weight: 1 },
      { word: 'nightmare', weight: 1 }, { word: 'evil', weight: 1 },
      { word: 'shadow', weight: 1 }, { word: 'dread', weight: 1 },
    ],
    corrections: {
      hi: {
        'भूत': 'प्रेतात्मा', 'शैतान': 'दुष्टात्मा',
        'डर': 'भयावह दहशत', 'अंधेरा': 'घुप्प अंधेरा',
      },
      fr: { 'fantôme': 'spectre menaçant', 'démon': 'démon maléfique' },
      ar: { 'شبح': 'طيف مرعب', 'شيطان': 'إبليس' },
      es: { 'fantasma': 'espectro aterrador', 'demonio': 'demonio maligno' },
      de: { 'Geist': 'bedrohliches Gespenst', 'Dämon': 'böser Dämon' },
      ur: { 'بھوت': 'روح', 'شیطان': 'ابلیس' },
    },
  },

  biography: {
    keywords: [
      // Only very specific biography words — no generic ones
      { word: 'autobiography', weight: 3 }, { word: 'memoir', weight: 3 },
      { word: 'recollection', weight: 3 }, { word: 'reminisce', weight: 3 },
      { word: 'biographer', weight: 3 }, { word: 'obituary', weight: 3 },
      { word: 'tribute', weight: 3 }, { word: 'portrait', weight: 3 },
      { word: 'anecdote', weight: 2 }, { word: 'legacy', weight: 2 },
      { word: 'achievement', weight: 2 }, { word: 'diary', weight: 2 },
      { word: 'early life', weight: 2 }, { word: 'later years', weight: 2 },
      // removed: 'born', 'childhood', 'life', 'story', 'career',
      // 'journey', 'personal' — all too generic
    ],
    corrections: {
      hi: {
        'जीवनी': 'आत्मकथा', 'बचपन': 'बाल्यकाल',
        'सफलता': 'उपलब्धि', 'संघर्ष': 'जीवन-संग्राम',
      },
      fr: { 'vie': 'vie personnelle', 'succès': 'accomplissement' },
      es: { 'vida': 'trayectoria vital', 'éxito': 'logro personal' },
      de: { 'Leben': 'Lebensweg', 'Erfolg': 'Lebensleistung' },
      ur: { 'زندگی': 'حیات', 'کامیابی': 'کارنامہ' },
    },
  },

  military_warfare: {
    keywords: [
      { word: 'battalion', weight: 3 }, { word: 'regiment', weight: 3 },
      { word: 'artillery', weight: 3 }, { word: 'infantry', weight: 3 },
      { word: 'cavalry', weight: 3 }, { word: 'siege', weight: 3 },
      { word: 'garrison', weight: 3 }, { word: 'platoon', weight: 3 },
      { word: 'admiral', weight: 3 }, { word: 'guerrilla', weight: 3 },
      { word: 'battle', weight: 2 }, { word: 'cannon', weight: 2 },
      { word: 'fortress', weight: 2 }, { word: 'campaign', weight: 2 },
      { word: 'navy', weight: 2 }, { word: 'fleet', weight: 2 },
      { word: 'tactics', weight: 2 }, { word: 'combat', weight: 2 },
      { word: 'war', weight: 1 }, { word: 'army', weight: 1 },
      { word: 'soldier', weight: 1 }, { word: 'general', weight: 1 },
      { word: 'weapon', weight: 1 }, { word: 'victory', weight: 1 },
    ],
    corrections: {
      hi: {
        'समूह': 'टुकड़ी', 'नेता': 'कमांडर',
        'लड़ाई': 'युद्ध', 'जहाज़': 'युद्धपोत',
      },
      fr: { 'groupe': 'bataillon', 'chef': 'commandant' },
      ar: { 'مجموعة': 'كتيبة', 'زعيم': 'قائد' },
      es: { 'grupo': 'batallón', 'jefe': 'comandante' },
      de: { 'Gruppe': 'Bataillon', 'Chef': 'Kommandant' },
      ur: { 'گروہ': 'دستہ', 'لیڈر': 'کمانڈر' },
    },
  },

  historical_colonial: {
    keywords: [
      { word: 'viceroy', weight: 3 }, { word: 'annexation', weight: 3 },
      { word: 'colonialism', weight: 3 }, { word: 'protectorate', weight: 3 },
      { word: 'dominion', weight: 3 }, { word: 'east india', weight: 3 },
      { word: 'colony', weight: 2 }, { word: 'colonial', weight: 2 },
      { word: 'governor', weight: 2 }, { word: 'parliament', weight: 2 },
      { word: 'occupation', weight: 2 }, { word: 'resistance', weight: 2 },
      { word: 'treaty', weight: 2 }, { word: 'rebellion', weight: 2 },
      { word: 'empire', weight: 1 }, { word: 'british', weight: 1 },
      { word: 'french', weight: 1 }, { word: 'trade', weight: 1 },
      { word: 'independence', weight: 1 }, { word: 'revolution', weight: 1 },
    ],
    corrections: {
      hi: {
        'राजा': 'गवर्नर', 'शासक': 'वायसराय',
        'विद्रोह': 'क्रांति', 'संधि': 'समझौता',
      },
      fr: { 'roi': 'gouverneur', 'révolte': 'révolution' },
      es: { 'rey': 'gobernador', 'revuelta': 'revolución' },
      mr: { 'राजा': 'गव्हर्नर', 'बंड': 'क्रांती' },
    },
  },

  science_academic: {
    keywords: [
      { word: 'hypothesis', weight: 3 }, { word: 'molecule', weight: 3 },
      { word: 'quantum', weight: 3 }, { word: 'relativity', weight: 3 },
      { word: 'epistemology', weight: 3 }, { word: 'catalyst', weight: 3 },
      { word: 'chromosome', weight: 3 }, { word: 'theorem', weight: 3 },
      { word: 'experiment', weight: 2 }, { word: 'atom', weight: 2 },
      { word: 'evolution', weight: 2 }, { word: 'laboratory', weight: 2 },
      { word: 'methodology', weight: 2 }, { word: 'specimen', weight: 2 },
      { word: 'theory', weight: 1 }, { word: 'biology', weight: 1 },
      { word: 'chemistry', weight: 1 }, { word: 'physics', weight: 1 },
      { word: 'mathematics', weight: 1 }, { word: 'research', weight: 1 },
    ],
    corrections: {
      hi: { 'परिकल्पना': 'परिकल्पना', 'प्रयोग': 'प्रयोग' },
      fr: {}, ar: {}, es: {}, de: {}, ur: {}, mr: {}, ta: {}, te: {},
    },
  },

  philosophy: {
    keywords: [
      { word: 'epistemology', weight: 3 }, { word: 'ontology', weight: 3 },
      { word: 'phenomenology', weight: 3 }, { word: 'dialectic', weight: 3 },
      { word: 'metaphysics', weight: 3 }, { word: 'determinism', weight: 3 },
      { word: 'empiricism', weight: 3 }, { word: 'rationalism', weight: 3 },
      { word: 'aristotle', weight: 2 }, { word: 'plato', weight: 2 },
      { word: 'socrates', weight: 2 }, { word: 'kant', weight: 2 },
      { word: 'nietzsche', weight: 2 }, { word: 'hegel', weight: 2 },
      { word: 'free will', weight: 2 }, { word: 'consciousness', weight: 2 },
      { word: 'ethics', weight: 1 }, { word: 'morality', weight: 1 },
      { word: 'logic', weight: 1 }, { word: 'existence', weight: 1 },
      { word: 'truth', weight: 1 }, { word: 'perception', weight: 1 },
    ],
    corrections: {
      hi: {
        'सोच': 'चेतना', 'ज्ञान': 'बोध', 'सत्य': 'परम सत्य',
      },
      fr: { 'pensée': 'conscience', 'connaissance': 'savoir philosophique' },
      de: { 'Denken': 'Bewusstsein', 'Wissen': 'Erkenntnis' },
      es: { 'pensamiento': 'conciencia' },
    },
  },

};

// ─────────────────────────────────────────────
// Score with weights
// ─────────────────────────────────────────────
function detectContext(rawText) {
  const lower = rawText.toLowerCase();
  const scores = {};

  for (const [contextName, profile] of Object.entries(contextProfiles)) {
    let score = 0;
    const matchedWords = [];

    for (const kw of profile.keywords) {
      const word   = typeof kw === 'string' ? kw : kw.word;
      const weight = typeof kw === 'string' ? 1  : kw.weight;

      const matches = (lower.match(new RegExp(`\\b${word}\\b`, 'g')) || []).length;
      if (matches > 0) {
        score += matches * weight;   // ← weighted score
        matchedWords.push({ word, count: matches, weight });
      }
    }

    scores[contextName] = { score, matchedWords };
  }

  const sorted = Object.entries(scores).sort((a, b) => b[1].score - a[1].score);

  const topContext = sorted[0][0];
  const topScore   = sorted[0][1].score;
  const topMatches = sorted[0][1].matchedWords
    .sort((a, b) => (b.count * b.weight) - (a.count * a.weight));

  if (topScore < 5) {
    console.log(`   ⚠️  No strong context detected (top score: ${topScore})`);
    return null;
  }

  console.log(`\n   📚 Context detected: "${topContext}" (score: ${topScore})`);
  console.log(`   🔑 Top keywords: ${topMatches.slice(0, 8).map(m => `${m.word}(${m.count}×${m.weight})`).join(', ')}`);

  const contexts = [topContext];

  if (sorted[1] && sorted[1][1].score > topScore * 0.6) {
    contexts.push(sorted[1][0]);
    console.log(`   📚 Secondary context: "${sorted[1][0]}" (score: ${sorted[1][1].score})`);
  }

  return contexts;
}

// ─────────────────────────────────────────────
// Apply corrections — any language, any context
// ─────────────────────────────────────────────
function applyContextCorrections(translatedText, contexts, targetLang) {
  if (!contexts || contexts.length === 0) return translatedText;

  let corrected = translatedText;

  for (const contextName of contexts) {
    const profile = contextProfiles[contextName];
    if (!profile) continue;

    const map = profile.corrections[targetLang];
    if (!map || Object.keys(map).length === 0) continue;

    for (const [wrong, right] of Object.entries(map)) {
      corrected = corrected.replace(new RegExp(wrong, 'g'), right);
    }
  }

  return corrected;
}

function getSupportedLanguages(contextName) {
  const profile = contextProfiles[contextName];
  if (!profile) return [];
  return Object.keys(profile.corrections);
}

module.exports = { detectContext, applyContextCorrections, getSupportedLanguages };