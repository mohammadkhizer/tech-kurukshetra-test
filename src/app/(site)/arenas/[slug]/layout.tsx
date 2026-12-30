import type { Metadata } from 'next';
import { dbConnect } from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { EVENTS_DATA } from '@/data/events';
import { buildPageMeta, EVENT_YEAR, SITE_NAME } from '@/lib/seo';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  let event: { name?: string; description?: string; bannerImage?: string; imageUrl?: string } | null = null;

  try {
    const conn = await dbConnect();
    if (conn) {
      event = await Event.findOne({ slug }, 'name description bannerImage imageUrl').lean() as typeof event;
    }
  } catch {
    // Fall back to static seed metadata
  }

  if (!event) {
    event = EVENTS_DATA.find((e) => e.slug === slug || e.id === slug) || null;
  }

  if (!event?.name) {
    return buildPageMeta({
      title: `Arena | ${SITE_NAME} ${EVENT_YEAR}`,
      description: `Explore competitive arenas at ${SITE_NAME} ${EVENT_YEAR}, SVGU Ahmedabad.`,
      path: `/arenas/${slug}`,
    });
  }

  return buildPageMeta({
    title: `${event.name} | ${SITE_NAME} ${EVENT_YEAR}, SVGU`,
    description: event.description || `Compete in ${event.name} at ${SITE_NAME} ${EVENT_YEAR}.`,
    path: `/arenas/${slug}`,
    ogImage: event.imageUrl || event.bannerImage || undefined,
  });
}

export default function ArenaSlugLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

