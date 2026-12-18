<div align="center">
  <img src="app/icon.svg" width="72" height="72" alt="">
  <h1>Portfolio Tracker</h1>
  <p><strong>Track investments, cash, debt and spending in one personal ledger.</strong></p>
  <p>Turkish interface · TRY reporting · Europe/Istanbul · Offline and private web editions</p>
  <p>
    <a href="#quick-start">Quick start</a> ·
    <a href="#explore-the-app">Features</a> ·
    <a href="#how-returns-work">Accounting</a> ·
    <a href="#private-web-setup">Web setup</a> ·
    <a href="#development">Development</a>
  </p>
</div>

**Portföyüm** helps you answer two different questions. How much did your wealth change, and how much of that change came from your investments? A salary deposit increases cash. A transfer moves money between accounts. A rising share price generates an investment gain. The ledger records each event separately so you can trace a dashboard total back to the entries behind it.

| | Offline file | Private web app |
|---|---|---|
| Run | Open a standalone HTML file | Run Next.js with a dedicated Supabase project |
| Save | Update a local JSON file or download a new copy | Sign in as the owner and save versioned changes |
| Prices | Use recorded prices and manual updates | Refresh quotes, exchange rates and price history |
| Best for | Exploring the demo or keeping a local ledger | Maintaining a shared view across your own devices |

> [!IMPORTANT]
> This project ships with synthetic examples. Keep your ledger in a separate, private location. Card names, institution rules and issuer mappings are examples. Review them before using your own data. The app records activity and never sends trades, transfers or payment orders.

## Quick start

Use **Node.js 22.18+** and **pnpm 12.29.0**. Run these commands from the repository root. The offline demo needs no account, database or API keys.

```sh
pnpm install --frozen-lockfile
pnpm offline
mkdir -p private
node --input-type=module <<'JS'
import { writeFileSync } from 'node:fs'
import { data } from './tests/example.mjs'

writeFileSync('private/demo.json', data, { flag: 'wx', mode: 0o600 })
JS
```

1. Open **`Portfoyum.html`** in Chrome. Click **Dosya seç** and select **`private/demo.json`**. The command above refuses to overwrite an existing demo.
2. Open **Genel bakış**. The [sample ledger](tests/example.mjs) starts with one unit of XYZ worth ₺10 and ₺90 in cash. Select XYZ to inspect the position.
3. Choose **İşlem ekle → Maaş** to preview a salary deposit. Check how the cash balance changes. Cancel to keep the demo intact, or confirm to save the entry.

If the browser grants write access, the app can update the selected file. Otherwise, keep the latest download and open it next time. The HTML file contains the app. The JSON file holds your records.

## Explore the app

### Investments and performance

| Screen | What you can do |
|---|---|
| **Genel bakış** · Overview | Check net wealth, daily gains and losses, portfolio weights, the holdings heatmap and each asset’s contribution to the day. Inspect recent trades and the date of the last available quote. |
| **İşlemler** · Transactions | Review the order list and ledger. Enter purchases, sales, quantities, commissions, withholding tax, execution times, prices and FX rates. Preview the effect before saving. Correct or cancel an entry while retaining the original. |
| **Gelişim** · Performance | Switch between wealth and cumulative profit charts. Explore daily, weekly, monthly and custom periods, inspect 15-minute data where available, and drill into individual days on the return calendar. |
| **Analiz** · Analysis | Compare assets across months, inspect the return heatmap, review allocation, commissions and withholding, and compare the same investment schedule with a money market fund. |
| **Varlık** · Asset detail | Examine remaining cost, realized and unrealized results, transaction history and the split between price and currency effects. See the portion attributable to entrusted capital. |

For foreign equities, choose automatic, USD or TRY display. The app can show the lira equivalent beneath foreign amounts. Light and dark themes, a balance mask and a lock control help when viewing the dashboard on a shared screen.

### Cash flow and budgeting

- **Hesaplar · Accounts** separates available cash, unsettled proceeds and buying power by account and currency. Record transfers, currency exchanges, settlement and documented one-cent adjustments. Review estimated idle-cash interest separately from posted interest.
- **Gelirler · Income** compares recorded salaries with a 12-month schedule when a salary plan exists. It also lists reimbursements and interest. Planned income affects wealth only after you record it.
- **Harcamalar · Spending** groups purchases by transaction month or payment due month. Select one month, several months or all months. Search, filter, sort groups by net amount and inspect category totals. Review installments, unmatched purchases and original statement lines. Edit names and categories while preserving the source.
- **Borçlar · Liabilities** tracks opening card debt, new charges, repayments and other amounts owed. Link entrusted principal to the asset holding it and follow the remaining obligation through a sale or repayment.
- **Mutabakat · Reconciliation** brings together opening balance checks, import discrepancies and price warnings. Review corrections to opening trades, including dates, quantities, fees and missing tax details.
- **Ayarlar · Settings** controls currency display, local data management, JSON backups and access controls.

**Two useful distinctions.** A card purchase counts toward spending. Paying the card settles the liability without counting the purchase twice. A physical cash expense entered under **Nakit** affects TRY spending statistics only. It creates no account and leaves wealth and investment returns unchanged.

## How returns work

The [calculation engine](lib/engine.ts) uses Decimal.js with 48-digit precision. It starts from an opening snapshot and replays subsequent entries in order. Corrections reference the original entry, so the ledger can reconstruct the effective history.

| Calculation | Rule |
|---|---|
| Net wealth | Investments plus cash and unsettled proceeds, less entrusted amounts and liabilities. |
| Position cost | Choose weighted average, first in first out (FIFO) or specific lots. Open positions use the cost of the remaining units. Closed trades retain their realized results. |
| Period return | Divide investment profit or loss by average capital employed over the period. The daily calculation accounts for peak exposure and reuse of capital. This measure differs from TWR and XIRR. |
| Daily result | Start at the previous close in Istanbul time. A last-session move shown for context does not count again today. |
| Currency effects | Retain the trade conversion rate and its source. Value open positions with the latest available rate and track FX gains on foreign cash separately. |
| Entrusted capital | Under the included rule, the obligation is capped at the linked asset’s value. The asset view separates the owner’s result from the entrusted share. |
| Money market fund (PPF) | Simulate investing the same amount on each purchase and selling the same proportion on each sale. The comparison uses available fund history and its own withholding assumptions. It leaves ledger results unchanged. |

Missing inputs matter. The app flags estimated prices and identifies positions excluded from totals when exchange rates or tax details are missing. Review the [accounting rules](docs/ACCOUNTING_RULES.md) for settlement, out-of-session orders, historical spending and benchmark assumptions.

## Market data

The web app keeps historical closes, net asset values and FX rates separate from the latest quotes. Refreshing prices leaves the transaction ledger intact.

| Coverage | Sources in the [market adapters](lib/market.ts) |
|---|---|
| TEFAS funds | Fonfiyat daily net asset values |
| Borsa İstanbul shares and ETFs | Borsa İstanbul closing bulletins and delayed Yahoo Finance quotes |
| US equities | Finnhub and Alpaca, depending on credentials and data availability |
| Crypto pairs in TRY | BtcTurk quotes, daily history and intraday bars |
| Foreign exchange | Central Bank of Türkiye reference rates, Yahoo Finance and a weekend USDT/TRY proxy where applicable |

A visible tab requests quotes every 30 seconds and pauses polling when hidden. Broader refreshes fill historical gaps. The app shows quote timestamps, warns about stale data and flags unusually large price changes. A scheduled Supabase function can refresh data while the app is closed. Provider coverage, delays, quotas and trading calendars limit what is available. See [market data notes](docs/MARKET_DATA.md).

## Imports and backups

The optional Python tools work with the project’s workbook layout and local statement files. Run them in a virtual environment and keep their output private.

```sh
python3 -m venv private/venv
. private/venv/bin/activate
python3 -m pip install -r requirements.txt
python3 scripts/import.py private/master.xlsx
```

Review the preview before running `python3 scripts/import.py private/master.xlsx --write`. It creates `private/portfolio.json` and refuses to overwrite it. Run `node scripts/check.mjs` to check the opening totals. The [importer](scripts/import.py) also accepts a nine-table Notion JSON export and tab-separated trade data for reconciliation.

Use `python3 scripts/statement.py private/statement.pdf` to extract candidate dates and amounts from PDF, CSV or XLSX files into `private/review/`. Add `--ocr` for scanned documents with Tesseract and the Turkish and English language packs installed. Review the output manually. The extractor never posts entries automatically. Legacy XLS and full bank-specific parsing are unsupported.

> [!WARNING]
> JSON exports are unencrypted. Store backups on encrypted storage and test restoration in isolation. A screen mask, an audit log and a private Git repository cannot protect a misplaced export.

## Private web setup

Use an independent test environment. Keep existing production credentials and personal records out of this copy.

1. Create a Supabase project, disable public signup and provision one verified owner. Follow the [deployment notes](docs/DEPLOYMENT.md) for the initial migration and owner gate setup.
2. Apply the remaining [migrations](supabase/migrations) in filename order, including all timestamped files. Run [database checks](supabase/checks.sql). Review row-level security, storage permissions and revision conflicts.
3. Copy [`.env.example`](.env.example) to an untracked `.env.local` and fill only the settings you need. Keep the gate secret on the server and store its hash in the database.
4. Run `pnpm dev`. Check unauthorized access and origin handling before signing in. Preview a synthetic JSON import and verify the resulting balances before confirming.
5. For background processing, review the [journal](supabase/functions/journal) and [price](supabase/functions/prices) functions, [journal setup](supabase/journal.sql) and [price schedule](supabase/schedule.sql). These require separate configuration.

| Purpose | Environment variables |
|---|---|
| Owner access and server configuration | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `OWNER_ID`, `APP_ORIGIN`, `PORTFOLIO_GATE` |
| Optional US market feeds | `FINNHUB_KEY`, `ALPACA_KEY`, `ALPACA_SECRET` |
| Optional assistant integration | `MCP_RESOURCE`, `MCP_CLIENT_IDS`, `MCP_CONFIRM_SECRET` |

The web routes handle [ledger and session access](app/api/book/route.ts), [market refreshes](app/api/prices/route.ts) and [spending records](app/api/spending/route.ts). The server checks ownership, request origin and revisions for protected writes. The [Vercel build guard](scripts/guard.mjs) permits preview deployments only.

### Assistant integration

The experimental [Model Context Protocol endpoint](app/mcp/route.ts) exposes 14 read tools covering holdings, returns, transactions, balances, liabilities, income, spending, wealth history, prices and reconciliation. A proposed write requires a signed five-minute preview followed by a matching confirmation. Require explicit human approval in the client.

The repository does not provide a ready-to-use OAuth service. Configure the consent screen, token claims and client scopes separately. Verify read-only access first. See [MCP setup](docs/MCP_SETUP.md) and the [assistant workflow](docs/ASSISTANT.md).

## Development

The React interface runs in Next.js or as an esbuild-generated offline bundle. Both use the same TypeScript engine. Vitest and PGlite exercise the accounting and database rules. JSDOM and Playwright cover the interface.

**Before committing**, install Gitleaks 8.30.1 and run `git config core.hooksPath .githooks` once per clone. The [pre-commit hook](.githooks/pre-commit) checks a snapshot of the entire Git index against [file and privacy rules](scripts/privacy.mjs) and scans it for secrets. Review staged financial text manually as well.

```sh
pnpm check                       # TypeScript
pnpm test                        # Accounting, market, session and database tests
pnpm offline                     # Generate Portfoyum.html
node tests/dom.mjs               # Offline screens and preview
pnpm build                       # Compile the web app
pnpm exec playwright install chromium
pnpm smoke                       # Offline desktop and mobile flows
node tests/prices.mjs            # Web flows with simulated market responses
```

To use an installed Chrome browser, set `CHROME` to its executable path and skip the Chromium download. The optional `BACKUP` and `LIVE` tests are excluded from the standard synthetic workflow.

Further reading in Turkish · [Data model](docs/DATA_MODEL.md) · [Accounting rules](docs/ACCOUNTING_RULES.md) · [Project status](docs/HANDOFF.md) · [Changelog](CHANGELOG.md)

## Contributing safely

Use synthetic data in issues, pull requests, screenshots and tests. Run the local hook before pushing. [Privacy checks](.github/workflows/privacy.yml) run on pushes and pull requests, scan the checked-out files and search Git history for secrets. CI runs after upload, so it cannot prevent an initial disclosure. If you expose a credential, revoke or rotate it immediately.

## License

[MIT](LICENSE) covers the source code and accompanying documentation. Third-party market data remains subject to each provider’s terms.
