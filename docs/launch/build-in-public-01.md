# Build in Public, post 1 (Saturday morning)

Theme: the idea, and why small creators negotiate blind.
Status: draft for the user to post. Nothing here has been posted.

These drafts describe Saturday-morning status and are out of date: the app now runs end to end. Post them as written only on Saturday morning; otherwise use a later post.

The product name is not final, so these drafts don't use one. If you pick a name before posting, you can add it after "a tool", e.g. "a tool called [NAME]".

Facts behind the status line (checked Sat Dec 5, early morning, on the current local checkout): the path-finding, scoring and ranking code in `src/lib/graph` has 55 passing unit tests (`npm test`: 256 tests in 28 files, all passing), and the design system has its component gallery at `/dev/ui`. There are no working app pages yet, so the drafts say "no live demo yet".

## LinkedIn (160 words)

> I'm at HackAI 3.0 in Toronto this weekend, building solo until the Sunday 4 PM deadline.
>
> Small creators negotiate brand deals blind. Someone with 20K followers gets an offer and can't tell what the brand paid the last creator, how long that creator waited for the money, or whether the agency in their inbox is real. Big creators have managers who know this. Small creators have each other, but rarely know which friend of a friend already worked with that brand.
>
> So I'm building a tool that starts from the brand. It finds creators who have worked with it and the warmest path to each one through people you know, three hops at most. The person in the middle forwards a one-tap question, the insider answers, and you get talking points where every line cites who said it.
>
> Status this morning: path-finding and ranking work and have unit tests, and the design system is in place. No live demo yet.

## X, single post (255 characters)

> Small creators negotiate brand deals blind. They don't know what the brand paid others, how slowly it pays, or whether the agency is real. At HackAI 3.0 in Toronto I'm building a tool that finds creators who've worked with a brand and a warm path to them.

## X, optional 3-post thread

1/3 (220 characters)

> I'm at HackAI 3.0 in Toronto, building solo until Sunday 4 PM. A small creator gets a brand offer and has no idea what that brand paid the last creator, how long payment took, or whether the agency emailing them is real.

2/3 (273 characters)

> The plan: pick a brand, find creators who've worked with it, and find the warmest path to each through people you know (3 hops max). The mutual forwards a one-tap ask, the insider answers a few quick questions, and the answers become talking points that cite who said what.

3/3 (224 characters)

> Saturday morning status: path-finding and ranking work and have unit tests, and the design system is in place. Scoring and paths are plain code; the AI's job is turning answers into the brief. No live demo yet. More tonight.

Character counts were measured on the text inside the quotes. Re-check in the X composer if you edit.

## Visual to attach

One screenshot of the design gallery, cropped to the board mock-up ("3 insiders, 3 warm paths" with the "Warm paths" and "Talking points" panels).

How to capture it:

1. `npm run dev`, then open `http://localhost:3000/dev/ui` (the page only exists on the dev server unless `ENABLE_DEV_UI=true` is set for a build).
2. Browser at 100% zoom, window about 1440 px wide, bookmarks bar hidden, notifications off.
3. Crop to the board section under "The live board". Crop out the page header, which shows the working name from `src/config/brand.ts`, and the address bar.
4. Every person and brand on that page is invented sample data (for example "Lumen Skincare", "Sam Okafor", "Judge A"). Nothing real is shown, so no one needs to give consent for this image.

Caption or alt text:

> Design mock-up of the live board with invented sample data: a target brand, three creators who have worked with it, the warm path to each through mutual contacts, and a talking-points panel where every line has a citation mark.

If you post the screenshot, add one line to the post so nobody mistakes it for the working app: "Screenshot is the design system with made-up data, not the working app yet."

## Hashtags and tags

The event materials in `docs/HackAI_Context.md` don't name a hashtag. If the organizers posted one in Discord, add it. Otherwise post without hashtags. Tag the event account only if the organizers asked for that.

## Before posting

- [ ] Status line is still true when you post (if more has shipped, update it, but only with things that run).
- [ ] No product name in the post, or the name you picked.
- [ ] Screenshot cropped: no working name, no address bar, no tabs, no notifications.
- [ ] No real people or brands named or shown.
- [ ] No API keys, `.env.local` contents or terminal output in the image.
