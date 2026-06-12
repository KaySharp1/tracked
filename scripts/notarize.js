// macOS notarization — runs automatically after electron-builder signs the app.
// Required env vars (set in your CI or .env.local — never commit these):
//   APPLE_ID                  your Apple ID email
//   APPLE_APP_SPECIFIC_PASSWORD  app-specific password from appleid.apple.com
//   APPLE_TEAM_ID             10-char team ID from developer.apple.com/account
//
// If any env var is missing the script skips notarization with a warning
// so Windows / Linux builds are unaffected.

const { notarize } = require('@electron/notarize')

exports.default = async function notarizing(context) {
  if (context.electronPlatformName !== 'darwin') return

  const { APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID } = process.env
  if (!APPLE_ID || !APPLE_APP_SPECIFIC_PASSWORD || !APPLE_TEAM_ID) {
    console.warn('[notarize] Skipping: APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID not set.')
    return
  }

  const appName   = context.packager.appInfo.productFilename
  const appOutDir = context.appOutDir
  const appPath   = `${appOutDir}/${appName}.app`

  console.log(`[notarize] Submitting ${appPath} to Apple notary service…`)

  await notarize({
    tool:             'notarytool',
    appBundleId:      'com.trackify.app',
    appPath,
    appleId:          APPLE_ID,
    appleIdPassword:  APPLE_APP_SPECIFIC_PASSWORD,
    teamId:           APPLE_TEAM_ID,
  })

  console.log('[notarize] Notarization complete.')
}
