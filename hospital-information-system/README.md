# Hospital Information System

A standalone Vue and Express application for the Health Monitoring feature moved from PEAS. The monitor records BMI, blood sugar, and vital signs with per-patient histories. It also includes patient administration, PDF reports, and the existing risk, trend, alert, and population APIs.

## Run locally

Use Node.js 20.19+ or 22.12+ and PostgreSQL. Run the following from this directory in PowerShell.

```powershell
Copy-Item .env.example .env
npm ci
npm --prefix client ci
npm run build:fe
npm start
```

Before starting, create the PostgreSQL database named in `.env`, configure its credentials, and set distinct JWT secrets and an admin password. Configure email or WhatsApp delivery for sign-in verification. The server creates its tables and initial admin account at startup. Open [http://localhost:3001](http://localhost:3001) and sign in or register.

For frontend development, run `npm run dev:fe` in a second terminal and open [http://localhost:5174](http://localhost:5174). Set `VITE_API_URL` before starting Vite if you use a different backend port.

## Existing PEAS records

The extracted models keep the original PostgreSQL table names and relationships. For a new deployment with existing data, provision a separate target database and copy the `users`, `identity`, `bmi`, `bloodsugar`, and `vital_signs` rows from a secured PEAS backup. Restore them in that order, preserving IDs and resetting the target ID sequences. Use an empty target before the initial admin is seeded. Existing users can sign in with their existing passwords after their accounts are copied and verification delivery is configured. The application does not copy or delete PEAS records at startup.

## Verification

Run `npm test -- --runInBand` here to exercise the health routes with a disposable SQLite database.
