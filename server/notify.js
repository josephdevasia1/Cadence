import { execFile } from 'node:child_process';
import { getSetting } from './db.js';

/**
 * Native desktop notifications, per platform.
 *
 * Deliberately dependency-free: every command used here ships with the OS.
 * Reminders are the whole point of the app running in the background, so this
 * must not quietly no-op on a platform we forgot about.
 */

/* ------------------------------- macOS ------------------------------- */

/** AppleScript string literals only need backslash and double-quote escaped. */
const osaEscape = (value) =>
  String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

function notifyMac({ title, subtitle, body, sound }) {
  const script = [
    `display notification "${osaEscape(body)}"`,
    `with title "${osaEscape(title)}"`,
    subtitle ? `subtitle "${osaEscape(subtitle)}"` : '',
    sound ? `sound name "${osaEscape(sound)}"` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return ['osascript', ['-e', script]];
}

/* ------------------------------ Windows ------------------------------ */

/** PowerShell single-quoted strings escape a quote by doubling it. */
const psEscape = (value) => String(value ?? '').replace(/'/g, "''");

/**
 * Tries a proper Windows toast first. The AppUserModelID has to be one that is
 * already registered or the toast is silently dropped — PowerShell's own ID is
 * the usual trick. Falls back to a tray balloon, which Windows 10/11 render as
 * a toast anyway, so something always shows.
 */
function notifyWindows({ title, subtitle, body }) {
  const heading = subtitle ? `${title} — ${subtitle}` : title;
  const script = `
$ErrorActionPreference = 'Stop'
$title = '${psEscape(heading)}'
$body  = '${psEscape(body)}'
try {
  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]
  [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType=WindowsRuntime]
  $tpl = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
  $texts = $tpl.GetElementsByTagName('text')
  [void]$texts.Item(0).AppendChild($tpl.CreateTextNode($title))
  [void]$texts.Item(1).AppendChild($tpl.CreateTextNode($body))
  $toast = [Windows.UI.Notifications.ToastNotification]::new($tpl)
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Microsoft.Windows.PowerShell').Show($toast)
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $icon = New-Object System.Windows.Forms.NotifyIcon
  $icon.Icon = [System.Drawing.SystemIcons]::Information
  $icon.BalloonTipTitle = $title
  $icon.BalloonTipText  = $body
  $icon.Visible = $true
  $icon.ShowBalloonTip(8000)
  Start-Sleep -Seconds 8
  $icon.Dispose()
}`.trim();

  return [
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
  ];
}

/* ------------------------------- Linux ------------------------------- */

function notifyLinux({ title, subtitle, body }) {
  const heading = subtitle ? `${title} — ${subtitle}` : title;
  return ['notify-send', ['--app-name=Cadence', heading, String(body ?? '')]];
}

/* ------------------------------ dispatch ------------------------------ */

let warnedUnsupported = false;

/*
 * The Electron shell installs its own notifier here, so a packaged desktop app
 * posts proper OS notifications instead of spawning a shell for each one.
 */
let override = null;
export function setNotifier(fn) {
  override = typeof fn === 'function' ? fn : null;
}

export function nativeNotify({ title, subtitle, body, sound = 'Glass' }) {
  if (!getSetting('nativeNotifications')) return;

  if (override) {
    try {
      override({ title, subtitle, body });
      return;
    } catch (err) {
      console.warn('[cadence] notifier failed, falling back:', err.message);
    }
  }

  let command;
  switch (process.platform) {
    case 'darwin':
      command = notifyMac({ title, subtitle, body, sound });
      break;
    case 'win32':
      command = notifyWindows({ title, subtitle, body });
      break;
    case 'linux':
      command = notifyLinux({ title, subtitle, body });
      break;
    default:
      if (!warnedUnsupported) {
        console.warn(`[cadence] no notifier for platform "${process.platform}"`);
        warnedUnsupported = true;
      }
      return;
  }

  const [bin, args] = command;
  execFile(bin, args, { windowsHide: true }, (err) => {
    if (err) console.warn('[cadence] notification failed:', err.message);
  });
}
