# Ornate Chess

Ornate Chess is a chess application that runs in the browser. You can play the bot, play a person on the same device, solve puzzles, browse openings, practise endgames, and play online. Online games are checked by the server. Bullet, Blitz, and Rapid each have their own rating. Games against the bot do not change those ratings.

The app is live at [ornate-chess.netlify.app](https://ornate-chess.netlify.app/). The hosted copy has no account server yet, so the online features show as offline there.

Copyright (C) 2026 mtb-coding

This program is free software under the GNU General Public License, version 3. You can redistribute it and change it under the terms of that licence. The full text is in [LICENSE](LICENSE). There is no warranty.

## Run it on this computer

The pages are static files. Node.js 22.13 or newer is required for the account server.

Double-click `start.bat`. It installs the server libraries the first time, starts the account server on `http://127.0.0.1:8488`, starts the worker that saves backups and reviews finished games, and serves the pages at `http://localhost:8002/`. The app opens in the browser. If a part is already running, that part is left as it is.

To start one part by itself: `npm install` inside `server`, then `node server/index.mjs`, `node server/worker.mjs`, or `powershell -ExecutionPolicy Bypass -File serve.ps1`.

The account database is created at `server/data/ornate.sqlite`. That folder is not part of the source distribution. The page server sends only `index.html`, `sw.js`, `manifest.webmanifest`, `LICENSE`, `src/` and `assets/`, so the database and the server code cannot be fetched from it.

To run every test, use `scripts/check.sh`. It prints only the failures. Add `--node` to skip the browser tests.

Creating an account saves an email address. A password change, a forgotten-password reset, and a replacement of that address each send a confirmation code only to the address already saved. The password or the address changes only after that code is entered. To send the message, set `ORNATE_SMTP_HOST`, `ORNATE_SMTP_PORT` (587 for STARTTLS, or 465 for implicit TLS), `ORNATE_SMTP_USER`, `ORNATE_SMTP_PASS`, and `ORNATE_SMTP_FROM` before starting the account server. Without those settings the message is saved in `server/data/outbox`. A signed-in password or email change shows that code on the account page only when `ORNATE_DEV_CODES=1`, or when that variable is unset, the socket address is this machine, `ORNATE_TRUST_PROXY` is not `1`, and the request has no `X-Forwarded-For` header. Set `ORNATE_DEV_CODES=0` to hide it. A forgotten-password reset does not show the code. Extra browser origins can be added with `ORNATE_ALLOWED_ORIGINS`, as a comma-separated list. Set `ORNATE_TRUST_PROXY=1` only when a reverse proxy sets `X-Forwarded-For`.

## Chess engine

The included engine is Stockfish.js 19, a single-threaded lite build by Chess.com, based on Stockfish by the Stockfish developers. Ornate Chess uses those files unchanged. Their licence is `src/vendor/stockfish/COPYING.txt`.

- Stockfish source: <https://github.com/official-stockfish/Stockfish>
- Source of this build: <https://github.com/nmrugg/stockfish.js>

Stockfish is a trademark of the Stockfish team. Ornate Chess is not a Stockfish product.

The opening names shipped with the app come from the Lichess chess-openings collection, which is dedicated to the public domain under CC0-1.0.
