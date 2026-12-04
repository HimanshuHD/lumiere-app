# Lumiere

Lumiere is a web library and reader for EPUB, PDF, and plain-text books. Explore everything shared in Discover, save the books you want in My Library, and pick up where you left off.

[Open Lumiere](https://himanshuhd.github.io/lumiere-app/) · [Release notes](https://github.com/HimanshuHD/lumiere-app/releases) · [Project wiki](https://github.com/HimanshuHD/lumiere-app/wiki)

The hosted app runs as an invitation-only pilot. You can run a local copy with your own Supabase instance.

## What you can do

- Explore Featured Picks and category collections, or filter books by title, author, origin, and format.
- Upload your own files, keep them private or share them to Discover, and import eligible ebooks from supported OPDS catalogs.
- Save books to My Library, resume reading across sessions, and use bookmarks and a Reading List to keep track of books.
- Switch between light, dark, and system themes.

## Discover in light and dark

### Light theme

![Lumiere Discover in light mode with Featured Picks, category tiles, and book cards](docs/screenshots/discover-light.webp)

### Dark theme

![Lumiere Discover in dark mode with the same Featured Picks and book cards](docs/screenshots/discover-dark.webp)

Screenshots show the running app with demo data and a test account.

## Run locally

Install Node.js 24 and Docker, then run these commands from the repository root.

```sh
npm ci --include=dev
npm run supabase:start
npm run supabase:status
```

Copy [`.env.example`](.env.example) to `.env.local`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the local Supabase status output. Then start Vite.

```sh
npm run dev
```

See the [local setup guide](docs/development/local-setup.md) for demo content, local accounts, Google OAuth, and browser test setup.

## Built with

React, TypeScript, and Vite power the app. Supabase provides Auth, PostgreSQL, Storage, and Edge Functions. PDF.js and epub.js power the document readers. GitHub Actions validates the app and publishes it to GitHub Pages.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for issue reports, pull requests, and validation commands.

## License

Lumiere’s source code is available under the [MIT License](LICENSE). Third-party dependencies and imported books are governed by their own terms.
