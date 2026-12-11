# Opencycle: App Store listing (version 0.2.9)

Draft for App Store Connect, app 6834997517 (bundle ID `app.lunara.mobile`, locale en-US).
Nothing here is in App Store Connect yet. The owner copies each field by hand.

Every claim below was checked against the code on branch `opencycle-rename` and against
`AGENTS.md`. The file or rule that proves each claim is in "Where each claim comes from" at
the end.

## Name (30 characters at most)

```
Opencycle
```

9 characters. If App Store Connect refuses the name, use `Opencycle Period Tracker`
(24 characters).

## Subtitle (30 characters at most)

```
Open-source period tracker
```

26 characters.

## Promotional text (170 characters at most)

```
Open-source period tracker. Your data stays on this iPhone unless you turn on AI chat or encrypted backup. No ads, no paywall, and estimates that explain themselves.
```

165 characters.

## Description (4,000 characters at most)

```
Opencycle is an open-source period and cycle tracker. Anyone can read its code on GitHub.

WHAT IS DIFFERENT
• Open source. The full code of the app is public on GitHub, under the GNU AGPL-3.0 licence.
• Your data stays on this iPhone unless you turn on AI chat or encrypted backup. No developer server keeps your health data, and there is no cloud sync.
• No ads. No in-app purchases. Tracking, trends, reports and guides are free. There is no paywall.
• Estimates that explain themselves. Opencycle shows a range when it is not sure, and it tells you how it read each day.
• You sign in once with a free publik account. publik does not store your cycle data.

TRACK
• Log period flow, symptoms, moods, discharge, sex and drive, fertility signs, digestion, movement and notes.
• See your next period and your fertile window as estimates.
• Choose a mode: understand my cycle, try to conceive, follow my pregnancy, or navigate perimenopause.
• Mark a daily check-in as complete. Patterns use only the check-ins that you marked complete.
• Read short articles about your cycle and your health.

UNDERSTAND
• See patterns in your cycles, symptoms and moods in Trends.
• Make a summary for your doctor. Print it or save it as a PDF.
• See your cycle at a glance in a Home Screen widget.

WORKS WITH APPLE HEALTH
• Import period history, basal body temperature, ovulation tests, weight, sleep and steps from Apple Health. Opencycle only reads this data. It never writes to Apple Health.

YOUR DATA, YOUR CONTROL
• Lock the app with a PIN or Face ID.
• Export a backup file, with optional encryption.
• Delete all data on this iPhone at any time in Settings.

OPTIONAL AI CHAT, FOR ADULTS ONLY
• Opencycle AI stays off until you turn it on.
• Before the first message, Opencycle shows what it will send. It sends your question and an anonymized summary of only the parts that you choose. It sends no name, email, birth date, notes or calendar dates.
• Chats are not saved. Opencycle AI forgets a chat when you close the app.
• You can use your own Anthropic or OpenAI API key.

PUBLIK ACCOUNT
Opencycle is part of publik, a catalog of free apps. When you are signed in, the app tells publik when it opens and every 30 minutes while it stays open, so that publik can count app use. It sends no health data. You can turn this off in Settings. You can also delete your publik account in Settings.

IMPORTANT
Opencycle is not a medical device. Predictions are estimates. Do not use them as birth control. The app does not give medical advice. Talk to a doctor before you make medical decisions.
```

2,585 characters.

## Keywords (100 characters at most, comma-separated)

```
menstrual,cycle,ovulation,fertility,pregnancy,perimenopause,ttc,pms,symptom,private,diary,mood,flow
```

99 characters. No competitor names. The words of the name and the subtitle (open, source,
period, tracker) are not repeated, because the App Store already searches them.

## What's New in 0.2.9 (4,000 characters at most)

```
Lunara is now Opencycle.
• A new name and a new icon: an open ring.
• Sign in with publik now opens inside the app. No browser opens.
• AI chat with publik works on the United States App Store. In every other country, AI chat works with your own Anthropic or OpenAI API key.
```

App Store Connect shows this field only after the first version is live. This is the first
version of the app on the App Store, so the field may not be there. Then leave it out.

## Screenshots (6.9-inch iPhone, 1320 x 2868)

From the workflow `Store screenshots` (`.github/workflows/store-screenshots.yml`), artifact
`opencycle-store-screenshots`. Recommended order (the App Store shows the first three in
search results):

1. `01-privacy.png`: the onboarding privacy step, "Your data stays on this phone unless you
   turn on AI chat or encrypted backup.", with Local / Off / Ask first.
2. `02-today.png`: Today, "Estimated ovulation in about 3 days" in the fertile window, and
   "Next period estimated in 17 days".
3. `04-ai-agreement.png`: "AI chat is optional": what a message sends, where it goes, and the
   switches for each part of the summary.
4. `03-log-sheet.png`: the daily check-in with flow and symptoms (Cramps and Bloating picked).
5. `06-settings-open-source.png`: "Count my use", "Sign out", "Delete all data", "Delete
   account" and "Opencycle is open source (AGPL-3.0)".

Extra choices: `00-welcome.png` ("Meet Opencycle", the open ring), `05-settings-privacy.png`
(goals and PIN lock; the simulator shows "Biometric unlock: Unavailable", so do not use it),
`07-calendar.png` (December: fertile window, predicted ovulation and predicted period),
`08-trends.png`.

The demo data in the screenshots is made by the flow: a period logged on Monday to Wednesday
of last week and a check-in today. The dates in the screenshots are the dates of the run. The AI screenshot uses a placeholder key; nothing is sent to a provider.

## App information that stays the same

- Category: Health & Fitness (no change).
- Privacy policy URL: https://publikhq.com/privacy (no change).
- Support URL: https://publikhq.com/report (no change).
- Age rating: 17+ (no change).
- App Privacy answers: no change. The data that the app collects did not change in 0.2.9.

## Where each claim comes from

| Claim | Proof in the code |
| --- | --- |
| Open source, AGPL-3.0 | `LICENSE`, `package.json` (`AGPL-3.0-only`), Settings line "Opencycle is open source (AGPL-3.0)" |
| Data stays on the phone unless AI chat or encrypted backup | `DATA_STAYS_ON_PHONE` (AGENTS.md rule), `content/articles.ts` |
| No cloud sync, no developer health database | onboarding privacy step ("No Opencycle account, advertising profile, or background cloud sync"), `lib/backup.ts` (backup only to the address the person enters) |
| No ads, no in-app purchases, no paywall | no ad or purchase SDK in `app/package.json` or `android/app/build.gradle`; the gate has no plan or purchase screen (AGENTS.md) |
| Estimates show a range and explain each day | `content/articles.ts` (uncertainty band), Today "See how Opencycle reads this day", onboarding "show when an estimate is uncertain" |
| Free publik account; publik stores no cycle data | `PublikGate`, App Review notes of 0.2.7 (what publik stores) |
| Tracker categories and modes | `db/taxonomy.ts`, `screens/LogSheet.tsx`, onboarding `GOALS` |
| Patterns use complete check-ins only | `engine/patterns.ts` |
| Doctor summary, print or PDF | `components/DoctorReport.tsx`, `native/reportExport.ts` |
| Home Screen widget | `ios/App/LunaraWidgetExtension` ("Cycle at a glance") |
| Apple Health: these six types, read only | `native/health.ts` (`SUPPORTED_HEALTH_DATA_TYPES`), Info.plist usage texts |
| PIN or Face ID, encrypted export, delete all | `components/PinLock.tsx`, `native/biometrics.ts`, `db/transfer.ts` (`encryptedExport`), Settings "Delete ALL Opencycle data" |
| AI off until turned on; what it sends | `lib/healthConsent.ts`, `lib/aiPayload.ts`, `lib/aiPrivacy.e2e.test.ts` |
| AI for adults only | `isAdultBirthYear()` in `lib/publikApi.ts` |
| Chats are not saved | `CHAT_NOT_SAVED` in `lib/chatHistory.ts` |
| Own Anthropic or OpenAI key | `components/AssistantScreen.tsx` |
| Use counting every 30 minutes, can be turned off | `lib/publik.ts` (telemetry), Settings > publik > "Count my use" |
| publik AI only on the US storefront | `lib/storefront.ts` (`publikCreditAllowed`) |

Words that the listing does not use, because they are not true or not allowed:
- "No account needed": the App Store build requires Sign in with publik before tracking
  (`PUBLIK_GATE_MODE=required`).
- "MIT-licensed": the app is AGPL-3.0. Only the code that the cycle forecast began from
  (Mensinator) is MIT; its notice is in `THIRD_PARTY_NOTICES.txt` and in Settings.
- "Data never leaves the phone": AGENTS.md forbids it. AI chat and encrypted backup send data.
- Prices, plans or "buy" words: App Store 3.1.1.
