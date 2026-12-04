/** Common adhkar offered when adding a counter. The user can also write their own. */
export interface Preset {
  key: string;
  ar: string;
  tr: string;
  fr: string;
  cycle: number;
}

export const PRESETS: readonly Preset[] = [
  { key: 'tahlil', ar: 'لَا إِلَٰهَ إِلَّا اللَّهُ', tr: 'Lā ilāha illā-llāh', fr: 'Nulle divinité excepté Allah', cycle: 100 },
  { key: 'subhanallah', ar: 'سُبْحَانَ اللَّهِ', tr: 'Subḥāna-llāh', fr: 'Gloire à Allah', cycle: 33 },
  { key: 'alhamdulillah', ar: 'الْحَمْدُ لِلَّهِ', tr: 'Al-ḥamdu li-llāh', fr: 'Louange à Allah', cycle: 33 },
  { key: 'allahuakbar', ar: 'اللَّهُ أَكْبَرُ', tr: 'Allāhu akbar', fr: 'Allah est le plus grand', cycle: 33 },
  { key: 'istighfar', ar: 'أَسْتَغْفِرُ اللَّهَ', tr: 'Astaghfiru-llāh', fr: 'Je demande pardon à Allah', cycle: 100 },
  {
    key: 'subhanallah-wa-bihamdihi',
    ar: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ',
    tr: 'Subḥāna-llāhi wa bi-ḥamdih',
    fr: 'Gloire et louange à Allah',
    cycle: 100,
  },
  {
    key: 'subhanallah-al-azim',
    ar: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ',
    tr: 'Subḥāna-llāhi wa bi-ḥamdih, subḥāna-llāhi-l-ʿaẓīm',
    fr: 'Gloire et louange à Allah, gloire à Allah l’Immense',
    cycle: 100,
  },
  {
    key: 'tahlil-complet',
    ar: 'لَا إِلَٰهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَىٰ كُلِّ شَيْءٍ قَدِيرٌ',
    tr: 'Lā ilāha illā-llāhu waḥdahu lā sharīka lah, lahu-l-mulku wa lahu-l-ḥamd, wa huwa ʿalā kulli shayʾin qadīr',
    fr: 'Nulle divinité excepté Allah, Seul, sans associé ; à Lui la royauté et la louange, et Il est capable de toute chose',
    cycle: 100,
  },
  {
    key: 'hawqala',
    ar: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ',
    tr: 'Lā ḥawla wa lā quwwata illā bi-llāh',
    fr: 'Il n’y a de force ni de puissance qu’en Allah',
    cycle: 100,
  },
  {
    key: 'salawat',
    ar: 'اللَّهُمَّ صَلِّ عَلَىٰ مُحَمَّدٍ',
    tr: 'Allāhumma ṣalli ʿalā Muḥammad',
    fr: 'Ô Allah, prie sur Muhammad',
    cycle: 100,
  },
  {
    key: 'hasbunallah',
    ar: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ',
    tr: 'Ḥasbuna-llāhu wa niʿma-l-wakīl',
    fr: 'Allah nous suffit, Il est le meilleur garant',
    cycle: 100,
  },
  {
    key: 'ikhlas',
    ar: 'قُلْ هُوَ اللَّهُ أَحَدٌ',
    tr: 'Sourate Al-Ikhlāṣ (112)',
    fr: 'Dis : Il est Allah, Unique',
    cycle: 100,
  },
];

export const GOAL_CHOICES: readonly number[] = [100, 1_000, 10_000, 70_000, 100_000];
export const CYCLE_CHOICES: readonly number[] = [33, 99, 100];
