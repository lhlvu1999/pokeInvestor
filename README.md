# Poke Investor

Profit tracker for Pokemon sealed products and graded cards. Log buys and
sells; the app tracks holdings, cost (first-in-first-out or average, your choice),
realized and unrealized profit, and values what you hold with live market prices.
Around that sit analytics, a card and set catalogue, alerts, backups and an
optional login.

**Finding your way:** on a computer everything is in the sidebar, grouped by area; groups fold, and the app
remembers which. On a phone a bar along the bottom has Home, Cards, Crypto and Reports, and **Menu** opens the
rest. The search box (⌘K) finds pages as well as items. **Home** opens with your net worth, cards and
crypto added up in your display currency, when you hold both. The list of pages is in `src/lib/calc/nav.ts`.

What is in it, by area:

- **Cards:** items (with pictures, tags, sell targets and price floors), watchlist,
  offer builder, share snapshot, history, stock count, import (CSV and screenshots).
- **Crypto:** coins you hold or watch, in US dollars (see Crypto below).
- **Card reports:** returns and a comparison with the market, what you paid against the market
  price when you bought and where in its range you bought and sold, exposure (with how long you have
  held your stock and how fast it has been selling), graded slabs against raw cards, a yearly sales
  report with a tax-friendly CSV, stock on any day, and set and market insights from the catalogue.
- **Catalogue:** English and Japanese sets with sealed and card prices and history
  (TCGCSV), set insights, a release calendar, linking your items to it.
  New items are linked as you add them: the New item form and the transaction
  picker suggest catalogue matches, and a clear match is linked automatically.
  **Catalogue → Link items** (`/catalog/links`) also lists items you no longer hold (after the ones
  you do): the daily sync only links what is held, so something sold before it could be linked stays
  out of the Buying and Selling reports and the returns by set until you tick and save its link here.
  The checklist counts them ("Link N sold-out products to the catalogue") while any are left; slabs and
  items you have marked not in the catalogue are not counted.
- **Pipeline** (separate Python service): YouTube insights, catalogue sync and
  linking, price alerts via webhook (buy targets, sell targets, price floors), and a
  weekly summary. See `pipeline/README.md`.
- **Settings and admin:** display currency, cost method, backup and restore,
  schema sync, bulk tools, and a **setup checklist** (`/settings/checklist`) of the
  few things only you can do (backup, unexplained ₫0 sales, unmatched slabs,
  pictures, price freshness, past exchange rates, eBay keys, login), each checked against your data.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- Tailwind v4
- Postgres 16 (via Docker)
- Drizzle ORM + Drizzle Kit (migrations)
- Zod (input validation)
- Vitest (unit tests for business logic)

## Prerequisites

- Node.js 22.9+
- Docker Desktop (Windows: enable WSL 2 during install)

## First-time setup

Make sure **Docker Desktop is running** (Windows: install with WSL 2 enabled;
macOS: launch the Docker Desktop app and wait for the whale icon to settle).
Then, in the project directory:

```bash
npm install
npm run setup       # creates .env, starts Postgres, migrates and brings the schema fully up to date
npm run dev
```

Open <http://localhost:3000>.

For a clean demo with sample Charizard / Pikachu data, use
`npm run setup:fresh` instead of `npm run setup`.

## Day-to-day

| Command                              | What it does                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run setup`                      | One-shot: create `.env`, start Postgres, migrate, and bring the schema fully up to date                                                           |
| `npm run setup:fresh`                | `setup` + wipe & reseed with demo data                                                                                                            |
| `npm run dev`                        | Start the Next.js dev server                                                                                                                      |
| `npm run build`                      | Production build                                                                                                                                  |
| `npm test`                           | Run Vitest unit tests                                                                                                                             |
| `npm run db:generate`                | Generate a new SQL migration from `schema.ts`                                                                                                     |
| `npm run db:migrate`                 | Apply pending migrations, then bring the schema fully up to date (the same idempotent statements as the admin page's "Sync schema") and verify it |
| `npm run check:schema`               | List any table or column the code expects but the database lacks (read-only)                                                                      |
| `npm run wifi`                       | Serve the app to the other devices on your Wi-Fi; needs a password (see Use it on your Wi-Fi) |
| `npm run claude:login`               | Sign the app in to Claude for the "Ask Claude" boxes on the crypto pages (see Crypto)          |
| `npm run backup`                     | Write a backup file to `~/PokeInvestorBackups` and keep the newest 30 (see Backups)                                                               |
| `npm run refresh-prices`             | Refresh market prices for what you hold, without the web app (see Refreshing prices on a schedule)                                                |
| `npm run smoke`                      | With the app running, visit every page and download and report any that fail (read-only)                                                          |
| `npm run db:seed`                    | Wipe & reseed with demo data                                                                                                                      |
| `npm run db:studio`                  | Browse the DB in Drizzle Studio                                                                                                                   |
| `npm run db:reset`                   | **Erases all data**: drops the Postgres volume, recreates it, migrates                                                                            |
| `npm run db:reset:demo`              | `db:reset` followed by the demo seed                                                                                                              |
| `npm run lint` / `npm run typecheck` | ESLint / the TypeScript compiler, on their own                                                                                                    |
| `npm run test:watch`                 | Vitest in watch mode                                                                                                                              |
| `npm run check:vision`               | Test your screenshot-import model on made-up screenshots (see `.env.example`)                                                                     |
| `docker compose up -d`               | Start Postgres                                                                                                                                    |
| `docker compose down`                | Stop Postgres (data persists in volume)                                                                                                           |

Before you trust a change:

```bash
npm run check    # type-check, lint, all TypeScript tests, then the pipeline's tests and lint
npm run smoke    # with the app running: visits every page and download, read-only
                 # (set SMOKE_PASSWORD if you turned the login on)
```

## Access (optional login)

By default the app has no login, which is fine on your own computer. If it can
be reached by anyone else (a server, a shared network), set `APP_PASSWORD` in
`.env` and restart: every page, API call and action then needs a signed-in
session, and a **Sign out** button appears in the header. There is one password
and no accounts. See `.env.example` for the details, including
`APP_SESSION_SECRET` and why you want HTTPS.

- A password shorter than 8 characters keeps the app **locked** with an
  explanation, rather than quietly open.
- Wrong passwords are slowed down and limited per address.
- The pipeline talks to the database directly, so it is not affected. Anything
  of your own that calls the app's API (a script, `curl`) needs the session
  cookie, or should go through the login first.
- Without a password the app still refuses requests addressed to a public domain
  name, which is how a web page can attack a local app (DNS rebinding). It answers
  on `localhost`, your own network addresses and plain machine names; list any
  other name in `APP_ALLOWED_HOSTS`.
- Anything that changes data (restore, login, ask) refuses requests made by
  another website on your behalf, login or not.
- This is a gate for one person, not a multi-user system.

## Reading the History list

**History** lists every transaction, newest first, and filters by item, type, funding, kind of product, name and a range
of days (**from** and **to**, both included, by the dates as your browser shows them; `?from=2026-08-01&to=2026-11-30`
in the address). Above the lines a strip adds up the ones on show: units bought and what they cost,
units sold, what came in and the profit on them, and the units that left as a gift, a loss or an opened
pack with what they cost, so "what did I spend on Black Bolt ETBs in November" is one filter away. When the lines hold both purchases and sales, "Net cash" is what came in less what was paid.
Amounts in different currencies are added up on their own line. The sales figure counts real sales
only; the write-off of a lost or gifted unit is shown beside it rather than folded in, so the profit
can differ from the dashboard's realized profit by exactly those write-offs.
**Combine repeats** (on by default; `?combine=0` in the address turns it off) folds transactions that
are the same product, direction and reason, in the same currency, on the same day, at the same price
per unit, with the same note and funding, into one line marked "×32" with the units, money and (for
sales) profit added up. Logging a box at a time otherwise puts dozens of identical lines in a row. A
folded line expands with **Show all**, and every transaction under it keeps its own edit and delete.
Ticking a folded line ticks all of its transactions (the box shows a dash when only some are
ticked), so the bulk **Change date** works on a whole run. A "day" is the day in your browser's time
zone, the same one the list prints, so folding happens once the page has loaded in the browser.

## Profit on each sale

**History** shows what each sale made in a **Profit** column (under the amount on a phone):
what it brought in less what the units that left cost, with the margin on that cost
("+₫7,075,000, +67.4%"). The cost comes from the same replay the totals use, with the cost
method you chose in Settings (FIFO takes the oldest units first), so the profits of all your
sales add up to the realized profit on the dashboard. A gift, loss or opened pack shows the cost
written off as a negative. The profit of an earlier sale can change when you add or edit a
purchase or sale dated before it, because which units it drew on changes with it.

## Units you hold, purchase by purchase

An item bought more than once shows a **Units you hold** card above its transaction history: each
batch still held, with its date and age, how many units are left, what they cost each, and what
that batch would gain or lose at today's market price. One average cost hides that a box bought
early and cheap and one bought near a peak are different positions. Purchases made the same day
at the same cost each are merged into one line (an import of one-at-a-time buys would otherwise
list the same line dozens of times). The card is the inventory the replay actually holds, so a
batch gain is its units at the market price less the cost they carry, and the gains add up to the
item's unrealized profit to within rounding. Under FIFO the oldest batch is marked **sells first**,
because that is the cost the next sale books; under the average method every unit carries the pool's
average and the card says so. Purchases still on the way are not held yet and are not listed. It is
hidden when everything came in one batch, and when the market price is in another currency the
gain column is left out.

The **Items** list puts what matters first: market price, **Worth** (the units you hold at that price),
unrealized profit, then **Cost** (what those units cost) and the rest. It shows your eight most-used tags, with
the others behind "+N more", and the jobs you do now and then are in the ⋯ menu.

The **Items** list has an **Oldest** column (and a "Oldest stock" choice in the phone sort menu): how
long the oldest unit still held has been held, with its purchase date on hover. Click the header to put
the longest-held stock first. Which unit is oldest follows your cost method, as on the card above; an
item with nothing held shows a dash and sorts last.

Beside the market price, an **In range** column shows where each held item's catalogue price stands in
its last 90 days (a bar from the low to the high and the percentage, the same measure as the Selling
report and the dashboard's "Near the top of their range"), for items linked to the catalogue with a
price from the last week; others show a dash and sort last. Click the header to put the items highest
in their range first (the phone sort menu has "Position in range"). It says where a price is, not
whether to sell.

A strip above the list adds up the items in view, whatever the search, status and tag filters leave:
how many are held, their cost, what they are worth, the unrealized gain (with its percentage on the
items that have a price), the realized profit and the total. It uses the same sums as the
dashboard, so with nothing filtered it matches the dashboard's figures, and with one tag on it
matches that tag's row (items with no market price are counted in the cost and flagged as unpriced).

A **kind** filter (all kinds, booster boxes, Elite Trainer Boxes, bundles, cases, tins, blister packs,
calendars, collections, other) narrows the list by what sort of product an item is, read from its
name; it is kept in the address (`?kind=etb`) and the strip above follows it, so "what do I hold in ETBs"
is one choice away.

### Your trades on the price chart

On an item's page the **Price history** chart also shows where you got in and out: a blue ▲ for
each day you bought and an amber ▼ for each day you sold, placed at the price per unit you paid
or got (a run of buys on one day is one mark at their average, larger from five units), and a
dashed line at the average cost of what you still hold, so you can see at a glance whether the
price is above or below it. Gifts, losses and opened packs are not marked, since they have no
price. Prices are often tracked for only part of the time you have held something, so a trade
outside the dates the chart covers sits at its left or right edge as an outline (△), with its
real date in the tooltip, instead of squeezing the price line into a sliver. The chart leaves
the marks and the cost line out when the prices are in a different currency from your trades.

### What each month's buying turned into

**Analytics → Returns** starts with a table of what the money you put in has turned into, grouped
by **month bought**, **kind of product** or **set** (the pills at its top; the choice is in the
address, `?group=kind`, and carries across the position table's basis pills below). For each group:
what its purchases cost ("Put in"), what the units sold from them brought in, what the units still
held are worth at today's market price, and the gain on the money put in. Units are followed from
the purchase they came from, so a sale in November of a box bought in March counts towards March;
which purchase a sale drew on is your cost method's choice (under the average method the oldest
units go first). Units paid for and not yet received, and items with no market price, are counted at
what they cost and flagged "at cost". Whichever grouping, the gains add up to your total profit, the
money put in to what you have spent, and the units to what you have bought. A kind comes from the
catalogue's name for the product when the item is linked, else from the item's own name; an item not
linked to the catalogue has no set and sits in "Not linked to the catalogue". Unlike the Exposure
page's splits, which are of what you hold, these include what you have sold. It says how each group's
buying has done, not how good a buyer you were: an earlier month has had longer, and a rising or
falling market lifts or sinks every group together.

## Looking back at what you paid

**Analytics → Buying** (`/analytics/buying`) is the buying side of the Realizable report. It compares
each purchase with the market price on the day you bought, and shows where in its recent range that
price stood.

- **What you paid against the market price.** For each purchase that cost something, the cost per unit
  (shipping included, the figure the cost basis uses) over the price per unit that day: a price the app
  had stored for that item in the 14 days before (eBay, SNKRDUNK, TCGplayer, PriceCharting), or, for items
  linked to the catalogue, TCGplayer's catalogue price on the day (at most 7 days old). The catalogue
  goes back to early 2024, so this reaches purchases from before price tracking began. It reports the
  middle ratio and the range the middle half fall in, the same gap weighted by money (when the
  purchases share one currency), a quarter-by-quarter table, a table by kind of product (booster boxes,
  Elite Trainer Boxes, bundles, cases, tins, blister packs, calendars, collections, worked out from the item's
  name), and the purchases furthest under and over
  the price. One-at-a-time buys of one product on one day at one price count as **one purchase** (in
  the figures, the counts and the lists), so one afternoon of logging a box at a time does not outweigh
  the rest; the money-weighted figure is unchanged by this. Purchases made with **Split a bundle** are
  left out of these comparisons, since what each product "cost" there is a share of one price, not a
  price you paid for it. A
  purchase at three times the price or more, or a third of it or less, is listed separately as a likely
  typing slip or a different product (a missing zero shows up here), with a link to edit it (a freebie
  where you only paid postage looks like this too). The setup checklist raises them as "Check N purchases
  priced far from the market".
- **Exchange rates.** The catalogue price is in dollars, so each purchase's day needs that day's rate.
  The page only uses rates already stored. When purchases are waiting on rates it says how many and for
  how many days, with a **Load exchange rates** button: one public rate file is requested per day (the
  address names the day, nothing else about you is sent), and they are kept, so it happens once. The
  same rates also complete the Realizable report's TCGplayer comparison.
- **Where in its range the price stood.** For catalogue products with at least 20 daily prices in the 90
  days before the purchase: the price that day as a position between the lowest (0%) and the highest
  (100%) of those days, as a median, the share bought near the low and near the high, and the share
  in each third of the range. A second table splits it by how old the product was when you bought it
  (not out yet, launch window, first months, first year, established), since products usually cost most
  around their launch and many older sealed ones keep rising. This part needs no exchange rate.
- **What the price did next.** For purchases old enough to have a price 90 days on, the product's
  market price then against the day you bought (in dollars, so it ignores exchange rates and what you
  paid), as a median and the share that were higher, for all of them and for each third of the range
  you bought in. It shows whether buying near the top of the range has gone badly or just meant buying
  something that was rising; compare the rows with each other, since the same 90 days also carry the
  whole market.
- **The trades behind it.** Under each timing card, "The purchases (or sales) behind it" opens a list of
  the newest 15 trades, one line per product and day: where in its range the price stood, and what it
  did over the next 90 days ("not yet" for a trade too recent to know). It lets you check the averages
  against what you actually did, and see when your habits changed.

It describes what happened and is not a score. Prices where you buy differ from the US market for
reasons unrelated to skill (shipping, tax, local supply), and a price that keeps rising is always near the
top of its range. A figure appears only with at least 5 purchases behind it.

The kind of product comes from the item's name (booster boxes, Elite Trainer Boxes, bundles, cases,
tins, blister packs, calendars, collections; anything else is "other"). **Analytics → Exposure** uses
the same split for "By kind of product", so a few cases in a stock show as the large share of its value
they are, instead of hiding inside one "Other sealed" slice. Its price indexes still use the four kinds
the catalogue tracks (boxes, ETBs, bundles, packs).

Each slice there (kind, language, set) also shows its **gain on cost**: what its items are worth at
their market price against what they cost, for the items that have a price (an item with none is left
out of the gain, not counted as flat). The gains add up to the dashboard's unrealized profit, so you can
see which kinds and sets the stock's gain or loss comes from. It is unrealized: sold items are not in it.

Under the kind and set splits, **How fast it has been selling** sets the units you sold in the last
six months against the units you hold: the pace (units a month), how long today's stock would take at
that pace, and how much of the stock's value sits in products you sold some of in that time against
products you sold none of. A table gives the same for each kind (a kind none of which sold shows
"none"), and below it are the largest holdings with no sale in the window, each marked "never sold" or
"last sold N days ago". It describes your own selling, not the market: a product you have chosen to
hold shows as slow here whatever it would fetch. Units, not money, so a case counts the same as a
pin. Normal sales only (gifts, losses, opened packs and sales for nothing are left out). A history
shorter than six months is measured over its own days (at least 30), so a new account is not
diluted by time before its first entry.

Above it, **How long you have held it** groups the units you hold by how long ago you bought them,
purchase by purchase (which purchases are still held follows your cost method, so under first in, first
out the oldest go first): the average age of a unit, the age half the money is older than, how much of the
cost is over six months old, and what that has gained or lost, then a table for under a month, 1–3
months, 3–6, 6–12 and over a year with units, cost and gain, and the items with the most money held
over six months. The costs add up to your inventory cost and the gains to your unrealized profit, as on
the dashboard; items with no market price are left out of the gain and counted as unpriced. It says how
long money has been tied up, not what to do about it. Units still on the way are not counted.

The same card ends with **Against how long you usually take to sell**: for each kind you have made at
least five sales of, the typical wait from purchase to sale (the median, and the wait three quarters
of the sales fell within), and how many of the units you hold of that kind, and how much of their
cost, have already been held longer than that. A sale is a run of units that left in one go from one
purchase, so a bulk trade of a hundred units counts once and cannot decide a kind's wait; only normal
sales count. Under first in, first out the oldest units are the ones that sold, so the wait is how old
the stock was when it went. It is your own history talking: a unit you are keeping on purpose looks
overdue here whatever it would fetch, and kinds with too few sales are left out (the card says how
much stock that is).

**Analytics → Selling** (`/analytics/selling`) applies the same timing views to your sales: where in
its 90-day range the price stood when you sold (and by product age), and what the price did over the
90 days after, so you can see whether you tend to sell into strength and whether holding on would have
paid. Only normal sales count (gifts, losses, opened packs and sales for nothing are left out), and only
products linked to the catalogue with enough daily prices. How far under or over the market price your
sales came in is the Realizable report.

Below those, **What you hold now** places each held item linked to the catalogue (with a price from
the last week) in its own last 90 days, highest first, with a bar from the low to the high, its value
and gain, and the share of your stock's value that sits in the top third of its range next to the
share of your past sales that were. It says where prices stand beside where you have sold before; it
is not a signal to sell, since a price near the top of its range has often been rising. The
dashboard carries a short version, **Near the top of their range**: the five largest held items at 90%
or more of their range, with the share of your past sales made in the top third. It is hidden when
nothing is that high.

The **Offer sheet** starts at 85% of market. When at least 5 of your sales could be compared with a
price, it also says what your sales have actually brought in (for example a median 88%, middle half
85–94%) with a **Use 88%** button. Each sale counts once however many prices it was compared with,
the figure is after any fees (the amount you entered), and the button never goes over 100%. It describes
how your earlier sales went; it is not advice on what to offer.

Each item on the sheet also shows where its price stands in its last 90 days (a small bar and a
percentage, for items linked to the catalogue with a recent price), and an **Order** control puts the
highest in their range first instead of the largest value. That is private, like your cost: it is
not on the buyer's sheet or in the copied text.

An item's page reads these back in its **In plain English** summary: for something you hold, how
your purchases of it came to against the market price on the day ("your 4 purchases of it came to 84% of
it (16% under the price) in all", from the purchases that could be compared, so it can be missing until
the exchange rates are loaded) and where its catalogue price stands in the last 90 days. The new
transaction form says the same last thing under the cost box ("Its catalogue price is 99% of the way up
its last 90 days") for items linked to the catalogue, so it is in front of you as you type a price.

## Importing the same file twice

All three ways of adding many transactions at once (the spreadsheet import, the screenshot import, and
**Paste bulk** on the History page) check each row against your history first. A row is a repeat when every
transaction in it is the same product (ignoring capital letters), the same buy or sell, the same
units, the same amount and the same calendar day as one you already have. Repeats are tagged "already
in history", dimmed and left out of the import, with an **Import them anyway** box if you really do
want them. A row that is only **partly** there (a purchase you already have, with a sale that is new:
what an updated sheet looks like once you have filled in a sale) is tagged "partly in history", and by
default **only its new part is added**: the sale is attached to the purchase that is already there (it
joins that purchase's import row, so its profit pairs with exactly that purchase), and the purchase is
not entered a second time. A menu lets you leave such rows out, or add them whole again (the purchase
is then in twice). A row that cannot be joined this way (for example its sale is there but its purchase
is new) is left out. The Import button waits for the check, and if it cannot be made the page says so
and nothing is held back. The choices apply only to the rows they were made for: other rows start
again with the defaults. So re-importing a file, or an updated sheet that still holds last month's rows, does not
double your history. Matching is one to one, because logging a box at a time makes dozens of identical
lines in a day: 32 identical rows against 32 already there are all repeats, while 40 against 32 are 32
repeats and 8 new ones. It only catches exact matches; a row whose amount or day differs is imported as
usual. In the screenshot import the check runs once every row has been ticked as matching its screenshot;
in Paste bulk it runs a moment after you stop typing.

## Logging a buy or a sale

On **New transaction**, the item cost is the total for all the units. Once you pick an item
and type a cost, a line under the box works out the price per unit and sets it beside the
item's market price and, for a buy, what you paid last time ("₫3,000,000 each · 22% under
market · 43% over your last buy"). A price at least double the market price reads as a
multiple, and one over three times or under a third of it adds a "check for an extra zero"
line, since that is usually a typing slip. It only describes the numbers: the market price is
an estimate (see "Where market prices come from"), and a sale is entered net of fees, so being
under the market price on a sale is ordinary and is not marked as bad.

For a sale, a second line shows the profit it would record ("Profit on this sale: +₫900,000
(+42.9% on cost) · the unit cost ₫2,100,000 (oldest first) · 12 left"). It is worked out with
the same cost method the saved sale uses (FIFO takes the oldest units first; the average
method gives every unit the pool's average, see Settings), so it is the figure saving will
book, not an estimate from the average cost. For a gift, loss or opened pack it shows how much
cost is written off. It reads the **Time** box: a sale dated before your latest entry for that
item draws on different units (the ones held on its date), so the profit is not shown for it and is
worked out when you save.

### Bought several products for one price

A collection or a lot is paid for once, but every product needs its own cost (the cost of
what you still hold, and the profit on a later sale, come from it). On **New transaction**,
**Split a bundle across them** (or `/transactions/bundle`) takes the products, how many of
each, and the one price you paid, and saves one purchase per product.

The price is divided **by what each is worth** by default: each line takes a share in
proportion to quantity × value, so a lot bought at 70% of its worth costs 70% of every
product's worth. A line's value starts from its market price and can be typed over (a product
with no price yet needs one, or use **The same per unit**, which gives every unit the same
cost). The page shows, as you type, what each line will cost, its share of the price, and how
much of the lot's worth you paid, with a warning when that is above 100%.

Shipping on the whole bundle is divided the same way and kept as the shipping part of each
purchase, like a single purchase. The shares always add up to exactly what you paid, in whole
minor units (leftover units go to the biggest remainders), and the split is worked out again
on the server from the amounts, never taken from the page. It is all or nothing: if any
product cannot take the purchase (it is tracked in another currency, say), nothing is saved.
What is saved is ordinary purchases, each noted "Bundle purchase · 2 of 5 items · ₫7,100,000 in
all" followed by your own note, so each can be edited or deleted from History if the deal
changes.

## Backups

Your data lives in one Postgres database (a Docker volume on this machine). Two ways to get
it out as a file, both the same format, restored from **Settings → Restore**:

- **By hand:** Settings → Back up now downloads the file.
- **On a schedule:** `npm run backup` writes the same file to `~/PokeInvestorBackups`
  (one per day, newest 30 kept; `--dir <folder>` and `--keep <n>`, or `BACKUP_DIR` and
  `BACKUP_KEEP`, change that). The folder is outside the project, so wiping or deleting the
  project does not take the backups with it. The file is read back and checked before it is
  kept, it is readable only by you, and only files it named itself are ever removed. The
  dashboard's "No backup of your data yet" reminder clears once one has run.

To run it every day on a Mac, add these lines with `crontab -e`. Cron does not load your shell
settings, so give it the folder `node` and `npm` live in (`dirname $(which node)` prints it;
with nvm it is under `~/.nvm/versions/node/`) and keep Docker running:

```
PATH=/path/to/node/bin:/usr/bin:/bin
30 3 * * * cd /path/to/pokeInvestor && npm run backup >> $HOME/PokeInvestorBackups/backup.log 2>&1
```

Run `npm run backup` once by hand first: it creates the folder, and if macOS asks for
permission to reach it, that is the moment to say yes.

A backup holds what you bought and sold, items, pictures, price history, the watchlist, your crypto
(coins, buys and sells, price watches, target mix and notes) and settings. It leaves out what can be
fetched again (the catalogue, creator-video results, Japan vs US lookups, saved coin prices) and the
PriceCharting token. A test fails when a new table is neither backed up nor listed as left out on purpose.
Backups made before crypto was added restore as before; they have no crypto in them. A copy of your finances is a file you should
keep somewhere only you can read; do not put it in the project or share it.

## Moving to another computer

Your records move in a backup file; the app itself comes from GitHub.

**On the old computer**

1. Save a backup in a new folder: `npm run backup -- --dir ~/Desktop/poke-move`. A backup in the usual folder would
   replace one made earlier the same day; this one leaves them alone.
2. Copy that folder to the new computer yourself (AirDrop, a USB stick). It holds your finances: do not email it or put it in
   the project.

**On the new computer**

3. Install [Node.js](https://nodejs.org) 22.9 or later, [Git](https://git-scm.com/downloads) and
   [Docker Desktop](https://www.docker.com/products/docker-desktop/), and start Docker Desktop.
4. Get the app and set it up:

   ```bash
   git clone https://github.com/lhlvu1999/pokeInvestor.git
   cd pokeInvestor
   npm install
   npm run setup
   ```

5. Open `.env` and fill in what you use: `APP_PASSWORD` for the login, and the eBay and AI keys. Copy the values from the old
   `.env`, but leave behind any key that belongs to an employer. Leave `DATABASE_URL` as it is. If `OPENAI_BASE_URL` points
   to `localhost:11434`, your AI features run on Ollama, which has to be installed there too (see `pipeline/README.md`).
6. Start it with `npm run dev`, open <http://localhost:3000/settings>, choose the backup file under **Restore from
   a backup**, check the numbers it shows, and type RESTORE to confirm.
7. Compare a few totals with the old computer before you stop using it there. From then on, add trades in one place only: the two
   copies do not update each other.
8. For everyday use, or from your phone, run `npm run wifi` instead (see **Use it on your Wi-Fi**).

A backup leaves out what can be fetched again: the catalogue, creator-video results and saved coin prices. Coin prices
come back by themselves; the others need the pipeline (see `pipeline/README.md`). "Ask Claude" is set up separately on each
computer (see **Crypto**).

## Sell targets

On an item's page, **Sell target** takes a price and tells you (on the dashboard, and by the alert
webhook if you set one) when the market price reaches it. The box offers ready-made prices to fill
it with: **Cost +25%** and **Cost +50%** (on your average cost, if you hold the item), the item's
**N-day high** (from its own price history over the last 90 days, using prices from one source
only, and only with at least seven readings), and **10%** or **25% above now**. Only prices still
ahead of the market are shown, since a target at or below today's price would be "reached" at once,
and one within 2% of another is left out. Amounts are rounded to three significant digits.
Clicking a chip only fills the box; nothing is saved until you press **Set target**. They are
anchors taken from the item's own numbers, not a view on where to sell, and market prices are
estimates.

## Refreshing prices on a schedule

**Update all prices** refreshes by hand. To keep prices current on their own (so the alerts, the
dashboard and the "price over a week old" reminders do not wait for you), run

```bash
npm run refresh-prices
```

It does what the button and the scheduled route do: items in the catalogue from TCGplayer,
linked slabs from SNKRDUNK, the rest from eBay; anything priced in the last hour is left alone; a
price that jumps is held for your review; and the reason an item could not be priced is kept on it.
It needs no running web app and no `CRON_TOKEN`: it reads `.env` and talks to the database and the
price sources directly. It prints what it did and which items need a look, and exits non-zero only
when the run gave up because the keys or a service were failing. A run makes about one eBay call
per item that needs one, well inside the daily allowance.

To run it every day on a Mac, add lines like these with `crontab -e` (see **Backups** for what to
put in `PATH`):

```
PATH=/path/to/node/bin:/usr/bin:/bin
0 7 * * * cd /path/to/pokeInvestor && npm run refresh-prices >> $HOME/PokeInvestorBackups/refresh.log 2>&1
```

Docker (the database) must be running at that time. The hosted copy does the same through its own
schedule; this is for the copy on your computer.

## Alerts on your phone

The pipeline can send you a message when an item you hold reaches its sell target or falls to
its price floor, when a watched product reaches your buy target, when a creator mentions
something you own, once a week with a summary, and when a scheduled run fails. All of it goes
to one address, `ALERT_WEBHOOK_URL`, and **nothing is sent until you set it** (the
Settings → Checklist page reminds you, but it cannot see the pipeline's environment).

Any of these work:

- **Slack or Discord:** paste the channel's incoming-webhook address.
- **ntfy** (free, no account, pushes to its phone app): install the ntfy app, subscribe to a
  topic with a long random name, and set `ALERT_WEBHOOK_URL=https://ntfy.sh/<that-topic>`.
  The message goes as plain text with the title "Poke Investor". On a server of your own,
  also set `ALERT_WEBHOOK_FORMAT=ntfy`.
- **Anything that takes JSON:** the body is `{"text": ..., "content": ...}`.

Then check it with `cd pipeline && uv run poke-pipeline test-webhook`: it sends one message,
says whether it was delivered, and exits non-zero if not.

Think about where the messages go. They name your items and prices, and the weekly summary says
what your stock is worth. On the public ntfy.sh server a topic name is the only thing keeping
others from reading it, so pick a long random one and treat it like a password, or run your own
ntfy server. Slack and Discord messages sit in your workspace's history.

## Use it on your Wi-Fi

Your phone, tablet or another computer can use the app while this computer runs it:

1. Put a password in `.env`: `APP_PASSWORD=` and at least 8 characters (see **Access** above).
2. Run `npm run wifi`. It builds the app, prints the addresses to open (on a Mac the short name
   `http://poke.local`, and always one like `http://192.168.1.20:3000`) and serves it. `npm run wifi -- --no-build` starts the last build again without waiting.
3. Open that address on the other device and sign in.

It refuses to start without a password. It works while this computer is awake with Docker running, and only
on the same Wi-Fi. The short name follows the computer when its address changes; for another name, set
`APP_WIFI_NAME=cards` in `.env` to get `http://cards.local`. Some older Android phones do not understand
`.local` names: use the number address there. The
traffic is not encrypted, so use it at home rather than on shared or public Wi-Fi. The database accepts
connections from this computer only (`docker-compose.yml`), so the password protects everything.

## Install on your phone

The app can be added to a phone's home screen, so it opens in its own window with its own
icon instead of as a browser tab. Open the address you use for it (the hosted copy, or your
computer's address on your own network) and use the browser's **Add to Home Screen** (iPhone:
Share → Add to Home Screen; Android Chrome: menu → Install app). On Android, a long-press on
the icon offers **Log a buy**, **Log a sale** and **Items** as shortcuts.

It needs nothing set up: the name, colours and icon come from `/manifest.webmanifest` and
`/pwa-icon/<size>`, which are the only things reachable without signing in when a password is
set (they hold a name and a picture). It is still the web app: there is no offline mode, so it
needs a connection, and a hosted copy keeps asking for the password as before.

## Project layout

```
src/
  proxy.ts                The login gate and no-login host check
  app/                    Next.js routes (App Router)
    page.tsx              Home: net worth, needs attention, cards and crypto
    items/                List, detail, new, tags and sets, PSA certificate check,
                          SNKRDUNK links, held prices
    transactions/         Add and edit; bundle/ splits one price across several products
    analytics/            Returns, vs market, buying, selling, realizable, Japan vs US,
                          exposure, slabs, yearly, stock
    catalog/              Sets, insights, calendar, compare, linking
    watchlist/ offer/ share/ history/ import/ stock-count/
    sources/ insights/ ask/   YouTube sources, extracted insights, chat
    settings/ admin/      Settings, backup/restore, bulk tools, schema sync
    login/                Sign-in page (when a password is set)
    api/                  CSV exports, backup, restore, auth, item pictures
    manifest.ts, pwa-icon/  Home-screen name, colours and icons (public)
  components/             Reusable UI (AppNav, Money, ItemThumb, charts...)
  db/
    schema.ts             Drizzle schema
    sync_statements.ts    Idempotent statements that bring any database up to date
    migrate.ts, seed.ts   CLI scripts (migrate also applies the statements and checks them)
    schema_check.ts       Compares schema.ts with a real database
  lib/
    calc/                 Pure business logic with tests: holdings and replay,
                          cashflow, analytics, returns, exposure, slabs, stock,
                          tags, backup, auth, exchange rates, catalogue maths,
                          price sources, value bridge, PSA, SNKRDUNK checks
    server/               Database loaders and server actions
    currency.ts, fx.ts, ebay.ts, pricecharting.ts, csv.ts, ...
scripts/                  smoke.ts, serve-wifi.ts, backup.ts, refresh-prices.ts, check-schema.ts, check-vision.ts,
                          gen-replay-vectors.ts
pipeline/                 Python pipeline: see pipeline/README.md
drizzle/                  The original SQL migrations (later changes are in
                          src/db/sync_statements.ts)
docs/                     Architecture docs (e.g. youtube-pipeline.md)
docker-compose.yml        Postgres service
```

## YouTube insights pipeline

A separate Python service crawls YouTube channels in the user's source list,
fetches transcripts, and runs LLM extraction to surface card / sealed-product
mentions and price calls. The pipeline reads and writes Postgres but never
touches the Next.js code — see [`docs/youtube-pipeline.md`](docs/youtube-pipeline.md)
for the architecture and [`pipeline/README.md`](pipeline/README.md) for setup.

Quickstart:

```bash
brew install uv
cd pipeline && uv sync
# Add a source via /sources in the web UI, then:
uv run poke-pipeline all
```

Prompts used for extraction are editable from `/admin/prompts` — saving
creates a new version and flips the pipeline to it without a redeploy.

The signals built from these videos (Insights, the dashboard's "worth a look to sell" row, the
watchlist's sentiment) count only the last stretch of mentions, so when the pipeline stops they
do not turn wrong, they fade. If no new video has been found for two weeks, the dashboard's
*Needs attention* and the top of the Insights page say so (and, when no source is set up,
that nothing new is being fetched), with a link to `/sources`.

## Money handling

All amounts are stored as **integer minor units of the row's currency** in the
DB to avoid floating-point errors. For 2-decimal currencies (USD, EUR) that's
cents; for 0-decimal currencies (VND, JPY, KRW) it's the whole unit. Convert at
the edges: input strings → minor units via `parseAmount(input, currency)`;
display with `<Money amount={...} currency={...} />`.

## Currencies

Each transaction and market price is tagged with an ISO 4217 currency. All
transactions of one item must share a currency (enforced at the calc layer).
The dashboard converts everything to a chosen **display currency** (default
VND) using today's spot FX rate from
[open.er-api.com](https://open.er-api.com) (free, no key, supports VND).
Rates are cached for 12h in the `fx_rates` table; a stale cached rate is
preferred to a hard failure if the API is unreachable.

Change the display currency at `/settings`.

Reports about **past sales** (the yearly report) use the exchange rate of the day
instead: proceeds at the sale day's rate and each purchase's cost at its own
day's rate, from a free public dataset (daily from March 2024), fetched only for
days with a foreign-currency trade and kept in `fx_history`. A ledger kept in one
currency never makes that request.

## Calculation model

Cost is decided by the **cost method** you pick in `/settings` (default FIFO):

- **FIFO:** a sale that names a lot takes units from that lot; any other sale
  takes the oldest units first. Realized profit reflects the units that left.
- **Average:** every held unit costs the pool's running average; a sale removes
  units at that average.

Either way, a unit that leaves for nothing (a gift, a loss, a pack opened) is a
write-off equal to its cost, and units bought but not yet received are not stock.
A sale larger than what was held at that time is refused when you save it (the message says how many
units were held), so a history that cannot be replayed cannot be entered.

Holdings are computed by **replaying transactions chronologically** from the DB
on every read, so edits and out-of-order entries are handled without stored
snapshots. The pipeline has its own tested copy of the replay
(`pipeline/src/poke_pipeline/replay.py`), checked against the app's with shared
vectors.

## Crypto

The **CRYPTO** section tracks coins you hold or watch, in US dollars: a portfolio with a value-versus-cost
chart (also on the dashboard), a market overview, a research page and a comparison for any coin, an analysis
of your holdings, and a plan page for your own target mix and notes. Prices and history come from
[CoinGecko](https://www.coingecko.com/en/api). Nothing there is advice; it describes what you hold and have done.

- **Logging a buy or sell.** Enter how many coins, and either the price per coin or the total; the other is worked out as you
  type. A price leaves fees out, so enter the total when you want them counted. **Edit** on a row changes anything about it,
  the coin included. Write decimals with a point (0.5): a decimal comma is refused rather than read as a bigger number.
- **Rate limits.** CoinGecko without a key allows about 5 calls a minute, shared per internet address. A free
  Demo key allows about 100 a minute: create one at coingecko.com/en/api and set `COINGECKO_API_KEY`
  (in `.env`, and in Vercel's environment variables when deployed). Restart the app after setting it.
- **Reading a price chart.** Point at the line, or press and slide a finger along it on a phone, to see the price at that
  moment and how much the coin has moved from then to its latest price.
- **Saved daily prices.** A year of daily prices per coin is kept in the database (`crypto_price_history`), so
  charts and analysis open without asking CoinGecko every time. Saved prices count as fresh for 3 hours; after
  that they are refreshed, a few coins a minute at most. If CoinGecko is rate-limiting, the saved prices are shown
  with a note saying how old they are. The daily scheduled refresh (`/api/cron/refresh-prices`) also brings the
  saved prices of coins you hold or watch up to date, spaced to stay inside the limit.
- **Simulator.** The Simulator page looks back at what buying a coin would have done, and lets you compare several ways
  of buying on the same chart: all at once, dollar-cost averaging (weekly to quarterly, spread over the whole period or
  just the first months, with an optional share bought on day one), value averaging, buying only on dips, and a trend
  rule (hold while above the 200-day average). Every plan starts with the whole amount as cash and is judged on what that
  amount was worth, so they compare fairly; a fee is taken from every buy and sell. It also shows how each length of
  time (30 days to 4 years) has turned out across all start days, and lets you type your own what-if percentages.
  "Explore any day" shows, for any date, the money put in against what it was worth, with average cost, drawdown and every
  trade (CSV download). "If you had started on a different day" replays each plan from many start dates, to show whether a
  result was typical. Rules that react to price decide on one day's close and trade at the next, so they never peek ahead. It replays history only: it makes no forecast and gives no advice. Years of daily closes
  come from Binance's free public market data (USDT pairs, a short verified list of major coins matched by CoinGecko id)
  and are kept in the database (`crypto_long_history`), then topped up every few hours. Binance refuses some countries; if
  your server is in one, the simulator says so. For tests, `BINANCE_API_BASE` points it elsewhere.
- **Ask Claude.** The Simulator, Research and Compare pages have a box that explains their figures and answers follow-up
  questions, and the Simulator and Compare can be filled in from a sentence ("$200 a month into Bitcoin for 4 years,
  against buying dips"). It uses [Claude Code](https://code.claude.com/docs/en/setup) installed on the computer that runs the
  app, on your own Claude plan or an API key. Sign the app in once with `npm run claude:login`. It opens a private browser
  window so that the page asks which account to use (on a computer your company manages it may still pick the company's), and
  says which one it was. The sign-in is kept in `~/.poke-investor/claude`, apart from the one `claude` uses elsewhere on the
  computer (`-- status` and `-- logout` also work).
  - *With an API key instead:* create one in the [Claude Console](https://platform.claude.com/settings/keys), set
    `ASSISTANT_CLAUDE_KEY` in `.env` and restart the app. You pay per question, and the key is used even when the app is
    signed in. `ASSISTANT=key` goes further: the boxes show only while a key is set, so a signed-in account is never used.
    A key set for other programs as `ANTHROPIC_API_KEY` is ignored.
  - *What is sent:* your question, the page's figures, and how much of each coin you hold, what it cost and what it is worth.
    "See what is sent" on the page shows the exact text. Single buys and sells, realized profit, price watches, notes and
    your cards are not sent. Nothing you ask is saved by the app.
  - *What it can do:* write text. Every tool is switched off, so it cannot open files, run commands or go online, and it
    is not given the app's passwords or other keys. It is told to explain and not to advise. Settings from a sentence are checked
    against what the page accepts, and sums are worked out by the app.
  - Anyone signed in to the app can use it, on your plan or key. It is hidden on Vercel, when Claude Code is not installed, and with
    `ASSISTANT=off`. Another program such as Grok's `grok` command would be one more entry in `PROVIDERS` in
    `src/lib/calc/assistant.ts`.
- **Setting up.** New tables arrive with `npm run db:migrate` (or Admin -> Sync schema).

## Where market prices come from

An item linked to a sealed product in the catalogue is priced from **TCGplayer's
market price**, which follows what the product recently sold for. It is converted
to the item's currency at today's rate. This happens on **Update all prices**, on
the scheduled refresh, when you link an item, and when you buy a linked item that
has no price yet. A catalogue price older than a week is ignored.

Everything the catalogue cannot price (graded slabs, single cards, unlinked items,
products with no recent price) falls back to the eBay estimate below. eBay shows
what sellers are **asking**, not what sold, so it is the second choice. Linked
items never use up eBay quota.

### Prices that stop updating

The dashboard warns when the newest price anywhere is old, which means the refresh itself
stopped. A different problem is an item the refresh keeps skipping (an eBay estimate too
uncertain to keep, a search that finds nothing): it keeps its last price, counted at full value
in every total, with nothing to show how old it is. A held item whose price is **a week old or
more** now shows its age in amber beside its market price on **Items** ("2mo"; hover for the
full wording), the dashboard's *Needs attention* lists them (oldest first, with how much value
rests on them), and the status filter on Items has **Price over a week old**. To fix one, open
the item and set a price by hand, or give it a better eBay search. A slab you chose to value at
the SNKRDUNK sale you typed in is left out: that price is not refreshed on purpose.

The refresh keeps the reason it could not price an item (eBay found too few comparable
listings, the estimate was too uncertain to keep, an error such as a rate limit) together with
when it tried. It shows on the item's page under the price history ("Not updated: Not enough
comparable eBay listings… (tried Nov 30)") and in the tooltip on the age marker in Items. It
only counts while no price has been stored since that attempt, so a price typed in by hand or
read by the next good refresh makes it disappear by itself. The reason is recorded by the daily
refresh and by **Update all prices**, from the next run on.

### When an item's price changes source

TCGplayer, SNKRDUNK and eBay measure different things, so an item that moves from one to
another (an eBay estimate for months, a TCGplayer price today) can step up or down with
nothing having happened in the market. The app keeps those apart from real moves:

- **Biggest moves** on the dashboard compare an item only with earlier prices from the same
  source as its latest one, so a slab does not show as "down 50%" for a change of method.
- **What changed** reports items repriced from a different source on their own line
  ("Not counted as a move: 89 items ... mostly eBay → TCGplayer"), and leaves them out of
  the gains and losses.
- Under the dashboard chart's change figure, **What made this change** splits it into stock
  you bought, stock that left (sold or given away), price moves within one source, a change
  of price source, and items that had no price yet at the start of the range. The five lines
  add up to the change shown above them. The change figure is not a return: it counts stock
  you bought and sold, and an item priced for the first time adds its whole value, which is
  why the "price moves, same source" line is the one that says what the market did.
- An item's page says when its price changed source, beside the price history.

Nothing is repriced or hidden: values, charts and totals are exactly as before.

## eBay price estimates

Set `EBAY_APP_ID` and `EBAY_CERT_ID` (an eBay developer keyset; see
`.env.example`) to estimate an item's market price from active eBay listings.
These are what sellers are **asking**, not what items sold for, so the estimate
takes a low percentile of the genuine-product listings and should be read as
approximate resale value. The **Update prices** buttons on the Items page and an
item's page run it, and so can a daily schedule (below).

## Watching sealed products

On the **Watchlist**, a sealed product you don't own can follow its TCGplayer market price
straight from the catalogue ("Follow its TCGplayer price" when adding, or on an existing
entry). The catalogue sync already stores a price for every sealed product every day, so
nothing extra is fetched and it works for products you have never held. The entry shows the
market price, the lowest listing, the change over 30 days and the gap to your target, with a
90-day price line (your target drawn on it when it is near the prices, otherwise noted as off the
range) so a realistic target is easy to choose, and
the daily alert tells you once when it reaches the target (re-arming when the price climbs
back). The target is in US dollars, the currency of TCGplayer's prices. An entry follows one
price source: a catalogue product, or a SNKRDUNK card, or an item you hold.

Under the target box there are ready-made targets to click: the product's lowest price in the
range shown ("90-day low"), its typical (median) price, and 10% or 20% under today's price.
Only prices clearly below today's are offered, since a target at or above it would alert
straight away. Clicking one only fills the box; nothing is saved until you press Save. When
you are adding an entry the product has no history yet, so only the two percentage steps
appear.

You can also start watching from the catalogue: on a set's page, each sealed product has a
**+ Watch** button. It opens a small box for the target (US dollars, optional) with the same
suggestions (the product's own low and typical price over the days the catalogue has, and 10% or
20% under today's); clicking one only fills the box. **Start watching** adds the entry and the
button becomes **Watching →**, a link to the watchlist. A product that is already on the
watchlist cannot be added twice.

Following a product also gives the "usual low" alert what it needs without an item: how old
the product is, and where earlier launches of its kind have usually bottomed.

## PSA certificate lookup

When you add a graded slab (**Items → New item**), type the certificate number from
the PSA label and the card, grade and year are filled in, in the form the app already
uses for slabs (`slab psa 10 Charizard ex 201 JP`). It also finds the card in the
catalogue and suggests the matching SNKRDUNK card, so the slab is priced from its
lowest ask. You review everything before saving; nothing is saved by the lookup itself.

It uses PSA's own public API, which needs an access token from a free PSA account:
sign in at <https://www.psacard.com/publicapi> and copy the token, then set it as
`PSA_API_TOKEN` (in `.env`, and in the Vercel project's environment variables if you
use the hosted copy) and restart. Without it the box just says how to turn it on.

The free plan allows 100 lookups a day, so a lookup only happens when you click
**Look up**, and an answer is kept in memory for ten minutes (while the app keeps
running, so asking again for the same number is free). The token stays on
the server and is never shown or logged. The certificate number is kept on the item
(a link to PSA's page appears on it, and adding the same certificate twice is flagged).

### PSA population

PSA's record of a certificate also says how many copies of that card it has graded at the
slab's grade, and how many at a higher grade. That count is kept on the item with the time
it was read, and shown under the certificate on the item's page ("500 graded at this grade,
3 higher (read 12d ago)"). It is saved when you add a slab from a lookup, and when you save
a certificate after checking it on **Check slabs against PSA**. **Read again** on the item
page asks PSA once more (one lookup, only when you click) and says how far the count moved.
Changing a slab's certificate clears the old count, since it described the other slab. The
count says how common a slab is; it is not a price signal, and its age is always shown
because it only ever grows.

### Checking slabs you already own

**Items → Check slabs against PSA** lists your slabs so you can type each one's
certificate number. The app asks PSA for its record and lists what disagrees with the
item: a different grade, a different card number, a subject or language that reads
differently, and a **SNKRDUNK link at the wrong grade** (a linked slab is priced at the
grade it is linked at, so a mislabeled slab is mispriced). A plainly different grade or
number is called a mismatch; free-text differences (spelling, "JP") are only marked
"worth a look". Nothing changes until you save the certificate, and renaming the slab or
moving its SNKRDUNK link to PSA's grade (which reads the new price straight away; a big
jump is held for your approval) are tick-boxes. A certificate can sit on only one item.
Without a PSA token you can still save certificate numbers without checking them.

### Checking SNKRDUNK links

A slab linked to SNKRDUNK is priced from the card page it is linked to, so a link to the
wrong card (a neighbouring card in the set, say) quietly gives the slab the wrong price.
The app keeps the card title SNKRDUNK's page prints (it reads it on every refresh, and
**Items → Link slabs to SNKRDUNK** has a "Read card titles" button for the rest) and
compares it with the slab's name and card number. A different card number is marked
"looks like the wrong card" and shows on the dashboard; a name that merely reads
differently is only "worth a look". Fixing a link on that screen re-reads the title.
A linked slab's own page shows the same check (the card title and verdict) under "Slab checks",
together with its Japan and US prices side by side and a button to look the US price up. The
link screen also lists any item that carries a SNKRDUNK link, not only slabs, so a stray link
on something else can be seen and cleared.

"Slab checks" also has **Grade prices → Show**, which lays out the lowest ask for every grade
the card's SNKRDUNK page lists (PSA 10, PSA 9, PSA 8 or under, BGS, ARS, other), with the
slab's own grade marked, and says how far it asks above the grade below it. A slab asking
_less_ than a lower grade of the same company (a PSA 10 under the PSA 9) is flagged: a cheap
or mislabeled listing may be setting the price. It is one read of the page, only when you click,
and nothing is saved; these are asking prices, not sales.

## Japan vs US prices

**Analytics → Japan vs US** sets each slab you linked to SNKRDUNK beside a US asking
price. A linked slab is priced from SNKRDUNK only, so the app looks up eBay's asking
price for it separately, one eBay search per slab (the same search and the same rules
the item price estimate uses, including a per-item search override). The result is
kept only for this page: it is never a market price and never changes what a slab is
valued at. The gap is the US ask over the Japan ask, per slab, widest first, with a
middle gap across the slabs whose eBay match is good enough to trust. A weak match is
shown but not counted, and a price older than 14 days on either side is not compared.

Cards on your watchlist that you track on SNKRDUNK (and do not own yet) are listed too,
marked "watching": their Japan price is the ask kept on the watch entry, and the US
search adds the grade you chose when the card's name does not already say who graded it
(otherwise it would match raw cards and every other grade).

Both are asking prices before shipping, import duty, platform fees and the exchange
rate spread, so a gap shows where to look, not what a trade would earn. It needs the
eBay keys (`EBAY_APP_ID`, `EBAY_CERT_ID`); lookups only happen when you click, and a
slab looked up in the last six hours is skipped.

### Scheduled price refresh

The pipeline can ask the app to refresh prices every day, so the daily alerts and
the weekly summary judge fresh numbers instead of whatever you last clicked.

1. On the app, set `CRON_TOKEN` to a long random value (`openssl rand -hex 32`;
   at least 32 characters) and restart. Without it the endpoint does not exist.
2. Give the pipeline the same `CRON_TOKEN` and `APP_URL` (where the app is, as the
   pipeline sees it), then run `uv run poke-pipeline refresh-prices`, or schedule
   it: `pipeline/deploy/argo/cronworkflow-refresh-prices.yaml` runs it daily at
   01:00 UTC, an hour before the alerts.

It does what **Update all prices** does, for the items you hold: anything priced in
the last hour is skipped, a low-confidence estimate is reported but not saved, and
a repeat run costs almost nothing. It stops early (and the command fails, so your
scheduler shows it) if eBay keeps rejecting requests, and it never runs twice at
once. The command prints a one-line summary and lists the items that got no price.

The endpoint (`POST /api/cron/refresh-prices`, `Authorization: Bearer <token>`)
is the one thing reachable without a session when the login is on; the token is
its only key, wrong tokens are rate-limited, and anyone holding the token can do
nothing more than start a refresh. With the login **off**, the app must also
accept the scheduler's host name (`APP_ALLOWED_HOSTS`). Use https if the scheduler
reaches the app over a network you don't control.

## Starting pipeline jobs from the app

**Config → Admin → Pipeline jobs** has a **Run now** button for each job the pipeline's web function
accepts (sync the catalogue, find videos, fetch transcripts, extract insights, back-fill, watchlist
alerts, weekly summary). It saves waiting for the schedule. Each job runs to the end before the button
reports back (a few seconds to a few minutes; the pipeline's own limit is 5 minutes), and only one runs at
a time.

**On your own computer** there is nothing to set up: with no `PIPELINE_URL`, **Run now** runs the job as
`uv run poke-pipeline <job>` from the `pipeline/` folder next to the app (it needs `uv` installed and the
pipeline's own settings, such as `DATABASE_URL`, as for a terminal run) and shows the end of its output,
including when it fails. The job name must be on the fixed list and no shell is involved. Local mode is
off on Vercel, and `PIPELINE_LOCAL=off` turns it off anywhere else. Note that the jobs do real work
(the catalogue sync and YouTube jobs write to your database, alerts post to your webhook), exactly as when
run from a terminal.

For a deployed pipeline, the app calls it over the web instead. It needs to know where the pipeline is. Set these where the **app** runs (both stay on the server and are
never sent to the browser):

```
PIPELINE_URL=https://your-pipeline.vercel.app
PIPELINE_CRON_SECRET=        # the same value as the pipeline project's CRON_SECRET
```

Until they are set the section says so and shows this. The browser only sends the job's name, which must
be on the fixed list; the app adds the address and the secret itself, so the button cannot reach anywhere
else or run anything else. Failures are explained in plain words (wrong secret, unknown job, the job failed,
timed out, unreachable) without echoing what the pipeline sent back. On your own computer the pipeline is
a command, not a web address, so run a job there with `cd pipeline && uv run poke-pipeline <job>`.

## Deploying on Vercel

Two Vercel projects from this repo, plus a hosted Postgres. Argo is not used there:
Vercel Schedules do its job.

| Project         | Root directory | What it is                                                                                                                                              |
| --------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `poke-investor` | `/`            | The Next.js app. `vercel.json` schedules `refresh-prices` (daily 01:00 UTC) straight on the app.                                                        |
| `poke-pipeline` | `pipeline/`    | One Python function, `api/cron.py`, that runs a pipeline phase per call. `pipeline/vercel.json` holds the schedules (the same phases as `deploy/argo`). |

- **Database:** a Postgres reachable from both projects (Neon via the Vercel Marketplace
  works). The app uses the pooled `DATABASE_URL`; the pipeline prefers
  `DATABASE_URL_UNPOOLED`. Fill a new database with `npm run db:migrate` (or copy an
  existing one with `pg_dump | psql`).
- **Secrets (production):** the app needs `APP_PASSWORD` (set it before the first deploy,
  or the app is open to anyone), `CRON_TOKEN` and `CRON_SECRET` with the **same** value
  (Vercel sends `CRON_SECRET` as the bearer token), and optionally `APP_SESSION_SECRET`
  and the eBay keys. The pipeline needs its own `CRON_SECRET`; its function refuses every
  call without it.
- **Deploy:** `vercel deploy --prod` from `/` and again from `pipeline/`.
- **Run a job now:** `vercel schedules invoke <name>` (from the matching folder), then
  `vercel schedules executions list <name>`.
- **Limits that matter:** a function runs at most 300 seconds, a request body is capped
  at 4.5 MB (large screenshot imports or backup restores through the web UI can hit it),
  and Hobby schedules run at most every 15 minutes. Whisper (`TRANSCRIPT_METHOD=whisper`)
  and a local LLM (`OPENAI_BASE_URL=http://localhost…`) cannot run there: transcripts use
  YouTube captions, and `insights` needs an LLM the function can reach over the internet.
  Whisper is an optional install now (`uv sync --extra whisper`).

## PriceCharting integration

Per-item live price refresh is wired up. To enable:

1. Buy a [PriceCharting API token](https://www.pricecharting.com/api-documentation)
   and paste it on the **Settings** page.
2. On any item, set its **PriceCharting product ID** (numeric ID from a
   PriceCharting product page).
3. From the item detail page, click **Refresh from PriceCharting**.

The fetched USD price is automatically converted to the item's tracking
currency via the live FX rate, then stored as a `market_prices` row with
`source = 'pricecharting'`. The audit trail keeps the source so you can tell
manual entries from API-refreshed ones.

If you want to add a daily background worker that refreshes every item, the
server action `refreshPriceFromPriceCharting(itemId)` is the entry point —
wrap it in a cron job or schedule.

## Not built yet

- **TCGplayer official API** integration (Pro Seller account required); today the
  catalogue uses the free TCGCSV mirror.
- **More than one user.** The optional login is a single shared password.
