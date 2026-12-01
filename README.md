# AfyaTrack

AfyaTrack is a learning portfolio application for facility operations and healthcare statistics, starting with a fictional Garissa County facility. It uses JavaScript, Express, EJS, MySQL, and Chart.js. Every bundled patient name, case, count, and medicine record is fictional demonstration data.

> This is an educational prototype. Do not enter real patient or clinical information. It has not been reviewed or approved for clinical use or production handling of health information.

## Features implemented

- Responsive facility dashboard with live MySQL counts, attendance and service charts, upcoming appointments, and low-stock alerts.
- Login with bcrypt password hashing, server-side MySQL sessions, CSRF tokens, login throttling, and administrator, nurse, and analyst roles.
- Patient register with generated patient numbers, search, detail pages, and updates.
- Appointment scheduling, rescheduling, and status changes.
- Antenatal, postnatal, and child immunization records.
- Aggregate disease case reporting by disease, date, and subcounty.
- Medicine register, reorder alerts, stock adjustment transactions, and movement history.
- Date-range reports and CSV exports containing aggregate counts without patient names or identifiers.
- Audit log entries for sign-in, patient access and changes, account changes, appointment operations, case reports, and stock changes.
- Optional fictional demo data for portfolio walkthroughs.

## Project structure

```text
AfyaTrack/
├── database/
│   └── schema.sql             MySQL tables and indexes
├── scripts/
│   ├── create-admin.js        Generates the first administrator account
│   ├── seed-demo.js           Adds clearly labelled fictional records
│   └── setup-database.js      Creates the schema in the configured database
├── static/
│   ├── css/styles.css         Responsive design system and page styles
│   └── js/dashboard.js        Chart.js charts and mobile navigation
├── templates/                 EJS pages and shared layout
├── database.js                MySQL connection pool
├── server.js                  Express routes, authentication, and workflows
├── package.json               JavaScript dependencies and commands
└── .env.example               Local environment variable template
```

## Local setup (Windows)

1. Install Node.js 20 or newer and MySQL 8.0 or newer. During MySQL setup, remember the local administrator password.
2. In the project folder, copy `.env.example` to `.env` and set `DB_PASSWORD` to your local MySQL password. Keep `.env` private; it is ignored by Git.
3. Install JavaScript dependencies:

   ```powershell
   npm install
   ```

4. Create the schema:

   ```powershell
   npm run db:setup
   ```

   By default, the setup uses local MySQL's `root` account and creates the `afyatrack` database. For better local practice, create the database and a dedicated MySQL account as shown below, put those credentials in `.env`, and set `CREATE_DATABASE=false`.

5. Generate the first administrator account:

   ```powershell
   npm run create-admin
   ```

   The script prints a random one-time password. Save it somewhere private; it cannot be recovered from the database. Sign in as the username configured by `ADMIN_USERNAME` (default `admin`). Add nurse and analyst accounts from **User accounts**.

6. Optionally add the fictional sample records:

   ```powershell
   npm run seed:demo
   ```

7. Start AfyaTrack:

   ```powershell
   npm start
   ```

   Open `http://localhost:3000`. For auto-restart while editing, use `npm run dev`.

## Local MySQL account (optional)

Using MySQL Workbench or the MySQL command line as a database administrator, create the database and a local application account. Replace the example password with a unique local secret:

```sql
CREATE DATABASE afyatrack CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'afyatrack_app'@'localhost' IDENTIFIED BY 'use-a-long-local-password';
GRANT ALL PRIVILEGES ON afyatrack.* TO 'afyatrack_app'@'localhost';
```

Set `DB_USER=afyatrack_app`, its `DB_PASSWORD`, and `CREATE_DATABASE=false` in `.env`, then run `npm run db:setup`. The account needs table creation privileges for setup and session storage. Never expose the database to the public internet.

Generate a strong production session key with Node.js:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Put the output in `SESSION_SECRET` and set `NODE_ENV=production` only behind HTTPS. Production hosting also needs secure secret storage, HTTPS, backups, monitoring, restricted database access, and a privacy/security review.

## Role access

| Role | Access |
|---|---|
| Administrator | Clinical workflows, inventory, reports, and user account management |
| Nurse | Patient, appointment, maternal/child, disease report, and inventory workflows |
| Data analyst | Dashboard, aggregate disease reports, inventory read access, and aggregate analytics/CSV |

Analysts do not see patient names or patient-level appointment exports. Application forms use parameterized SQL, server-side validation, CSRF checks, password hashing, and session cookies marked HTTP-only and SameSite. Security controls here are a learning baseline, not a substitute for a professional assessment.

## Verification

Run the included project/template checks with:

```powershell
npm test
```

For a full manual workflow check, sign in as administrator, add a nurse and analyst, register a fictional patient, create and reschedule an appointment, add a care record, add a disease report, add a medicine and adjust its stock, then view a date-range report and download the aggregate CSV. Confirm each role sees only its allowed pages. Use only obviously fictional details.

Chart.js and the optional web fonts load from CDNs, so charts and those fonts need an internet connection. The dashboard shell and forms remain usable without the chart CDN.

## Learning roadmap

The first portfolio version now includes the dashboard, CRUD workflows, basic role-based access, and MySQL persistence. Good next steps are automated route tests against a disposable test database, migrations/versioned schema changes, stricter password recovery and account lifecycle flows, analytics using a separately controlled de-identified dataset, accessibility review, Kenyan health data/privacy review, and deployment hardening. Do not use this prototype to make clinical decisions or process real patient information.
