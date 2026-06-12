import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Terms of Service – Trackify',
}

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-[#0a0c12] text-gray-300 py-16 px-6">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl font-bold text-white mb-2">Terms of Service</h1>
        <p className="text-gray-500 text-sm mb-10">Last updated: April 11, 2025</p>

        <section className="space-y-8">
          <div>
            <h2 className="text-lg font-semibold text-white mb-2">1. Acceptance of Terms</h2>
            <p className="text-sm leading-relaxed">
              By accessing or using Trackify ("the Service"), you agree to be bound by these Terms of Service.
              If you do not agree to these terms, please do not use the Service.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">2. Description of Service</h2>
            <p className="text-sm leading-relaxed">
              Trackify is an agency management dashboard that allows users to manage social media accounts,
              track revenue, schedule shifts, and connect third-party platforms such as Instagram and TikTok
              via official OAuth integrations.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">3. User Accounts</h2>
            <p className="text-sm leading-relaxed">
              You are responsible for maintaining the confidentiality of your account credentials and for
              all activities that occur under your account. You agree to notify us immediately of any
              unauthorized use of your account.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">4. Third-Party Integrations</h2>
            <p className="text-sm leading-relaxed">
              The Service integrates with third-party platforms including Instagram (Meta) and TikTok via
              their official APIs. By connecting these accounts, you authorize Trackify to access data
              permitted by those platforms' OAuth scopes solely to provide the Service's features.
              We do not store passwords for third-party accounts.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">5. Acceptable Use</h2>
            <p className="text-sm leading-relaxed">
              You agree not to use the Service to violate any applicable laws, infringe the rights of
              others, or breach the terms of any connected third-party platform. Misuse may result in
              termination of your account.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">6. Data & Privacy</h2>
            <p className="text-sm leading-relaxed">
              We collect and process data as described in our Privacy Policy. Data retrieved from
              connected social accounts is used solely to power the features you request and is not
              sold to third parties.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">7. Limitation of Liability</h2>
            <p className="text-sm leading-relaxed">
              The Service is provided "as is" without warranties of any kind. To the fullest extent
              permitted by law, Trackify shall not be liable for any indirect, incidental, or
              consequential damages arising from your use of the Service.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">8. Changes to Terms</h2>
            <p className="text-sm leading-relaxed">
              We reserve the right to modify these terms at any time. Continued use of the Service
              after changes are posted constitutes your acceptance of the updated terms.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white mb-2">9. Contact</h2>
            <p className="text-sm leading-relaxed">
              For questions about these Terms, please contact us through the app or at the email
              associated with your account.
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
