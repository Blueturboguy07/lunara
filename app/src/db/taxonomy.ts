/**
 * Lunara's loggable items: labels and order for each tracker section. Ids are
 * stored in the database; change a label or the order, never an id. Icons are
 * emoji placeholders until the original icon set lands (M5).
 */
import type {
  ActivityEvent,
  DigestionEvent,
  Discharge,
  Flow,
  IntimacyEvent,
  LifestyleEvent,
  PregnancyTestResult,
  SymptomImpairment,
  SymptomSeverity,
} from './schema'

export const FLOWS: { id: Flow; label: string; icon: string }[] = [
  { id: 'light', label: 'Light', icon: '💧' },
  { id: 'medium', label: 'Medium', icon: '💧' },
  { id: 'heavy', label: 'Heavy', icon: '💧' },
  { id: 'clots', label: 'Clots', icon: '🩸' },
]

/**
 * Symptom and mood names are stored as written in each daily log and checked
 * by the AI payload. Change only their order here, never the words.
 */
export const SYMPTOMS = [
  'Headache',
  'Migraine',
  'Dizziness',
  'Sore throat',
  'Tender breasts',
  'Abdominal pain',
  'Cramps',
  'Ovulation pain',
  'Bloating',
  'Gas',
  'Indigestion',
  'Nausea',
  'Constipation',
  'Diarrhea',
  'Cravings',
  'Back pain',
  'Joint pain',
  'Muscle aches',
  'Swelling',
  'Frequent urination',
  'Painful urination',
  'Acne',
  'Oily skin',
  'Dry skin',
  'Hair changes',
  'Fatigue',
  'Insomnia',
  'Brain fog',
  'Feverish',
  'Chills',
  'Hot flashes',
  'Night sweats',
] as const

export const MOODS = [
  'Happy',
  'Focused',
  'Confident',
  'Energetic',
  'Calm',
  'Sensitive',
  'Restless',
  'Stressed',
  'Anxious',
  'Irritable',
  'Sad',
  'Low energy',
  'Apathetic',
  'Mood swings',
] as const

/** Ordered from a dry day to the most fertile-type mucus, then other changes. */
export const DISCHARGES: { id: Discharge; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'sticky', label: 'Sticky, thick' },
  { id: 'creamy', label: 'Creamy, like lotion' },
  { id: 'watery', label: 'Thin and watery' },
  { id: 'egg-white', label: 'Clear and stretchy' },
  { id: 'spotting', label: 'Light spotting' },
  { id: 'clumpy-white', label: 'White and clumpy' },
  { id: 'gray', label: 'Grayish' },
  { id: 'unusual', label: 'Different from usual' },
]

export const SEX_OPTIONS: { id: IntimacyEvent; label: string }[] = [
  { id: 'protected', label: 'Sex with protection' },
  { id: 'unprotected', label: 'Sex without protection' },
  { id: 'oral', label: 'Oral sex' },
  { id: 'anal', label: 'Anal sex' },
  { id: 'sensual-touch', label: 'Intimate touch' },
  { id: 'masturbation', label: 'Masturbation' },
  { id: 'sex-toys', label: 'Sex toy' },
  { id: 'orgasm', label: 'Orgasm' },
  { id: 'no-sex', label: 'No sexual activity' },
  { id: 'high-drive', label: 'More desire than usual' },
  { id: 'neutral-drive', label: 'Usual desire' },
  { id: 'low-drive', label: 'Less desire than usual' },
]

export const SYMPTOM_SEVERITIES: { id: SymptomSeverity; label: string }[] = [
  { id: 'mild', label: 'Mild' },
  { id: 'moderate', label: 'Moderate' },
  { id: 'severe', label: 'Severe' },
]

export const SYMPTOM_IMPAIRMENTS: { id: SymptomImpairment; label: string }[] = [
  { id: 'none', label: 'No routine impact' },
  { id: 'noticeable', label: 'Noticeable impact' },
  { id: 'limited-routine', label: 'Limited my routine' },
]

export const PREGNANCY_TEST_RESULTS: { id: PregnancyTestResult; label: string }[] = [
  { id: 'positive', label: 'Positive' },
  { id: 'faint', label: 'Light second line' },
  { id: 'negative', label: 'Negative' },
  { id: 'not-taken', label: 'No test today' },
]

export const DIGESTION_EVENTS: { id: DigestionEvent; label: string }[] = [
  { id: 'nausea', label: 'Nausea' },
  { id: 'bloating', label: 'Bloating' },
  { id: 'constipation', label: 'Constipation' },
  { id: 'diarrhea', label: 'Diarrhea' },
  { id: 'gas', label: 'Gas' },
  { id: 'indigestion', label: 'Indigestion' },
  { id: 'appetite-low', label: 'Low appetite' },
  { id: 'appetite-high', label: 'Strong appetite' },
]

export const ACTIVITY_EVENTS: { id: ActivityEvent; label: string }[] = [
  { id: 'no-exercise', label: "Didn't exercise" },
  { id: 'walking', label: 'Walking' },
  { id: 'running', label: 'Running' },
  { id: 'strength', label: 'Strength training' },
  { id: 'yoga', label: 'Yoga' },
  { id: 'cycling', label: 'Cycling' },
  { id: 'swimming', label: 'Swimming' },
  { id: 'aerobics-dance', label: 'Aerobics & dancing' },
  { id: 'team-sports', label: 'Team sports' },
  { id: 'stretching', label: 'Stretching' },
]

/**
 * The labels are also copied into the daily log's `events` text and checked by
 * the AI payload. Change only the order here, never the words.
 */
export const LIFESTYLE_EVENTS: { id: LifestyleEvent; label: string }[] = [
  { id: 'stress', label: 'Stress' },
  { id: 'illness-injury', label: 'Illness or injury' },
  { id: 'travel', label: 'Travel' },
  { id: 'caffeine', label: 'Caffeine' },
  { id: 'alcohol', label: 'Alcohol' },
  { id: 'social-time', label: 'Social time' },
  { id: 'time-outdoors', label: 'Time outdoors' },
  { id: 'breathing-exercises', label: 'Breathing exercises' },
  { id: 'meditation', label: 'Meditation' },
  { id: 'journaling', label: 'Journaling' },
  { id: 'kegel-exercises', label: 'Kegel exercises' },
]

export interface TrackerGroup {
  id: string
  label: string
  description: string
  tone: 'rose' | 'teal' | 'sun' | 'violet'
  items: readonly string[]
}

/**
 * Original, extensible event catalog. Combined with the typed trackers above,
 * Lunara ships more than 80 loggable signals with its own labels, ordering and
 * artwork.
 */
export const TRACKER_GROUPS: TrackerGroup[] = [
  {
    id: 'sleep',
    label: 'Sleep',
    description: 'Quality, timing, and interruptions',
    tone: 'violet',
    items: [
      'Restful sleep',
      'Light sleep',
      'Interrupted sleep',
      'Trouble falling asleep',
      'Woke too early',
      'Vivid dreams',
      'Nap',
      'Late bedtime',
    ],
  },
  {
    id: 'contraception',
    label: 'Contraception',
    description: 'Private adherence notes',
    tone: 'rose',
    items: [
      'Pill taken',
      'Pill missed',
      'Patch changed',
      'Ring changed',
      'Injection',
      'Implant check',
      'IUD check',
      'Condom used',
      'Emergency contraception',
    ],
  },
  {
    id: 'care',
    label: 'Care & medication',
    description: 'What helped you feel better',
    tone: 'violet',
    items: [
      'Pain relief',
      'Medication taken',
      'Medication missed',
      'Medication taken late',
      'Prescription medication',
      'Supplement',
      'Prenatal vitamin',
      'Heating pad',
      'Massage',
      'Therapy',
      'Medical appointment',
    ],
  },
]

/** Symptoms surfaced more prominently in perimenopause mode. */
export const PERI_SYMPTOMS = [
  'Hot flashes',
  'Night sweats',
  'Brain fog',
  'Joint pain',
  'Insomnia',
  'Mood swings',
] as const
