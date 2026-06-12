import { NextRequest, NextResponse } from 'next/server'
import { redditFetch } from '@/lib/reddit-auth'

interface RuleItem {
  shortName: string
  description: string
}

interface SubResult {
  name: string
  title: string
  description: string
  members: number
  activeUsers: number
  nsfw: boolean
  type: string
  url: string
  rules: RuleItem[]
  requiresVerification: boolean
  allowsPromo: boolean
  claudeScore: number | null
  claudeReason: string | null
  postingTip: string | null
}

async function redditGet(path: string) {
  const res = await redditFetch(path)
  if (!res.ok) throw new Error(`Reddit ${res.status}: ${path}`)
  return res.json()
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q')?.trim()
  if (!q) return NextResponse.json({ error: 'Missing q param' }, { status: 400 })

  try {
    // 1. Search subreddits
    const search = await redditGet(
      `/subreddits/search?q=${encodeURIComponent(q)}&limit=25&sort=relevance`
    )

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw: any[] = (search.data?.children ?? [])
      .map((c: any) => c.data) // eslint-disable-line @typescript-eslint/no-explicit-any
      .filter((s: any) => s.subreddit_type !== 'private') // eslint-disable-line @typescript-eslint/no-explicit-any
      .slice(0, 12)

    if (!raw.length) return NextResponse.json({ subreddits: [], query: q })

    // 2. Fetch rules for top 10 in parallel (best-effort)
    const rulesSettled = await Promise.allSettled(
      raw.slice(0, 10).map((s: any) => // eslint-disable-line @typescript-eslint/no-explicit-any
        redditGet(`/r/${s.display_name}/about/rules`)
          .catch(() => ({ rules: [] }))
      )
    )

    // 3. Build results
    const subreddits: SubResult[] = raw.map((s: any, i: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const rulesData = i < rulesSettled.length && rulesSettled[i].status === 'fulfilled'
        ? (rulesSettled[i] as PromiseFulfilledResult<any>).value // eslint-disable-line @typescript-eslint/no-explicit-any
        : { rules: [] }

      const rules: RuleItem[] = (rulesData.rules ?? []).map((r: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        shortName: r.short_name ?? '',
        description: (r.description ?? '').replace(/<[^>]+>/g, '').slice(0, 300),
      }))

      const ruleText = rules.map(r => `${r.shortName} ${r.description}`).join(' ').toLowerCase()
      const requiresVerification =
        s.subreddit_type === 'restricted' ||
        /verif|approved only|apply to post|approval required|must be approved|flair required|membership required|request to join/i.test(ruleText)

      const noPromo = /no self.?promo|no promotion|no advertising|no spam|no selling|no soliciting|promotional posts (are|not)|ban.*promo|only.*approved.*post/i.test(ruleText)
      const allowsPromo = !noPromo

      return {
        name:  s.display_name ?? '',
        title: s.title ?? s.display_name ?? '',
        description: (s.public_description ?? '').replace(/<[^>]+>/g, '').slice(0, 400),
        members:     s.subscribers ?? 0,
        activeUsers: s.active_user_count ?? 0,
        nsfw:        s.over18 ?? false,
        type:        s.subreddit_type ?? 'public',
        url:         `https://reddit.com/r/${s.display_name}`,
        rules,
        requiresVerification,
        allowsPromo,
        claudeScore:  null,
        claudeReason: null,
        postingTip:   null,
      }
    })

    // Sort by members desc
    subreddits.sort((a, b) => b.members - a.members)

    // 4. Claude ranking
    const apiKey = process.env.ANTHROPIC_API_KEY
    if (apiKey && subreddits.length > 0) {
      const prompt = `You are helping a content creator find the best subreddits for their niche: "${q}".

Subreddits (sorted by size):
${subreddits.map((s, i) => `${i + 1}. r/${s.name} — ${s.members.toLocaleString()} members, ${s.activeUsers} active
   Description: ${s.description.slice(0, 150)}
   Type: ${s.type}${s.requiresVerification ? ' | ⚠️ Verification/approval required' : ''}${!s.allowsPromo ? ' | 🚫 No self-promo' : ' | ✅ Promo allowed'}
   Rules summary: ${s.rules.slice(0, 3).map(r => r.shortName).join(' / ') || 'None found'}
`).join('\n')}

For each subreddit return a JSON array in the same order. Each object:
{
  "score": 1-10,      // how valuable for posting in this niche (size + activity + rules leniency)
  "reason": "...",    // one sentence why
  "postingTip": "..."  // one actionable tip to avoid getting banned there
}

Only return the JSON array.`

      try {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 1500,
            messages: [{ role: 'user', content: prompt }],
          }),
        })
        if (res.ok) {
          const d = await res.json()
          const raw = (d.content?.[0]?.text ?? '[]').trim()
          // Strip markdown code fences Claude sometimes wraps around JSON
          const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
          const jsonText = stripped.startsWith('[') ? stripped : stripped.slice(stripped.indexOf('['))
          const scores = JSON.parse(jsonText)
          scores.forEach((item: any, i: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
            if (subreddits[i]) {
              subreddits[i].claudeScore  = item.score ?? null
              subreddits[i].claudeReason = item.reason ?? null
              subreddits[i].postingTip   = item.postingTip ?? null
            }
          })
        }
      } catch (e) {
        console.error('Claude ranking failed:', e)
      }
    }

    return NextResponse.json({ subreddits, query: q })
  } catch (err) {
    console.error('Subreddit finder error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
