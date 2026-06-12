import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Privacy Policy – Trackify',
}

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#0a0c12] text-gray-300 py-16 px-6">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl font-bold text-white mb-2">Privacy Policy</h1>
        <p className="text-gray-500 text-sm mb-10">Last updated: April 11, 2025</p>

        <section className="space-y-8">
          <div>
            <h2 className="text-lg font-semibold text-white mb-2">1. Information We Collect</h2>
            <p className="text-sm leading-relaxed">
              We collect information you provide directly (such as account details and agency data)
              and data retrieved from connected social media accounts via official OAuth APIs,
              limited to the scopes you authorize.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">2. How We Use Your Information</h2>
            <p className="text-sm leading-relaxed">
              Data is used solely to provide and improve the Trackify service — including displaying
              analytics, managing accounts, and powering dashboard features. We do not sell your
              data to third parties.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">3. Third-Party Platform Data</h2>
            <p className="text-sm leading-relaxed">
              When you connect Instagram or TikTok, we access only the data permitted by those
              platforms' OAuth scopes. This data is used to display information within the Service
              and is not shared externally. You can disconnect your accounts at any time from the
              Settings page.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">4. Data Storage & Security</h2>
            <p className="text-sm leading-relaxed">
              Your data is stored securely using Supabase infrastructure. OAuth tokens are encrypted
              at rest. We implement reasonable security measures to protect your information.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">5. Data Retention</h2>
            <p className="text-sm leading-relaxed">
              We retain your data for as long as your account is active. You may request deletion
              of your account and associated data at any time by contacting us through the app.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">6. Cookies</h2>
            <p className="text-sm leading-relaxed">
              We use essential cookies and session tokens to keep you logged in. We do not use
              tracking or advertising cookies.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">7. Your Rights</h2>
            <p className="text-sm leading-relaxed">
              You have the right to access, correct, or delete your personal data. To exercise
              these rights, contact us through the app or via the email on your account.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">8. Contact</h2>
            <p className="text-sm leading-relaxed">
              If you have questions about this Privacy Policy, please contact us through the app
              or at the email associated with your account.
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
