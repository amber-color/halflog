# halflog

Half blog, half microblog. Add a title and it's a post; leave it out and it's a note.

[日本語](README.ja.md)

Runs on Cloudflare Pages with D1 (text) and R2 (images). Nothing to build when you deploy. The interface is in Japanese for now.

## Features

- A visual editor with headings, bold, lists, quotes, links, code and undo. Switch to plain Markdown at any time; that is what gets saved
- Posts and notes in one timeline, with separate lists for each
- A permanent URL for everything: `/123` for notes, `/your-slug` for posts. Old addresses forward when a slug changes or a note becomes a post
- A picture page: every image as an endless grid of squares, each linking to its post
- The front page is a 3D map of posts that fills the screen: posts gather around the hashtag they share, links between posts join them. Drag to turn, pinch to zoom, tap a hashtag to go closer. Square dots hold pictures. A search turns the map from one find to the next. Turn it off in the settings for an ordinary timeline
- Pick a picture in the settings and it becomes the site's icon: in browser tabs, on phone home screens and beside the name
- A connector for Claude: ask it to post, edit, delete or search for you, or to change the site's settings and icon. Create the address in the settings and add it to Claude as a custom connector without sign-in. Anyone who has the address can post, so treat it like a password; the settings can replace it or switch it off
- Link cards: an address on a line of its own shows the page's title and picture, and YouTube videos play in place
- A calendar of each month, with photos on the days that have them
- Drafts, hashtags, search, RSS and link previews
- Image upload. Photos are resized in the browser, which also removes location data (GIFs are sent as they are)
- Light and dark themes

## Setup

1. Fork this repository.
2. In Cloudflare, create a D1 database and an R2 bucket. Any names will do.
3. Create a **Pages** project from your fork. Leave the framework and build command empty, and set the build output directory to `public`. The project name becomes `<name>.pages.dev`.
4. In the project's settings, add:

   | Type | Name | Value |
   |---|---|---|
   | D1 binding | `DB` | your database |
   | R2 binding | `MEDIA` | your bucket |
   | Secret | `ADMIN_PASSWORD` | 12 characters or more |
   | Variable (optional) | `TIMEZONE` | e.g. `Europe/Paris`; the default is `Asia/Tokyo` |

5. Redeploy so the settings take effect, then sign in at `/admin`. Tables are created on the first visit.

Never commit your password. To sign out every device, change `ADMIN_PASSWORD` and redeploy.

## Writing

`# heading`, `**bold**`, `` `code` ``, `- list`, `1. list`, `> quote`, `[text](url)`, `![alt](url)`, `---`, fenced code and `#hashtag`. A backslash keeps a symbol as it is (`\*`). Raw HTML is shown as text.

## Development

```sh
npx wrangler pages dev public --d1 DB --r2 MEDIA -b ADMIN_PASSWORD=local-password
node --test
```

`public/app.js` is built from `editor/` and committed, so deploying needs no build. After changing the editor or `src/markdown.js`:

```sh
cd editor && npm install && npm run build
```

## License

MIT. The editor uses [ProseMirror](https://prosemirror.net/), also MIT. The icons are from [Lucide](https://lucide.dev), ISC. See `public/licenses.txt`.
