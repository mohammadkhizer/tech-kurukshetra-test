import { buildPageMeta, EVENT_YEAR, SITE_NAME } from '@/lib/seo';

export const metadata = buildPageMeta({
  title: `Feedback | ${SITE_NAME} ${EVENT_YEAR}`,
  description: `Share your experience and feedback for ${SITE_NAME} ${EVENT_YEAR} at SVGU, Ahmedabad.`,
  path: '/feedback',
});

export default function FeedbackLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

