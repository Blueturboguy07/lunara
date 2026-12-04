/**
 * The app's name (founder decision, Dec 3 2026): "Opencycle" in the App Store,
 * inside the app and under the icon. It replaces "publik Lunara" (App Review
 * 4.3(a), Nov 28 2026: other period trackers use the name Lunara).
 *
 *   APP_NAME          index.html <title>, onboarding, notifications, the
 *                     Android app name (Settings > Apps, permission dialogs),
 *                     the app_name of publik's support page.
 *   HOME_SCREEN_NAME  iOS APP_DISPLAY_NAME (ios/App/Lunara.xcconfig), the Android
 *                     launcher label (title_activity_main) and the widgets.
 *
 * The App Store name itself is set in App Store Connect. These do not change,
 * because a change breaks installs, saved data or sign-in: the bundle ID and
 * Android package (app.lunara.mobile), the URL schemes, the publik app slug
 * (lunara), the database name, the storage keys and the repository name.
 * src/lib/nativeVersion.test.ts checks that the native files agree.
 */
export const APP_NAME = 'Opencycle'
export const HOME_SCREEN_NAME = 'Opencycle'
