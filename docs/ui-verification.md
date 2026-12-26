# Telegraph Hill UI verification

Start a disposable journal with `npm run ui:sandbox`. This creates a temporary SQLite database outside the checkout, runs the migration, inserts two made-up accounts and expiring database sessions, and starts Next on **127.0.0.1:3187** with throwaway OAuth settings. It never needs Google sign-in or an environment file. Stop the sandbox with Ctrl-C; it signals only the child it started.

In another terminal run `npm run test:ui`. Chrome must be installed. The tests use one browser worker, authenticate with the disposable sessions, and seed journal content through the real API. They cover onboarding, names and ordering, writing/editing/delete undo, search, pin/archive/restore, preferences, exports, and import preview.

Set `SELFTALK_SCREENSHOTS` to an absolute output directory outside the repository to save the Wall/Dusk screenshot matrix. The responsive test checks 1440, 1024, 768, 390, and 320 CSS pixels. Screenshots are saved at 1440 and 390 for Chat, Library, Sides, Empty, Welcome, and Settings. Actions, Keyboard and Search are checked at each width as well; First run has its own responsive check. The script does not contact a deployed app.

`node scripts/render-design.mjs <exported-board-folder> <output-folder>` renders supplied design HTML for local visual comparison without fetching a private canvas.

Fonts are self-hosted Latin variable WOFF2 subsets from Fontsource, with the original SIL Open Font Licences beside them in `public/fonts`. Bricolage Grotesque is for headings; Figtree is for interface and message text. Runtime font requests stay on the app origin.
