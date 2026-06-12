'use client'

import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import { Check, Zap, Shield, Star, Building2, ArrowLeft } from 'lucide-react'

const PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    icon: Zap,
    price: '$49',
    period: '/mo',
    description: 'Perfect for small agencies just getting started.',
    color: 'text-blue-400',
    ring: 'border-blue-500/30 hover:border-blue-500/60',
    badge: 'bg-blue-500/10 border-blue-500/20 text-blue-400',
    features: [
      '5 team members',
      '10 managed accounts',
      'Account intelligence',
      'Shift management',
      'Revenue tracking',
      'Email support',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    icon: Star,
    price: '$99',
    period: '/mo',
    description: 'For growing agencies that need more power.',
    color: 'text-purple-400',
    ring: 'border-purple-500/40 hover:border-purple-500/70',
    badge: 'bg-purple-500/10 border-purple-500/20 text-purple-400',
    popular: true,
    features: [
      '25 team members',
      '50 managed accounts',
      'Everything in Starter',
      'Advanced analytics',
      'Spoofer tool',
      'Priority support',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    icon: Building2,
    price: 'Custom',
    period: '',
    description: 'Unlimited scale for large agencies.',
    color: 'text-emerald-400',
    ring: 'border-emerald-500/30 hover:border-emerald-500/60',
    badge: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    features: [
      'Unlimited team members',
      'Unlimited accounts',
      'Everything in Pro',
      'Custom integrations',
      'Dedicated support',
      'SLA guarantee',
    ],
  },
]

export default function UpgradePage() {
  const router = useRouter()

  return (
    <div className="flex min-h-screen bg-[#0a0c12]">
      <Sidebar />
      <main className="ml-60 flex-1 p-8">

        {/* Header */}
        <button onClick={() => router.back()}
          className="flex items-center gap-1.5 text-gray-500 hover:text-gray-300 text-sm mb-8 transition-colors">
          <ArrowLeft size={14} /> Back
        </button>

        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-500/10 border border-purple-500/20 rounded-full text-purple-400 text-xs font-semibold mb-4">
            <Shield size={11} /> Upgrade Your Plan
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">Choose your plan</h1>
          <p className="text-gray-400">Unlock more accounts, users, and features.</p>
        </div>

        <div className="grid grid-cols-3 gap-6 max-w-5xl mx-auto">
          {PLANS.map(plan => {
            const Icon = plan.icon
            return (
              <div key={plan.id}
                className={`relative bg-[#0f1117] border rounded-2xl p-6 transition-colors ${plan.ring} ${plan.popular ? 'border-purple-500/40' : 'border-[#1a1d2e]'}`}>

                {plan.popular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="px-3 py-1 bg-purple-600 text-white text-xs font-bold rounded-full shadow-lg">
                      Most Popular
                    </span>
                  </div>
                )}

                <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-4 ${plan.badge}`}>
                  <Icon size={18} />
                </div>

                <h2 className="text-white font-bold text-lg mb-1">{plan.name}</h2>
                <p className="text-gray-500 text-sm mb-4">{plan.description}</p>

                <div className="flex items-baseline gap-1 mb-6">
                  <span className={`text-3xl font-bold ${plan.color}`}>{plan.price}</span>
                  {plan.period && <span className="text-gray-500 text-sm">{plan.period}</span>}
                </div>

                <ul className="space-y-2.5 mb-6">
                  {plan.features.map(f => (
                    <li key={f} className="flex items-center gap-2 text-sm text-gray-400">
                      <Check size={13} className={plan.color} />
                      {f}
                    </li>
                  ))}
                </ul>

                <a href="https://t.me/luciannx2610" target="_blank" rel="noopener noreferrer"
                  className={`block w-full py-3 text-center font-semibold rounded-xl text-sm transition-colors
                    ${plan.popular
                      ? 'bg-purple-600 hover:bg-purple-700 text-white'
                      : 'border border-[#2a2d3e] hover:border-[#3a3d4e] text-gray-300 hover:text-white'
                    }`}>
                  {plan.id === 'enterprise' ? 'Contact Sales' : 'Get Started'}
                </a>
              </div>
            )
          })}
        </div>

        <p className="text-center text-gray-600 text-sm mt-8">
          Have a license key already?{' '}
          <button onClick={() => router.push('/activate')}
            className="text-purple-400 hover:text-purple-300 transition-colors">
            Activate it here
          </button>
        </p>
      </main>
    </div>
  )
}
