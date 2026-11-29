# Documentation summary

This summary covers the five files in `docs/`: deployment guidance, two poultry record workbooks, a record-keeping guide, and a batch-naming guide.

## Deployment guidance (`deployment.md`)

- The production setup uses Vercel and a separate Supabase production project. Keep preview and production environments separate, and store secrets in protected environment settings.
- The canonical production URL is `https://flockledgerupdated.vercel.app`; configure `NEXT_PUBLIC_APP_URL` and matching Supabase Site URL and redirect allowlists.
- The current CI workflow checks types, lint, unit tests, and the production build. It does not deploy or apply database migrations; Vercel Git integration must be configured separately.
- Supabase's default email sender is unsuitable for public signups (team-member recipients only and a low rate limit). Configure custom SMTP or an Email Hook, confirmation and password-reset templates, and appropriate redirects.
- Apply migrations in order, first against staging. Review SQL, permissions, row-level security, functions, and data effects. Run migrations from a trusted environment; do not expose the database URL to client code or untrusted pull-request jobs.
- Before launch, decide backup/PITR retention and recovery ownership, and perform a restore drill. The document also calls for production security settings, abuse protection, monitoring and redacted logs, error reporting, and privacy/retention/support planning.

## Poultry records workbooks

### `Poultry_Records_Workbook.xlsx`

The blank operating template is a multi-sheet record system for broiler and kienyeji farms. Its sheets cover setup, batches, daily records, weights, feed, health, sales, cashbook, inventory and stock movements, assets, dashboards, bird-specific guides, a feed planner, equipment counts, and editable dropdown lists.

- Blue cells are for entry, grey cells are calculated, yellow rows show examples, and bright-yellow cells are editable settings. The workbook warns users not to delete template rows.
- The intended workflow is to register a batch first, then use its ID in the operational sheets. Daily records track flock counts and conditions; sales and cashbook entries support revenue, cost, balance, and profitability reporting.
- The dashboard calculates flock and financial summaries, including mortality, feed stock, receivables, cash balance, and batch profitability. Cashbook expenses need a batch tag to be attributed to a batch.
- The broiler and kienyeji guides and feed planner provide editable estimates for feed, growth, and costs. The equipment sheet estimates feeder and drinker counts. These are planning aids, not veterinary or supplier instructions.
- The template has finite prebuilt entry ranges (for example, 1,500 daily/cashbook rows and 500 sales rows); preserve its formulas and layout when entering data.

### `Poultry_Records_Workbook_EXAMPLE.xlsx`

This is the same workbook structure with demonstration data entered. It illustrates how the sheets and dashboard work together; it is not a clean farm template. For example, it includes a cashbook opening balance of KES 100,000 and populated sample entries in operational sheets. Use the blank workbook for real records unless intentionally adapting the example.

## Poultry record-keeping guide (`Poultry_Record_Keeping_Guide.pdf`)

The guide explains why records should be batch-based, written at the point of work, use consistent units, and be reviewed regularly. It recommends the owner/manager review and sign weekly, and retaining paper originals for at least two years while transferring records into a workbook.

It describes records and frequencies for batch registers, daily house conditions and counts, brooding temperature/humidity, feed stocks, weekly weights, vaccination and treatment events, mortality/post-mortems, biosecurity, sales, cash, labour, utilities, assets, and repairs. It provides example columns and entries, a batch closing report, and formulas for mortality, feed per bird, water-to-feed ratio, average weight, uniformity, FCR, cost per kg, and profit per bird.

The suggested routine is daily house and cash recording, weekly weighing and stock checks/reconciliation, monthly inventory and cash review, end-of-batch reporting and cleanout, and annual asset and batch review. Targets and schedules are general guides; the document says to follow the chick strain, feed-company chart, product label, and veterinarian or county veterinary officer.

## Batch naming guide (`Rosy_Poultry_Farm_Batch_Naming_Guide.pdf`)

The recommended unique ID format is `RPF-BR-2611-01`: farm prefix (`RPF`), bird type (`BR` broiler or `KJ` kienyeji), placement year/month (`YYMM`), and sequence within that month. Add a house letter after the bird type when needed, such as `RPF-BR-A-2611-01`.

The guide says never reuse or rename an ID; create it in the Batches sheet first, then use the same exact spelling everywhere. Use uppercase letters, digits, and hyphens, check the month's last sequence, and keep the Batches sheet as the master list. The workbook's batch dropdowns then use those registered IDs.

## How the documents fit together

The two PDFs define recommended operating records and consistent batch IDs. The Excel template implements those records and adds calculations and planning tools; the example workbook demonstrates them with sample entries. The deployment document covers how the FlockLedger web application is hosted and operated, including its separate Supabase/Vercel environments and migration, authentication, security, recovery, and monitoring setup.
