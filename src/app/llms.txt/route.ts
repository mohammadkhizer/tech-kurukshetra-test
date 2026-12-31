import { NextResponse } from 'next/server';
import { EVENTS_DATA } from '@/data/events';
import {
  SITE_URL,
  SITE_NAME,
  EVENT_YEAR,
  EVENT_VENUE_NAME,
  EVENT_VENUE_ADDR,
  CONTACT_EMAIL,
  SOCIAL,
} from '@/lib/seo';

export function GET() {
  const arenaLines = EVENTS_DATA.map(
    (e) => `- [${e.name}](${SITE_URL}/arenas/${e.slug}): ${e.category} (${e.type}) — ${e.description}`
  ).join('\n');

  const body = `# ${SITE_NAME} ${EVENT_YEAR}

> National Technical & Non-Technical Symposium organized by the B.Tech Department at SVGU (Sardar Vallabhbhai Global University), ${EVENT_VENUE_NAME}, ${EVENT_VENUE_ADDR}.

- Official Website: ${SITE_URL}
- Contact Email: ${CONTACT_EMAIL}
- Instagram: ${SOCIAL.tkInstagram}
- University: ${SOCIAL.svguSite}

## Key Pages
- [Home](${SITE_URL}/): Overview, countdown, featured arenas, and FAQs
- [Arenas](${SITE_URL}/arenas): All ${EVENTS_DATA.length} Tech & Non-Tech competitions
- [Register](${SITE_URL}/register): Online event registration
- [Timeline](${SITE_URL}/timeline): Event schedule and milestones
- [Announcements](${SITE_URL}/announcements): Official updates and deadlines
- [Contact](${SITE_URL}/contact): Organizer contact form
- [Feedback](${SITE_URL}/feedback): Participant feedback form

## Competitive Arenas
${arenaLines}
`;

  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}

