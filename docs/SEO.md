SEO Plan

Goal: students find the fest and each event, then register. This is a specification. The current pages have not been reviewed.

Confirm first
[ ] One spelling: “Kurukhetra” or “Kurukshetra”
[ ] Production domain: [DOMAIN]
[ ] College and city: [COLLEGE], [CITY]
[ ] Fest dates and venue
Pages
Page	Title pattern
/	[Fest name] [Year] – Tech Fest at [College], [City]
/arenas	Events | [Fest name] [Year]
/arenas/[id] (confirm route)	[Event] | [Fest name] [Year], [College]

Each page needs a unique title and description, a canonical URL, one H1, an Open Graph image and server-rendered main content.

Technical
[ ] app/sitemap.ts lists public pages and every event
[ ] app/robots.ts links the sitemap
[ ] noindex on admin pages (robots.txt is not access control)
[ ] Remove the reported site-wide no-store header, keep it on admin and private API routes
[ ] Remove any leftover techaura26 references
[ ] Images have alt text and fixed dimensions
[ ] Test mobile speed on a production build, not npm run dev
Event structured data
One JSON-LD Event per event page.
Required: name, startDate, location with address.
Add where real: endDate, description, image, offers, organizer, eventStatus.
Never publish placeholder venues, dates, prices or prizes.
Validate with Google’s Rich Results Test. Appearance in search is not guaranteed.
Distribution
WhatsApp groups, Instagram, posters with QR codes, college website link.
Use a separate UTM source for each channel.
Measure
Search Console: indexing, queries, clicks.
Registrations by UTM source.