# Opencycle: reply to App Review and App Review notes (version 0.2.9)

Draft. Nothing here is sent to Apple. The owner pastes part 1 into the Resolution Center reply
of the rejected submission, and part 2 into App Store Connect > App Review Information > Notes.

Background: App Review rejected version 0.2.7 (build 106), then named "publik Lunara: Period
Tracker", on Nov 28 2026 under guideline 4.3(a) (similar to apps by other developers) and
guideline 3.1.1 (AI use bought outside the app). Version 0.2.8 (build 107) fixed 3.1.1 but was
never submitted. Version 0.2.9 adds the new name, icon, screenshots and listing text.

Every statement below was checked against the code on branch `opencycle-rename`.

---

## Part 1: Resolution Center reply

```
Hello App Review team,

Thank you for your review of version 0.2.7. We changed the app for both guidelines. This submission is version 0.2.9.

GUIDELINE 4.3(a)
We agree that the old name and icon were too close to other apps: several period trackers on the App Store use the name "Lunara" and a moon icon. We changed:
- Name: the app is now "Opencycle", with the subtitle "Open-source period tracker". The name under the icon is also "Opencycle".
- Icon: a new mark, an open ring. There is no moon in the icon or in the app.
- Screenshots: new screenshots of version 0.2.9 that show Opencycle's own screens: the privacy step of onboarding, the Today screen with its estimate, the AI agreement screen that lists what a message sends, the daily check-in, and the settings with the open-source notice and account deletion.
- Description, promotional text and keywords: new text.

What makes Opencycle different:
- Open source. The full code of the app is public: https://github.com/Blueturboguy07/lunara (GNU AGPL-3.0; the repository keeps the old project name). The cycle forecast began as a port of code from the open-source Mensinator project (MIT License). The app shows that notice at the end of Settings, and the repository has it in THIRD_PARTY_NOTICES.txt.
- Local-first. Cycle and health data stay on the iPhone unless the person turns on AI chat or encrypted backup. No developer server stores health data, and there is no cloud sync.
- No ads, no tracking, no in-app purchases and no paywall. All tracking features are free.
- Estimates show a range when the app is not sure, and the app explains how it read each day.
- The optional AI chat is for adults only. It asks first, shows exactly what a message sends, and sends only an anonymized summary.

GUIDELINE 3.1.1
Version 0.2.8 made these changes, and version 0.2.9 keeps them:
- The app reads the App Store storefront with StoreKit. AI use that is bought outside the app works only on the United States storefront.
- On every other storefront, and when the storefront is unknown, the app shows no plans, no prices, no purchase buttons or links, and no text that says where to buy. AI chat works only with the person's own Anthropic or OpenAI API key.
- On the United States storefront, there is exactly one link: "Get a plan on publikhq.com". It shows only under the message "AI features are not available on this account right now." It opens Safari, outside the app.
- "Sign in with publik" now shows publik's sign-in page inside the app. No browser opens for the sign-in. The sign-in has no plan screen and no prices.
- The app has no in-app purchases.

The App Review notes tell how to sign in with the demo account. If you have questions, we are glad to answer them.
```

---

## Part 2: App Review notes (App Store Connect > App Review Information > Notes)

Keep the Sign-In Information fields as they are (the demo account email and password are
already there). The notes text is below: 3,931 characters (3,972 if each line end counts as 2), under the 4,000-character limit.

```
WHAT CHANGED SINCE THE REJECTION OF 0.2.7
- Guideline 4.3(a): new name "Opencycle", new icon (an open ring, no moon), new screenshots and new listing text.
- Guideline 3.1.1: AI use bought outside the app works only on the US storefront (see PURCHASES).
- Sign in with publik opens inside the app. No browser opens.

WHAT THE APP DOES
An open-source period tracker (https://github.com/Blueturboguy07/lunara, AGPL-3.0). Logs, estimates and reports stay on this iPhone. The developer and publik store no health data. The optional encrypted backup goes only to a backup server address that the person types in; the app has no default address.

WHY SIGN-IN IS REQUIRED
publik (publikhq.com) is the developer's catalog of free apps. Every publik app links to the person's free publik account. Tracking needs no paid plan.
publik stores: the account email (and a name if Google, Apple or GitHub shares one), a random install ID and key, and use counts ("app opened", "still open") with app version and phone type. Settings > publik > Count my use turns the counts off. For AI, publik keeps billing records (model, token counts, cost) without content.
publik does not store: cycle data, health data, AI messages or AI answers.

HOW TO SIGN IN (demo account: see the Sign-In Information fields)
1. Open the app. Tap "Sign in with publik". publik's sign-in page shows inside the app.
2. Type the demo email. Tap "Use my password instead". Type the demo password. Tap "Sign in".
3. The sign-in page closes by itself within a few seconds. Onboarding starts.

TEST STEPS
4. Onboarding: enter a birth year of 2000 or earlier. Tap "Skip" or "Continue" on the other questions. Tap "Enter Opencycle".
5. Today: tap "Period" and log a flow; tap "How I feel" and log a symptom. Tap the calendar button at the top right: the next period and the fertile window show as estimates.
6. Learn tab > Opencycle AI card. Read "AI chat is optional". Tap "Turn on AI chat". Ask "When is my next period likely?". Under the answer, tap "Report this answer".
7. Settings: "Count my use", "Sign out", "Help and support", "publik privacy policy" and, under Danger zone, "Delete account". At the end: "Opencycle is open source (AGPL-3.0)" and the third-party notice.

AI CHAT
- Nothing is sent before "Turn on AI chat". "Not now" sends nothing.
- A message sends the question, the earlier messages of this chat (at most 16, each cut at 6,000 characters) and an anonymized cycle summary with relative days only. No name, email, birth date, notes or calendar dates.
- US storefront: it goes to publik, which sends it to the AI provider that answers (the agreement screen names them). With the person's own Anthropic or OpenAI key: from the phone to that provider. publik stores no message content.
- "Report this answer" opens publik's support page in an in-app Safari sheet, with only the app name and the reason.
- Under the chat: "AI answers can be wrong. They are not medical advice, diagnosis or emergency care."
- Messages about self-harm, bleeding in pregnancy or chest pain get a fixed safety answer on the phone, with no network call.

PURCHASES
No in-app purchases. The app reads the storefront with StoreKit. On the US storefront only, when the account has no AI use left, the app says "AI features are not available on this account right now." and shows one button, "Get a plan on publikhq.com", which opens Safari outside the app. Other or unknown storefronts: no publik AI, plans, prices, purchase links or text that says where to buy; AI chat works with the person's own key only.

ACCOUNT DELETION
Settings > Danger zone > Delete account. The app signs out, asks whether to also delete the cycle data on the phone, then opens publik's deletion page in an in-app Safari sheet.

NOT A MEDICAL DEVICE
Predictions are estimates. The app makes no diagnosis and is not contraception.

Opencycle is an iPhone app. On iPad it runs in iPhone compatibility mode.
```

---

## What the owner checks before sending

- The demo account in Sign-In Information still signs in, and it still has AI use left for
  step 6 on the US storefront. If it has none, step 6 shows "AI features are not available on
  this account right now." and the "Get a plan on publikhq.com" button. That is correct
  behaviour, but then the reviewer cannot try AI chat.
- App Store Connect: change the version of the rejected record from 0.2.7 to 0.2.9 (or make
  a new 0.2.9 version), select the 0.2.9 build after the upload, and change the name, the
  subtitle, the text and the screenshots from `docs/appstore/opencycle-listing.md`.
- The repository's GitHub description says "An alternative to Flo", and the repository has
  `docs/FLO_SCREEN_CATALOG.md`. The reply links to the repository. A reviewer can read these
  and see them as a copy of another app (4.3). Change the description and move or remove
  those research files before the reply goes out.
