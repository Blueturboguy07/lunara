import { Browser } from '@capacitor/browser'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BugButton } from '../components/BugButton'
import { useUpdateSettings } from '../lib/update'
import {
  generateRecoveryCode,
  hashPin,
  newSalt,
  normalizeRecoveryCode,
} from '../crypto/vault'
import {
  db,
  getHealthProfile,
  getSetting,
  putHealthProfile,
  removeSetting,
  setSetting,
  SK,
  type Goal,
  type PermissionState,
} from '../db/schema'
import type { Envelope } from '../crypto/vault'
import { applyImport, collectExport, decryptImport, encryptedExport, shareOrDownload } from '../db/transfer'
import { PlanUseMeter } from '../components/PlanUseMeter'
import { signInWithPublik } from '../components/PublikGate'
import { THIRD_PARTY_NOTICE_TITLE, THIRD_PARTY_NOTICES } from '../content/licenses'
import { pushBackup, restoreBackup } from '../lib/backup'
import { DATA_STAYS_ON_PHONE } from '../lib/healthConsent'
import { gateMode } from '../lib/buildFlags'
import { localToday } from '../lib/dates'
import {
  accountDeletionUrl,
  activeAiProvider,
  publikPrivacyUrl,
  publikSupportUrl,
  deletePublikDataOnThisPhone,
  disconnectPublik,
  fetchPublikWallet,
  hasPublikKey,
  isAdultBirthYear,
  signedInHere,
  type PublikUsage,
  setUsageCounting,
  usageCountingOn,
} from '../lib/publik'
import { addDays } from '../engine/cycle'
import {
  parseReminderPreferences,
  REMINDER_DEFINITIONS,
  REMINDER_SETTINGS_KEY,
  serializeReminderPreferences,
  updateReminderPlan,
  withReminderGlobals,
  withReminderPermission,
  type ReminderPreferenceId,
  type ReminderPreferences,
} from '../engine/reminderPreferences'
import type { ReminderPermission } from '../engine/reminders'
import {
  resolvePregnancyDating,
  type PregnancyDatingMethod,
} from '../engine/pregnancyDating'
import {
  authenticateWithBiometrics,
  getBiometricStatus,
  type BiometricStatus,
} from '../native/biometrics'
import {
  getHealthPlatformStatus,
  importHealthData,
  requestHealthAccess,
  type HealthPlatformStatus,
} from '../native/health'
import {
  applyHealthSamples,
  healthImportProvider,
  importAppleHealthPeriodHistory,
} from '../native/healthImport'
import {
  cancelDailyReminder,
  cancelMaterializedReminders,
  notificationPermission,
  syncReminderPlans,
} from '../native/notifications'
import { isNative, nativePlatform } from '../native/runtime'
import {
  clearSecureSecrets,
  deleteSecureSecret,
  getSecureSecretOrForget,
  SECURE_SECRET_KEYS,
  secureVaultStatus,
} from '../native/secureVault'
import { clearWidgetSnapshot, getWidgetStatus, type WidgetStatus } from '../native/widgets'
import { useApp } from '../state/appStore'
import { ArrowIcon } from '../components/ArrowIcon'

const DEVICE_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/**
 * Delete all data, and Delete account with the cycle data: the data that lives
 * outside the database goes too. The saved keys, the widget's last snapshot and
 * every scheduled reminder. Each step runs even when another one fails.
 */
async function clearPhoneDataOutsideTheDatabase(): Promise<void> {
  await Promise.allSettled([clearSecureSecrets(), clearWidgetSnapshot(), cancelMaterializedReminders(), cancelDailyReminder()])
}

function profileHealthPermission(
  authorization: HealthPlatformStatus['authorization'],
): PermissionState {
  if (authorization === 'granted' || authorization === 'partial') return 'granted'
  if (authorization === 'requested') return 'requested'
  if (authorization === 'denied') return 'denied'
  return 'not-requested'
}

function profileReminderPermission(permission: PermissionState): ReminderPermission {
  return permission === 'requested' ? 'not-requested' : permission
}

const GOAL_LABELS: Record<Goal, string> = {
  cycle: 'Cycle tracking',
  ttc: 'Trying to conceive',
  pregnancy: 'Pregnancy',
  peri: 'Perimenopause',
}

const PREGNANCY_DATING_OPTIONS: {
  method: PregnancyDatingMethod
  label: string
  dateLabel: string
}[] = [
  {
    method: 'clinician-edd',
    label: 'Due date assigned by my clinician',
    dateLabel: 'Clinician-assigned due date',
  },
  { method: 'lmp', label: 'First day of last period', dateLabel: 'First day of last period' },
  { method: 'conception', label: 'Conception date', dateLabel: 'Conception date' },
  {
    method: 'ivf-day-3',
    label: 'IVF day-3 embryo transfer',
    dateLabel: 'Day-3 embryo-transfer date',
  },
  {
    method: 'ivf-day-5',
    label: 'IVF day-5 embryo transfer',
    dateLabel: 'Day-5 embryo-transfer date',
  },
]

function pregnancyDateBounds(method: PregnancyDatingMethod) {
  const today = localToday()
  if (method === 'clinician-edd') {
    return { min: addDays(today, -21), max: addDays(today, 300) }
  }
  return { min: addDays(today, -300), max: today }
}

export function Settings() {
  const updates = useUpdateSettings('the Today page')
  const {
    setAssistantOpen,
    setCycleReportOpen,
    setPregnancyDetailOpen,
    setPerimenopauseOpen,
    setTtcDetailOpen,
    setTrackerCustomizeOpen,
  } = useApp()
  const fileInput = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [hasOpenAiKey, setHasOpenAiKey] = useState(false)
  const [hasAnthropicKey, setHasAnthropicKey] = useState(false)
  const [hasPublik, setHasPublik] = useState(false)
  const [publikUsage, setPublikUsage] = useState<PublikUsage | null>(null)
  const [usageOn, setUsageOn] = useState(true)
  const [signedIn, setSignedIn] = useState(false)
  // Sign-out, Disconnect and Delete account show this while they run (the phone forgets first, then tells publik).
  const [publikBusy, setPublikBusy] = useState(false)
  const optionalGate = gateMode() === 'optional'
  const [vaultLabel, setVaultLabel] = useState(isNative ? 'Checking…' : 'Session memory')
  const [biometrics, setBiometrics] = useState<BiometricStatus | null>(null)
  const [health, setHealth] = useState<HealthPlatformStatus | null>(null)
  const [widget, setWidget] = useState<WidgetStatus | null>(null)
  const [capabilityBusy, setCapabilityBusy] = useState(false)
  const [reminderBusy, setReminderBusy] = useState(false)
  const [reminders, setReminders] = useState<ReminderPreferences | null>(null)
  const [pregnancyMethod, setPregnancyMethod] =
    useState<PregnancyDatingMethod>('lmp')

  useEffect(() => {
    let alive = true
    void Promise.all([
      getSecureSecretOrForget(SECURE_SECRET_KEYS.openAiApiKey),
      getSecureSecretOrForget(SECURE_SECRET_KEYS.anthropicApiKey),
      secureVaultStatus(),
      getBiometricStatus(),
      getHealthPlatformStatus(),
      getWidgetStatus(),
      hasPublikKey(),
      usageCountingOn(),
      signedInHere(),
    ])
      .then(([openAiKey, anthropicKey, vault, biometricStatus, healthStatus, widgetStatus, publikKey, counting, signedInNow]) => {
        if (!alive) return
        setUsageOn(counting)
        setSignedIn(signedInNow)
        setHasOpenAiKey(Boolean(openAiKey))
        setHasAnthropicKey(Boolean(anthropicKey))
        setHasPublik(publikKey)
        if (publikKey) {
          void fetchPublikWallet()
            .then((wallet) => {
              // The plan use as a percent, never an amount of money (components/PlanUseMeter.tsx).
              if (alive) setPublikUsage(wallet)
            })
            .catch(() => undefined)
        }
        setVaultLabel(
          vault.persistence === 'memory'
            ? 'Session memory'
            : `${vault.persistence}${vault.hardwareBacked ? ' · hardware protected' : ''}`,
        )
        setBiometrics(biometricStatus)
        setHealth(healthStatus)
        setWidget(widgetStatus)
      })
      .catch((reason: unknown) => {
        if (alive) setStatus(reason instanceof Error ? reason.message : 'Could not inspect native services.')
      })
    return () => {
      alive = false
    }
  }, [])

  // The AI choice that Lunara AI uses now (round 2, L1): read again when the saved provider
  // or a key changes. Until it is read, the saved provider shows.
  const [activeProvider, setActiveProvider] = useState<'publik' | 'anthropic' | 'openai' | null>(null)

  const s = useLiveQuery(async () => {
    const [
      legacyPregnancyLmp,
      hasPin,
      biometricLock,
      provider,
      endpoint,
      code,
      time,
      reminderSettings,
      profile,
      birthYear,
    ] =
      await Promise.all([
        getSetting(SK.pregnancyLMP),
        getSetting(SK.pinHash),
        getSetting(SK.biometricLock),
        getSetting(SK.aiProvider),
        getSetting(SK.backupEndpoint),
        getSetting('recoveryCode'),
        getSetting(SK.reminderTime),
        getSetting(REMINDER_SETTINGS_KEY),
        getHealthProfile(),
        getSetting(SK.birthYear),
      ])
    const pregnancyLmp = profile.reproductive.pregnancyLmp ?? legacyPregnancyLmp
    const pregnancyDating =
      profile.reproductive.pregnancyDating ??
      (pregnancyLmp
        ? resolvePregnancyDating({
            method: 'lmp',
            date: pregnancyLmp,
          })
        : undefined)
    return {
      goal: profile.primaryGoal,
      profile,
      pregnancyDating,
      hasPin: !!hasPin,
      biometricLock: biometricLock === '1',
      provider: provider === 'openai' ? 'openai' : provider === 'publik' ? 'publik' : 'anthropic',
      // AI stays hidden under 18 everywhere; a profile without a birth year is not an adult.
      adult: isAdultBirthYear(birthYear),
      endpoint: endpoint ?? '',
      recoveryCode: code ?? '',
      legacyReminderTime: time,
      reminderSettings,
    }
  }, [])

  useEffect(() => {
    let alive = true
    void activeAiProvider()
      .then((active) => {
        if (alive) setActiveProvider(active)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [s?.provider, hasPublik, hasAnthropicKey, hasOpenAiKey])

  useEffect(() => {
    if (s?.pregnancyDating?.method) {
      setPregnancyMethod(s.pregnancyDating.method)
    }
  }, [s?.pregnancyDating?.method])

  useEffect(() => {
    if (!s) return
    setReminders(
      parseReminderPreferences(s.reminderSettings, {
        timeZone: DEVICE_TIME_ZONE,
        startDate: localToday(),
        permission: profileReminderPermission(s.profile.permissions.notifications),
        legacyTime: s.legacyReminderTime,
      }),
    )
  }, [
    s?.legacyReminderTime,
    s?.profile.permissions.notifications,
    s?.reminderSettings,
  ])

  if (!s) return <div className="page" />
  // The AI row names what Lunara AI uses now (round 2, L1), not only the saved provider.
  const aiProvider = activeProvider ?? s.provider
  const profileGoals = s.profile.goals
  const hasPregnancyDating = Boolean(s.pregnancyDating)
  const reminderPreferences =
    reminders ??
    parseReminderPreferences(s.reminderSettings, {
      timeZone: DEVICE_TIME_ZONE,
      startDate: localToday(),
      permission: profileReminderPermission(s.profile.permissions.notifications),
      legacyTime: s.legacyReminderTime,
    })
  const activeReminderCount = reminderPreferences.plans.filter((plan) => plan.enabled).length

  async function setGoal(g: Goal) {
    await Promise.all([
      setSetting(SK.goal, g),
      putHealthProfile({
        primaryGoal: g,
        goals: [g, ...profileGoals.filter((goal) => goal !== g)],
      }),
    ])
    setStatus(
      g === 'pregnancy' && !hasPregnancyDating
        ? 'Pregnancy mode selected. Add your current dating source below.'
        : `Mode set to ${GOAL_LABELS[g]}`,
    )
  }

  async function setPregnancyDate(method: PregnancyDatingMethod, value: string) {
    if (!value) {
      await Promise.all([
        removeSetting(SK.pregnancyLMP),
        putHealthProfile({
          reproductive: {
            pregnancyDating: undefined,
            pregnancyLmp: undefined,
          },
        }),
      ])
      setStatus('Pregnancy dating source cleared.')
      return
    }
    const dating = resolvePregnancyDating({
      method,
      date: value,
      clinicianConfirmed: method === 'clinician-edd',
    })
    await putHealthProfile({
      reproductive: {
        pregnancyDating: {
          ...dating,
          updatedAt: new Date().toISOString(),
        },
        pregnancyLmp: method === 'lmp' ? value : undefined,
      },
    })
    if (method === 'lmp') await setSetting(SK.pregnancyLMP, value)
    else await removeSetting(SK.pregnancyLMP)
    setStatus(
      dating.provisional
        ? 'Pregnancy timeline updated with a provisional estimate.'
        : 'Pregnancy timeline updated with the clinician-assigned due date.',
    )
  }

  async function exportPlain() {
    const payload = await collectExport()
    await shareOrDownload(`lunara-backup-${localToday()}.json`, JSON.stringify(payload, null, 2))
    setStatus('Exported. Save it somewhere safe.')
  }

  async function exportEncrypted() {
    const pass = prompt('Choose a passphrase to encrypt this file. You will need it to import.')
    if (!pass) return
    const env = await encryptedExport(pass)
    await shareOrDownload(`lunara-encrypted-${localToday()}.json`, JSON.stringify(env))
    setStatus('Encrypted export saved.')
  }

  async function onImportFile(file: File) {
    const text = await file.text()
    const parsed = JSON.parse(text)
    try {
      if (parsed.kdf && parsed.data) {
        const pass = prompt('Passphrase for this encrypted file:')
        if (!pass) return
        const n = await decryptImport(parsed as Envelope, pass)
        setStatus(`Imported ${n} days from encrypted file.`)
      } else {
        const n = await applyImport(parsed)
        setStatus(`Imported ${n} days.`)
      }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Import failed.')
    }
  }

  async function setPin() {
    const pin = prompt('Choose a 4-digit PIN:')
    if (!pin || !/^\d{4}$/.test(pin)) {
      setStatus('PIN must be 4 digits.')
      return
    }
    const salt = newSalt()
    await setSetting(SK.pinSalt, salt)
    await setSetting(SK.pinHash, await hashPin(pin, salt))
    setStatus('PIN lock enabled.')
  }

  async function removePin() {
    await removeSetting(SK.pinHash)
    await removeSetting(SK.pinSalt)
    await removeSetting(SK.biometricLock)
    setStatus('PIN lock removed.')
  }

  async function toggleBiometricLock() {
    if (s!.biometricLock) {
      await removeSetting(SK.biometricLock)
      setStatus('Biometric unlock turned off.')
      return
    }
    if (!s!.hasPin) {
      setStatus('Set a PIN first so you always have a fallback.')
      return
    }
    const current = biometrics ?? (await getBiometricStatus())
    setBiometrics(current)
    if (!current.available || !current.enrolled) {
      setStatus(current.reason ?? 'No enrolled biometric is available on this device.')
      return
    }
    setCapabilityBusy(true)
    try {
      const result = await authenticateWithBiometrics('Confirm biometric unlock for Opencycle')
      if (!result.authenticated) {
        setStatus('Biometric confirmation was cancelled.')
        return
      }
      await setSetting(SK.biometricLock, '1')
      setStatus('Biometric unlock enabled. Your PIN remains the fallback.')
    } finally {
      setCapabilityBusy(false)
    }
  }

  async function syncHealthData() {
    setCapabilityBusy(true)
    setStatus(null)
    try {
      let access = health ?? (await getHealthPlatformStatus())
      if (!access.available) {
        setStatus(access.reason ?? 'Health data import is not available on this device.')
        setHealth(access)
        return
      }
      access = await requestHealthAccess()
      setHealth(access)
      await recordHealthImportDecision(access.authorization)
      if (access.authorization === 'denied' || access.authorization === 'unavailable') {
        setStatus(access.reason ?? 'Health permission was not granted.')
        return
      }
      const provider = healthImportProvider(access)
      if (!provider) {
        setStatus('This device does not expose a supported health-data provider.')
        return
      }
      const today = localToday()
      const samples = await importHealthData({
        startDate: addDays(today, -365),
        endDate: today,
        types: access.grantedTypes.length ? access.grantedTypes : access.supportedTypes,
      })
      const result = await applyHealthSamples(samples, provider)
      if (!samples.length && access.platform === 'healthkit') {
        setStatus(
          'Apple Health returned no records. For privacy, iOS does not reveal whether access was denied or the selected categories are empty.',
        )
      } else {
        setStatus(
          `Reviewed ${result.uniqueSamples} health sample${result.uniqueSamples === 1 ? '' : 's'}; ${result.daysChanged} day${result.daysChanged === 1 ? '' : 's'} added or updated.${result.fieldsSkippedForUserData ? ` Kept ${result.fieldsSkippedForUserData} manually entered value${result.fieldsSkippedForUserData === 1 ? '' : 's'}.` : ''}`,
        )
      }
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : 'Health import failed.')
    } finally {
      setCapabilityBusy(false)
    }
  }

  async function recordHealthImportDecision(
    authorization: HealthPlatformStatus['authorization'],
  ) {
    const profile = await getHealthProfile()
    const permission = profileHealthPermission(authorization)
    const state =
      authorization === 'denied'
        ? 'declined'
        : authorization === 'granted' ||
            authorization === 'partial' ||
            authorization === 'requested'
          ? 'granted'
          : 'not-requested'
    const consentLedger = profile.privacy.consentLedger
      .filter((decision) => decision.purpose !== 'health-import')
      .concat({
        purpose: 'health-import' as const,
        state,
        version: 1 as const,
        decidedAt: new Date().toISOString(),
      })
    await putHealthProfile({
      permissions: { healthData: permission },
      privacy: { consentLedger },
    })
  }

  async function importApplePeriods() {
    setCapabilityBusy(true)
    setStatus(null)
    try {
      const today = localToday()
      const result = await importAppleHealthPeriodHistory({
        startDate: addDays(today, -730),
        endDate: today,
      })
      const refreshed = await getHealthPlatformStatus()
      setHealth(refreshed)
      if (result.authorization !== 'unavailable') {
        await recordHealthImportDecision(result.authorization)
      }
      if (!result.available) {
        setStatus(result.reason ?? 'Apple Health period import is unavailable.')
      } else if (!result.periodSamples) {
        setStatus(
          'Apple Health returned no period records. For privacy, iOS does not reveal whether access was denied or Health has no menstrual-flow history.',
        )
      } else {
        setStatus(
          `Reviewed ${result.uniqueSamples} Apple Health period record${result.uniqueSamples === 1 ? '' : 's'}; ${result.daysChanged} day${result.daysChanged === 1 ? '' : 's'} added or updated.${result.fieldsSkippedForUserData ? ` Kept ${result.fieldsSkippedForUserData} manually entered period value${result.fieldsSkippedForUserData === 1 ? '' : 's'}.` : ''}`,
        )
      }
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : 'Apple Health period import failed.')
    } finally {
      setCapabilityBusy(false)
    }
  }

  const signInAgainText = 'Sign in again from Settings > publik or from Opencycle AI.'

  /**
   * Every disconnect path: the phone forgets publik first, then tells publik
   * (lib/publik.ts). Required mode: the sign-in screen comes back at once
   * (PublikGate listens). Optional mode: this screen shows the new state.
   */
  async function signOutWith(run: () => Promise<void>, done: string): Promise<boolean> {
    setPublikBusy(true)
    setStatus('Signing out of publik on this phone…')
    try {
      await run()
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : 'Could not sign out of publik.')
      return false
    } finally {
      setPublikBusy(false)
    }
    setHasPublik(false)
    setSignedIn(false)
    setPublikUsage(null)
    setStatus(done)
    return true
  }

  async function disconnectPublikApi() {
    await signOutWith(() => disconnectPublik(), `publik API disconnected from this phone. ${signInAgainText}`)
  }

  /** Optional gate mode: the publik row asks for Sign in with publik ("Not now" changes nothing). */
  async function signIn() {
    const result = await signInWithPublik().catch((reason: unknown) => {
      setStatus(reason instanceof Error ? reason.message : 'Could not sign in with publik.')
      return null
    })
    if (!result) return
    setSignedIn(true)
    setHasPublik(true)
    setStatus('You signed in with publik.')
  }

  /** Sign out: forget the sign-in on this phone, then revoke its publik key. Cycle data stays. */
  async function signOut() {
    if (!confirm('Sign out of publik on this phone? Your cycle data stays on this phone.')) return
    await signOutWith(() => disconnectPublik(), `You signed out of publik. ${signInAgainText}`)
  }

  /**
   * Delete account (App Store 5.1.1(v)): 1) say what is deleted; 2) delete
   * the publik data on this phone, and the cycle data only if the person also
   * wants that; 3) open publik's deletion page in the in-app browser, where the
   * person deletes the publik account itself.
   */
  async function deleteAccount() {
    if (
      !confirm(
        'Delete your publik account?\n\nThis deletes the publik account for ALL publik apps, not only Opencycle. Opencycle signs this phone out and deletes its publik data here. Then publikhq.com opens, where you confirm the deletion.',
      )
    )
      return
    const alsoCycleData = confirm(
      'Also delete your cycle data on this phone?\n\nOK deletes all Opencycle logs, notes, settings, the widget and the reminders on this phone. Cancel keeps them.',
    )
    // With the cycle data, Lunara starts again when the browser closes; without it, required mode shows the sign-in screen at once.
    const done = await signOutWith(
      () => deletePublikDataOnThisPhone(undefined, { returnToGate: !alsoCycleData }),
      'Opencycle deleted its publik data on this phone. Finish the account deletion on publikhq.com.',
    )
    if (!done) return
    if (alsoCycleData) {
      await clearPhoneDataOutsideTheDatabase()
      await db.delete()
    }
    const url = accountDeletionUrl()
    if (isNative) {
      if (alsoCycleData) {
        const handle = await Browser.addListener('browserFinished', () => {
          void handle.remove()
          location.reload()
        })
      }
      await Browser.open({ url })
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
      if (alsoCycleData) location.reload()
    }
  }

  /** A publik in-app page (lib/publik.ts): the in-app sheet on a phone, a new tab in a browser. */
  async function openPublikPage(url: string) {
    if (isNative) await Browser.open({ url }).catch(() => undefined)
    else window.open(url, '_blank', 'noopener,noreferrer')
  }

  async function toggleUsageCounting() {
    const next = !usageOn
    await setUsageCounting(next)
    setUsageOn(await usageCountingOn())
    setStatus(
      next
        ? 'Usage counting is on. After you sign in, Opencycle tries to tell publik when the app opens and that it is still open.'
        : 'Usage counting is off. Opencycle sends publik no usage events.',
    )
  }

  async function removeAiKey() {
    const provider = activeProvider ?? s?.provider ?? 'anthropic'
    if (provider === 'publik') return disconnectPublikApi()
    await deleteSecureSecret(
      provider === 'anthropic'
        ? SECURE_SECRET_KEYS.anthropicApiKey
        : SECURE_SECRET_KEYS.openAiApiKey,
    )
    await removeSetting(SK.aiKey)
    if (provider === 'anthropic') setHasAnthropicKey(false)
    else setHasOpenAiKey(false)
    setStatus(
      provider === 'anthropic'
        ? 'Anthropic credential removed from this device. Revoke it in the Anthropic console to invalidate it everywhere.'
        : 'OpenAI key removed from secure storage.',
    )
  }

  async function enableBackup() {
    const endpoint = prompt('Backup relay URL (your deployed Opencycle backup Worker):', s!.endpoint)
    if (!endpoint) return
    let code = s!.recoveryCode
    if (!code) {
      code = generateRecoveryCode()
      await setSetting('recoveryCode', code)
      alert(`Your recovery code — write it down, it is shown only once:\n\n${code}\n\nWithout it, backups cannot be restored.`)
    }
    await setSetting(SK.backupEndpoint, endpoint)
    try {
      await pushBackup(endpoint, code)
      setStatus('Backed up (zero-knowledge — the server cannot read it).')
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Backup failed.')
    }
  }

  async function restore() {
    const endpoint = prompt('Backup relay URL:', s!.endpoint)
    if (!endpoint) return
    const code = prompt('Enter your recovery code:')
    if (!code) return
    try {
      const n = await restoreBackup(endpoint, normalizeRecoveryCode(code))
      await setSetting('recoveryCode', normalizeRecoveryCode(code))
      await setSetting(SK.backupEndpoint, endpoint)
      setStatus(`Restored ${n} days.`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Restore failed.')
    }
  }

  async function saveReminderPreferences(
    next: ReminderPreferences,
    requestPermission = false,
  ) {
    setReminderBusy(true)
    setStatus(null)
    try {
      const hasEnabledPlans = next.plans.some((plan) => plan.enabled)
      let prepared = next
      let permission = profileReminderPermission(s!.profile.permissions.notifications)

      if (isNative && hasEnabledPlans) {
        permission = await notificationPermission(requestPermission)
        prepared = withReminderPermission(next, permission)
      } else if (!isNative) {
        permission = 'not-requested'
        prepared = withReminderPermission(next, permission)
      }

      setReminders(prepared)
      await setSetting(REMINDER_SETTINGS_KEY, serializeReminderPreferences(prepared))

      // Retire the single legacy alarm after the first edit; preferences have
      // already been migrated into the cycle preset above.
      await cancelDailyReminder()
      await Promise.all([
        removeSetting(SK.reminderEmail),
        removeSetting(SK.reminderTime),
      ])

      if (isNative) {
        if (!hasEnabledPlans || permission !== 'granted') {
          await cancelMaterializedReminders()
        } else {
          await syncReminderPlans(prepared.plans, {
            now: new Date(),
            horizonDays: 30,
            limit: 64,
          })
        }

        if (permission !== 'not-requested') {
          const consentLedger = s!.profile.privacy.consentLedger
            .filter((decision) => decision.purpose !== 'notifications')
            .concat({
              purpose: 'notifications' as const,
              state: permission === 'granted' ? 'granted' as const : 'declined' as const,
              version: 1 as const,
              decidedAt: new Date().toISOString(),
            })
          await putHealthProfile({
            permissions: { notifications: permission },
            privacy: { consentLedger },
          })
        }
      }

      if (!isNative) {
        setStatus(
          'Saved locally. Native alarms will be scheduled when these preferences are used in the iOS or Android app.',
        )
      } else if (hasEnabledPlans && permission === 'denied') {
        setStatus('Saved locally, but notifications are blocked in your device settings.')
      } else if (hasEnabledPlans) {
        setStatus('Private reminder schedule updated on this device.')
      } else {
        setStatus('All local reminders are off.')
      }
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : 'Could not update local reminders.')
    } finally {
      setReminderBusy(false)
    }
  }

  function changeReminderPlan(
    id: ReminderPreferenceId,
    changes: { enabled?: boolean; localTime?: string },
    requestPermission = false,
  ) {
    void saveReminderPreferences(
      updateReminderPlan(reminderPreferences, id, changes),
      requestPermission,
    )
  }

  function changeReminderGlobals(changes: {
    privatePreviews?: boolean
    quietHours?: {
      enabled?: boolean
      start?: string
      end?: string
    }
  }) {
    void saveReminderPreferences(
      withReminderGlobals(reminderPreferences, changes),
    )
  }

  async function wipe() {
    if (!confirm('Delete ALL Opencycle data on this device? This cannot be undone.')) return
    setPublikBusy(true)
    setStatus('Deleting all Opencycle data on this phone…')
    // Sign out of publik too (the key is revoked, so a wiped phone leaves no live key). Lunara restarts below.
    await disconnectPublik(undefined, { returnToGate: false }).catch(() => undefined)
    await clearPhoneDataOutsideTheDatabase()
    await db.delete()
    location.reload()
  }

  return (
    <div className="page">
      <header className="settings-header">
        <h1>Settings</h1>
        <BugButton page="Settings" />
      </header>
      {/*
        The message shows at the bottom of the screen, above the tab bar, so it is
        on screen wherever the person tapped (blind test L5: "Ask again" showed its
        message at the top of a long page, off screen).
      */}
      {status &&
        createPortal(
          <div className="settings-toast" role="status">
            <span>{status}</span>
            <button type="button" onClick={() => setStatus(null)}>
              OK
            </button>
          </div>,
          document.body,
        )}

      <Section title="Goal">
        {(Object.keys(GOAL_LABELS) as Goal[]).map((g) => (
          <button key={g} className="setting-row" onClick={() => setGoal(g)}>
            <span>{GOAL_LABELS[g]}</span>
            <span style={{ color: 'var(--rose-500)' }}>{s.goal === g ? '●' : '○'}</span>
          </button>
        ))}
      </Section>

      <Section title="Personalize">
        <button className="setting-row" onClick={() => setTrackerCustomizeOpen(true)}>
          <span>Customize daily trackers</span>
          <span className="muted">reorder &amp; hide ›</span>
        </button>
        <button className="setting-row" onClick={() => setCycleReportOpen(true)}>
          <span>Cycle report &amp; patterns</span>
          <span className="muted">›</span>
        </button>
        {s.goal === 'pregnancy' && (
          <>
            <form
              className="setting-pregnancy-form"
              onSubmit={(event) => {
                event.preventDefault()
                const input = event.currentTarget.elements.namedItem('pregnancyDate')
                if (input instanceof HTMLInputElement) {
                  void setPregnancyDate(pregnancyMethod, input.value)
                }
              }}
            >
              <label className="setting-row setting-date-row">
                <span>Dating source</span>
                <select
                  name="pregnancyDatingMethod"
                  value={pregnancyMethod}
                  onChange={(event) =>
                    setPregnancyMethod(event.currentTarget.value as PregnancyDatingMethod)
                  }
                  aria-label="Pregnancy dating source"
                  style={{
                    maxWidth: '58%',
                    border: 0,
                    background: 'transparent',
                    color: 'inherit',
                    font: 'inherit',
                    textAlign: 'right',
                  }}
                >
                  {PREGNANCY_DATING_OPTIONS.map((option) => (
                    <option value={option.method} key={option.method}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="setting-row setting-date-row">
                <span>
                  {PREGNANCY_DATING_OPTIONS.find(
                    (option) => option.method === pregnancyMethod,
                  )?.dateLabel ?? 'Pregnancy date'}
                </span>
                <input
                  key={`${pregnancyMethod}-${s.pregnancyDating?.inputDate ?? ''}`}
                  name="pregnancyDate"
                  type="date"
                  min={pregnancyDateBounds(pregnancyMethod).min}
                  max={pregnancyDateBounds(pregnancyMethod).max}
                  defaultValue={
                    s.pregnancyDating?.method === pregnancyMethod
                      ? s.pregnancyDating.inputDate
                      : ''
                  }
                  aria-label="Date used for the pregnancy timeline"
                />
              </label>
              {s.pregnancyDating && (
                <div className="setting-row static-row">
                  <span>Current dating status</span>
                  <span className="muted">
                    {s.pregnancyDating.provisional
                      ? 'Provisional estimate'
                      : 'Clinician assigned'}
                  </span>
                </div>
              )}
              <button className="setting-row setting-date-save" type="submit">
                <span>Update pregnancy timeline</span>
                <span className="muted">Save</span>
              </button>
            </form>
            <button
              className="setting-row"
              disabled={!s.pregnancyDating}
              onClick={() => setPregnancyDetailOpen(true)}
            >
              <span>Pregnancy week &amp; checklist</span>
              <span className="muted">{s.pregnancyDating ? '›' : 'add dating source first'}</span>
            </button>
          </>
        )}
        {s.goal === 'ttc' && (
          <button className="setting-row" onClick={() => setTtcDetailOpen(true)}>
            <span>TTC daily guide</span>
            <span className="muted">›</span>
          </button>
        )}
        {s.goal === 'peri' && (
          <button className="setting-row" onClick={() => setPerimenopauseOpen(true)}>
            <span>Perimenopause timeline</span>
            <span className="muted">›</span>
          </button>
        )}
      </Section>

      <Section title="Privacy &amp; lock">
        <button className="setting-row" onClick={s.hasPin ? removePin : setPin}>
          <span>PIN lock</span>
          <span className="muted">{s.hasPin ? 'On — tap to remove' : 'Off'}</span>
        </button>
        {isNative && (
          <button className="setting-row" disabled={capabilityBusy} onClick={toggleBiometricLock}>
            <span>Biometric unlock</span>
            <span className="muted">
              {s.biometricLock
                ? 'On'
                : biometrics?.available
                  ? 'Available ›'
                  : 'Unavailable'}
            </span>
          </button>
        )}
        <div className="setting-row static-row">
          <span>Secret storage</span>
          <span className="muted">{vaultLabel}</span>
        </div>
      </Section>

      {isNative && (
        <Section title="Device health &amp; native services">
          {nativePlatform === 'ios' && (
            <button className="setting-row" disabled={capabilityBusy} onClick={importApplePeriods}>
              <span>Import period history from Apple Health</span>
              <span className="muted">{capabilityBusy ? 'Working…' : 'Up to 2 years ›'}</span>
            </button>
          )}
          <button className="setting-row" disabled={capabilityBusy} onClick={syncHealthData}>
            <span>
              {health?.platform === 'healthkit'
                ? 'Import other Apple Health data'
                : health?.platform === 'health-connect'
                  ? 'Import from Health Connect'
                  : 'Health data import'}
            </span>
            <span className="muted">
              {capabilityBusy
                ? 'Working…'
                : health?.available
                  ? health.authorization === 'granted'
                    ? 'Connected ›'
                    : health.authorization === 'requested'
                      ? 'Requested ›'
                      : 'Connect ›'
                  : 'Unavailable'}
            </span>
          </button>
          <div className="setting-row static-row">
            <span>Home-screen widget</span>
            <span className="muted">
              {widget?.available ? 'Available' : widget?.publisherAvailable ? 'Native extension pending' : 'Unavailable'}
            </span>
          </div>
          <p className="muted" style={{ padding: '8px 0' }}>
            Health imports are read-only, permission-scoped, and copied into your local Opencycle
            timeline. Manual entries are never silently replaced, and nothing is uploaded by this
            step.
          </p>
        </Section>
      )}

      <Section title="Your data &amp; encrypted backup">
        <button className="setting-row" onClick={exportPlain}>
          <span>Export a backup file</span>
          <span className="muted">›</span>
        </button>
        <button className="setting-row" onClick={exportEncrypted}>
          <span>Export encrypted</span>
          <span className="muted">›</span>
        </button>
        <button className="setting-row" onClick={() => fileInput.current?.click()}>
          <span>Import from file</span>
          <span className="muted">›</span>
        </button>
        <button className="setting-row" onClick={enableBackup}>
          <span>Encrypted cloud backup</span>
          <span className="muted">zero-knowledge ›</span>
        </button>
        <button className="setting-row" onClick={restore}>
          <span>Restore from backup</span>
          <span className="muted">›</span>
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json"
          hidden
          onChange={(e) => e.target.files?.[0] && onImportFile(e.target.files[0])}
        />
      </Section>

      <div className="reminder-settings-section">
        <div className="section-label" style={{ marginBottom: 4 }}>
          Local reminders
        </div>
        <div className="card reminder-console">
          <div className="reminder-console-heading">
            <div>
              <span className="reminder-kicker">QUIETLY ON YOUR DEVICE</span>
              <h3>{activeReminderCount ? `${activeReminderCount} active` : 'Your time, your rhythm'}</h3>
              <p>
                {isNative
                  ? 'No account or server is used to deliver these notifications.'
                  : 'Set your preferences here; the native iOS and Android shells deliver them.'}
              </p>
            </div>
            <span
              className={`reminder-status-pill ${
                s.profile.permissions.notifications === 'denied' ? 'is-blocked' : ''
              }`}
            >
              {reminderBusy
                ? 'Saving…'
                : !isNative
                  ? 'Local'
                  : s.profile.permissions.notifications === 'denied'
                    ? 'Blocked'
                    : activeReminderCount
                      ? 'Ready'
                      : 'Off'}
            </span>
          </div>

          <div className="reminder-privacy-controls">
            <label className="reminder-privacy-row">
              <span>
                <strong>Private previews</strong>
                <small>
                  {reminderPreferences.privatePreviews
                    ? 'Lock screens show one neutral sentence.'
                    : 'Use broad category wording, never results or predictions.'}
                </small>
              </span>
              <span className="reminder-switch">
                <input
                  type="checkbox"
                  checked={reminderPreferences.privatePreviews}
                  disabled={reminderBusy}
                  onChange={(event) =>
                    changeReminderGlobals({ privatePreviews: event.currentTarget.checked })
                  }
                  aria-label="Use private reminder previews"
                />
                <span aria-hidden="true" />
              </span>
            </label>

            <div className="reminder-quiet-block">
              <label className="reminder-privacy-row">
                <span>
                  <strong>Quiet hours</strong>
                  <small>Anything inside this window moves to the end time.</small>
                </span>
                <span className="reminder-switch">
                  <input
                    type="checkbox"
                    checked={reminderPreferences.quietHours.enabled}
                    disabled={reminderBusy}
                    onChange={(event) =>
                      changeReminderGlobals({
                        quietHours: { enabled: event.currentTarget.checked },
                      })
                    }
                    aria-label="Enable quiet hours"
                  />
                  <span aria-hidden="true" />
                </span>
              </label>
              {reminderPreferences.quietHours.enabled && (
                <div className="reminder-quiet-times">
                  <label>
                    <span>From</span>
                    <input
                      type="time"
                      value={reminderPreferences.quietHours.start}
                      disabled={reminderBusy}
                      onChange={(event) =>
                        changeReminderGlobals({
                          quietHours: { start: event.currentTarget.value },
                        })
                      }
                    />
                  </label>
                  <ArrowIcon direction="right" />
                  <label>
                    <span>Until</span>
                    <input
                      type="time"
                      value={reminderPreferences.quietHours.end}
                      disabled={reminderBusy}
                      onChange={(event) =>
                        changeReminderGlobals({
                          quietHours: { end: event.currentTarget.value },
                        })
                      }
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          <div className="reminder-plan-list">
            {REMINDER_DEFINITIONS.map((definition, index) => {
              const plan = reminderPreferences.plans.find(
                (candidate) => candidate.id === `settings-${definition.id}`,
              )
              if (!plan) return null
              return (
                <div
                  className={`reminder-plan ${plan.enabled ? 'is-enabled' : ''}`}
                  key={definition.id}
                  style={{ '--reminder-index': index } as React.CSSProperties}
                >
                  <span className="reminder-monogram" aria-hidden="true">
                    {definition.monogram}
                  </span>
                  <span className="reminder-plan-copy">
                    <strong>{definition.label}</strong>
                    <small>
                      {definition.detail} · {definition.cadence}
                    </small>
                  </span>
                  <label className="reminder-time-field">
                    <span className="sr-only">{definition.label} reminder time</span>
                    <input
                      type="time"
                      value={plan.localTime}
                      disabled={reminderBusy || !plan.enabled}
                      onChange={(event) =>
                        changeReminderPlan(definition.id, {
                          localTime: event.currentTarget.value,
                        })
                      }
                      aria-label={`${definition.label} reminder time`}
                    />
                  </label>
                  <label className="reminder-switch">
                    <input
                      type="checkbox"
                      checked={plan.enabled}
                      disabled={reminderBusy}
                      onChange={(event) =>
                        changeReminderPlan(
                          definition.id,
                          { enabled: event.currentTarget.checked },
                          event.currentTarget.checked,
                        )
                      }
                      aria-label={`${plan.enabled ? 'Disable' : 'Enable'} ${definition.label}`}
                    />
                    <span aria-hidden="true" />
                  </label>
                </div>
              )
            })}
          </div>

          <p className="reminder-footnote">
            Estimates, tests, and medication logs stay informational. A notification never confirms
            fertility, pregnancy, contraception protection, or a diagnosis.
          </p>
        </div>
      </div>

      {s.adult && (
        <Section title="AI assistant">
          <button className="setting-row" onClick={() => setAssistantOpen(true)}>
            <span>Open Opencycle AI</span>
            <span className="muted">
              {aiProvider === 'publik'
                ? hasPublik
                  ? 'publik API ›'
                  : 'connect publik API ›'
                : aiProvider === 'anthropic'
                  ? hasAnthropicKey
                    ? 'Anthropic connected ›'
                    : 'add Anthropic key ›'
                  : hasOpenAiKey
                    ? 'OpenAI key secured ›'
                    : 'add OpenAI key ›'}
            </span>
          </button>
          {aiProvider === 'publik' && hasPublik && <PlanUseMeter usage={publikUsage} className="microcopy" />}
          {(aiProvider === 'publik' ? hasPublik : aiProvider === 'anthropic' ? hasAnthropicKey : hasOpenAiKey) && (
            <button className="setting-row" onClick={removeAiKey} disabled={publikBusy}>
              <span>{aiProvider === 'publik' ? 'Disconnect publik API' : 'Remove saved credential'}</span>
              <span className="muted">›</span>
            </button>
          )}
          <p className="microcopy" style={{ padding: '4px 0 12px' }}>
            {DATA_STAYS_ON_PHONE} Before AI chat sends anything, it shows what goes to which provider and waits for your agreement.
          </p>
        </Section>
      )}

      <Section title="publik">
        {optionalGate && !signedIn && (
          <button className="setting-row" onClick={() => void signIn()}>
            <span>Sign in with publik</span>
            <span className="muted">›</span>
          </button>
        )}
        <button className="setting-row" onClick={() => void toggleUsageCounting()}>
          <span>Count my use</span>
          <span className="muted">{usageOn ? 'On ›' : 'Off ›'}</span>
        </button>
        {signedIn && (
          <button className="setting-row" onClick={() => void signOut()} disabled={publikBusy}>
            <span>Sign out</span>
            <span className="muted">{publikBusy ? 'Signing out…' : '›'}</span>
          </button>
        )}
        <button className="setting-row" onClick={() => void openPublikPage(publikSupportUrl())}>
          <span>Help and support</span>
          <span className="muted">›</span>
        </button>
        <button className="setting-row" onClick={() => void openPublikPage(publikPrivacyUrl())}>
          <span>publik privacy policy</span>
          <span className="muted">›</span>
        </button>
        <p className="microcopy" style={{ padding: '4px 0 12px' }}>
          {signedIn
            ? 'You signed in with publik. '
            : optionalGate
              ? 'Opencycle works without an account. Sign in with publik to use Opencycle AI. '
              : ''}
          Usage counting starts only after you sign in. When it is on, Opencycle tries to send publik
          only “app opened” and “still open”, with a random ID, the app version and the phone type.
          Usage counting never sends your logs, cycle dates or any other health data.
        </p>
      </Section>

      {updates.offered && (
        <Section title="Updates">
          <button className="setting-row" onClick={updates.check}>
            <span>Check for updates</span>
            <span className="muted">›</span>
          </button>
          <p className="microcopy" role="status">
            {updates.line}
          </p>
          <button
            className="setting-row"
            role="switch"
            aria-checked={updates.automatic}
            onClick={() => updates.setAutomatic(!updates.automatic)}
          >
            <span>Update automatically</span>
            <span className="muted">{updates.automatic ? 'On' : 'Off'}</span>
          </button>
          <p className="microcopy" style={{ padding: '4px 0 12px' }}>
            {updates.automaticDetail} Opencycle asks publikhq.com for the newest version. It sends nothing about you.
          </p>
        </Section>
      )}

      <Section title="Danger zone">
        <button className="setting-row" onClick={wipe} disabled={publikBusy} style={{ color: 'var(--red-500)' }}>
          <span>Delete all data</span>
          <span>›</span>
        </button>
        <button className="setting-row" onClick={() => void deleteAccount()} disabled={publikBusy} style={{ color: 'var(--red-500)' }}>
          <span>Delete account</span>
          <span>›</span>
        </button>
        <p className="microcopy" style={{ padding: '4px 0 12px' }}>
          Delete account deletes your publik account (for all publik apps) on publikhq.com. Opencycle
          first deletes its publik data on this phone and asks before it deletes any cycle data.
        </p>
      </Section>

      <p className="muted" style={{ textAlign: 'center', marginTop: 8, lineHeight: 1.5 }}>
        Opencycle is open source (AGPL-3.0). Not a medical
        device. Removing the app deletes its local history — keep an encrypted backup.
      </p>
      <details className="muted" style={{ marginTop: 4, lineHeight: 1.5 }}>
        <summary style={{ textAlign: 'center' }}>{THIRD_PARTY_NOTICE_TITLE}</summary>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{THIRD_PARTY_NOTICES}</pre>
      </details>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="section-label" style={{ marginBottom: 4 }} dangerouslySetInnerHTML={{ __html: title }} />
      <div className="card" style={{ padding: '0 16px' }}>
        {children}
      </div>
    </div>
  )
}
