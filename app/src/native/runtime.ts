import { App as NativeApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { Keyboard } from '@capacitor/keyboard'
import { SplashScreen } from '@capacitor/splash-screen'
import { StatusBar, Style } from '@capacitor/status-bar'

export const isNative = Capacitor.isNativePlatform()
export const nativePlatform = Capacitor.getPlatform()

/**
 * Keep the React application platform-agnostic while the native shells own
 * operating-system concerns. Every call is guarded so the browser build
 * remains a useful development surface.
 */
export async function initializeNativeRuntime(): Promise<void> {
  document.documentElement.dataset.runtime = isNative ? nativePlatform : 'web'
  if (!isNative) return

  // Android's web view tells the page the height of the status bar from version 140 on. With an older
  // one (Android 9 and older stay on 138) the page must start under the bar. If not, the bar covers
  // the top of the page, and the page does not get smaller when the keyboard opens.
  const chrome = Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1])
  await Promise.allSettled([
    StatusBar.setStyle({ style: Style.Light }),
    StatusBar.setOverlaysWebView({ overlay: !(chrome < 140) }),
    Keyboard.setAccessoryBarVisible({ isVisible: true }),
  ])

  await NativeApp.addListener('backButton', ({ canGoBack }) => {
    if (PublikReport.closeReport()) return
    if (canGoBack) history.back()
    else void NativeApp.minimizeApp()
  })

  // "Report a Bug" in the menu of the app's icon (AppDelegate.swift, ReportShortcut.java). Capacitor
  // keeps the call until this listener is there, so it also works when the app was closed.
  await NativeApp.addListener('appUrlOpen', ({ url }) => {
    if (url === 'publik-report://open') PublikReport.openReport()
  })

  await SplashScreen.hide({ fadeOutDuration: 260 })
}

export async function nativeTap(style: ImpactStyle = ImpactStyle.Light): Promise<void> {
  if (!isNative) return
  await Haptics.impact({ style }).catch(() => undefined)
}
