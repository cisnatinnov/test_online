# Hospital Information System

A Vue and Express hospital information system backed by PostgreSQL. It includes patient profiles and personal health monitoring, appointment booking, doctor and nurse workflows, pharmacy inventory and dispensing, billing and payments, and administration with audit logs.

## Run locally

Use Node.js 20.19.x or later in the 20.x line, or Node.js 22.12 or later, with PostgreSQL. Run the following from this directory in PowerShell.

```powershell
Copy-Item .env.example .env
npm ci
npm --prefix client ci
npm run build:fe
npm start
```

Before starting, create the PostgreSQL database named in `.env`, configure its credentials, and set distinct JWT secrets and an admin password. Configure email or WhatsApp delivery for sign-in verification. The server creates its tables and initial admin account at startup. Open [http://localhost:3001](http://localhost:3001) and sign in or register.

For frontend development, run `npm run dev:fe` in a second terminal and open [http://localhost:5174](http://localhost:5174). Set `VITE_API_URL` before starting Vite if you use a different backend port.

### Two-factor delivery

Configure SMTP with the `EMAIL_*` settings for email. For SMS, set `SMS_API_URL` and optionally `SMS_API_KEY`. For WhatsApp, set `WHATSAPP_API_URL` and optionally `WHATSAPP_API_KEY`. Each phone gateway must accept an HTTP POST with JSON fields `phone` and `message`, an optional bearer token, and return a successful HTTP status when it accepts the message. Use a gateway adapter if your provider expects a different request format.

SMS and WhatsApp appear at sign-in when their gateways are configured and the account has a phone number in international format, such as `+6281234567890`. When multiple options are available, choose a method and send the code. Codes expire after five minutes.

## Menu permissions

The sidebar, Vue routes, and hospital records API use the same role-to-resource map. The backend checks the account’s current role and applies record-level and field-level restrictions.

| Role | Menus and permitted actions | Access scope |
| --- | --- | --- |
| All signed-in roles | **Health** and **Profile**, including editing their own identity | Own records and identity |
| `admin` | **Administration** — manage users, staff profiles, Service Catalog, Clinical Templates, and the ICD-10 Catalog. **EMR** and **Pharmacy & Inventory Management** — review clinical records and prescriptions. **Audit Log** — review encounter and patient access. | EMR and prescriptions are read-only. |
| `doctor` | **EMR** — create and update encounters, diagnoses, and lab orders. **Pharmacy & Inventory Management** — issue and edit pending prescriptions and view the medication catalog with usable stock totals. | Appointment-linked clinical records are scoped to the assigned doctor. BMI and vital signs are available for patients assigned through an appointment. Inventory is read-only. |
| `nurse` | **Appointments** — check in patients by setting status to `checked_in`. **EMR** — record `vital_signs` and `patient_allergies`, collect lab specimens, and view doctor orders. | Nursing duties. Cannot sign off on final diagnoses or prescriptions. |
| `receptionist` | **Patients** — create and update patient records. **Appointments** — manage appointments and queue numbers using the doctor directory. **Billing & Payments** — use billing-only encounter and catalog references, generate invoices, and record payments. | Registration, scheduling, and billing fields only. Sensitive SOAP notes and diagnoses are excluded from API responses. |
| `pharmacist` | **Pharmacy & Inventory Management** — view incoming prescriptions and the associated patients' allergies for safety checks, log dispensing, and manage medications and batches, including restocking and expiry dates. | Pharmacy operations and the patient information needed for dispensing |

Patients (`user`) can book and view their own appointments in **My Appointments**. The `lab_technician` role has Health and Profile access.

### Sidebar pages and API permissions

Health and Profile are available to every signed-in role. The table covers the other sidebar pages. A dash indicates the page has no permission for that write operation.

| Sidebar group | Page and API resource | View | Create | Update |
| --- | --- | --- | --- | --- |
| Administration | Users (`users`) | `admin` | `admin` | `admin` |
| Administration | Clinical Templates (`clinical_templates`) | `admin` | `admin` | `admin` |
| Administration | Patient Accounts (`patient_accounts`) | `admin`, `receptionist` | - | - |
| Administration | Patients (`patients`) | `admin`, `receptionist` | `receptionist` | `receptionist` |
| Administration | Staff Profiles (`staff_profiles`) | `admin` | `admin` | `admin` |
| Administration | Service Catalog (`service_catalog`) | `admin` | `admin` | `admin` |
| Administration | ICD-10 Catalog (`icd10_catalog`) | `admin` | `admin` | `admin` |
| Administration | Audit Log (`audit_events`) | `admin` | - | - |
| Appointments | My Appointments (`my_appointments`) | `user` | `user` | - |
| Appointments | Appointments (`appointments`) | `nurse`, `receptionist`, `doctor` | `receptionist` | `nurse`, `receptionist` |
| Appointments | Doctor Directory (`doctor_directory`) | `receptionist` | - | - |
| Electronic Medical Records (EMR) | Encounters (`encounters`) | `doctor`, `admin` | `doctor` | `doctor` |
| Electronic Medical Records (EMR) | Encounter Diagnoses (`encounter_diagnoses`) | `doctor`, `admin` | `doctor` | `doctor` |
| Electronic Medical Records (EMR) | Vital Signs (`vital_signs`) | `doctor`, `nurse`, `admin` | `nurse` | - |
| Electronic Medical Records (EMR) | Patient Allergies (`patient_allergies`) | `nurse`, `admin` | `nurse` | - |
| Electronic Medical Records (EMR) | Lab Orders (`lab_orders`) | `doctor`, `nurse`, `admin` | `doctor` | `doctor`, `nurse` |
| Electronic Medical Records (EMR) | BMI (`bmi`) | `doctor`, `admin` | - | - |
| Pharmacy & Inventory Management | Medications (`medications`) | `pharmacist`, `doctor` | `pharmacist` | `pharmacist` |
| Pharmacy & Inventory Management | Medication Batches (`medication_batches`) | `pharmacist` | `pharmacist` | `pharmacist` |
| Pharmacy & Inventory Management | Prescriptions (`prescriptions`) | `doctor`, `nurse`, `pharmacist`, `admin` | `doctor` | `doctor` |
| Pharmacy & Inventory Management | Prescription Items (`prescription_items`) | `doctor`, `nurse`, `pharmacist`, `admin` | - | - |
| Pharmacy & Inventory Management | Patient Allergies (`dispensing_allergies`) | `pharmacist` | - | - |
| Pharmacy & Inventory Management | Dispensing Logs (`dispensing_logs`) | `pharmacist` | `pharmacist` | - |
| Billing & Payments | Billable Encounters (`billable_encounters`) | `receptionist` | - | - |
| Billing & Payments | Billable Services (`billable_services`) | `receptionist` | - | - |
| Billing & Payments | Billable Medications (`billable_medications`) | `receptionist` | - | - |
| Billing & Payments | Invoices (`invoices`) | `receptionist` | `receptionist` | - |
| Billing & Payments | Invoice Items (`invoice_items`) | `receptionist` | - | - |
| Billing & Payments | Payments (`payments`) | `receptionist` | `receptionist` | - |

Nurses can update appointments only from `booked` to `checked_in` and lab orders only from `ordered` to `sample_collected`. Administrators can inspect EMR records and prescriptions without editing them. Doctors see stock totals in Medications, while batch management is reserved for pharmacists.

### Security and audit

- Hide unauthorized top-level menus in the navigation. Within visible groups, show only the pages and actions the role can use.
- Enforce permissions on every backend endpoint. Check the role, permitted action, and record scope before returning or changing data. Apply the same checks to direct URLs, list responses, and exports.
- The application records patient identity and encounter reads and writes in `audit_events`, including patient account lists and billing encounter lookups. Events include the acting `user_id`, timestamp, action, and target ID when available. Denied patient and encounter menu requests and denied identity edits are recorded. Admins can review the events in **Audit Log**.
- Audit logging does not grant emergency access. A break-glass override would require a separately defined workflow.

## API access

Public registration creates a patient account with role `user`. API startup seeds the initial admin. Authenticated routes use a bearer token. Every signed-in role can create or update its own identity from Profile.

Sessions expire after **15 minutes of inactivity** or **8 hours from sign-in**, whichever comes first. The API enforces both limits. Authenticated API requests and throttled reports from browser interaction update the idle deadline. The browser returns the user to sign-in when the session expires. Existing tokens issued before this change require a fresh sign-in.

Role-specific records are available through `GET /api/hospital-records/:resource?page=1`, with 25 records per page. The response includes the record fields, rows, count, page size, record key, and permitted write actions. Create through `POST /api/hospital-records/:resource` and update through `PATCH /api/hospital-records/:resource/:id`. Use the resource keys in the permissions table. Reception links patient identity records to existing patient accounts. Billing snapshots catalog prices, associates the invoice with the encounter’s patient, and records payments against the remaining balance.

Doctors can use **Appointments** to find the appointment ID for a new encounter. A prescription is issued with its items in one transaction. Pending prescriptions can be edited or cancelled. The application preserves prescriptions once dispensing has begun. The stock total excludes expired batches and follows the same UTC expiry rule as dispensing.

Patients can open **My Appointments**, select a specialization and a doctor, and book a future date and time. The backend associates the booking with the signed-in patient. Each patient can see only their own bookings. Doctors appear in the picker after an admin sets their specialization. `GET /api/hospital-records/booking/doctors` returns specializations, and adding `?specialization=<name>` returns the matching doctors. Booking uses `POST /api/hospital-records/my_appointments` with `doctor_id` and `scheduled_at`.

Admins can create patient and lab technician accounts and update account contact details under **Users**. Existing account roles are retained. Clinical templates have a name, reusable content, and an active flag.

Admins can create a doctor, nurse, receptionist, or pharmacist account by selecting **Add staff account** in **Staff Profiles**. Enter the staff member’s username, email, initial password, and profile details. The account and profile are created together, and staff sign in through the existing two-factor authentication flow.

Personal Health, history, PDF export, and identity endpoints are scoped to the signed-in account. System totals at `GET /api/health/stats` require sign-in. Traffic statistics and the legacy patient account list require `admin`. Registration and login are public, 2FA requires a temporary sign-in token, and health, liveness, and readiness endpoints are public.

## Existing PEAS records

The extracted models keep the original PostgreSQL table names and relationships. For a new deployment with existing data, provision a separate target database and copy the `users`, `identity`, `bmi`, `bloodsugar`, and `vital_signs` rows from a secured PEAS backup. Restore them in that order, preserving IDs so the identity and reading relationships still resolve. For a legacy integer-ID database, run the ownership preflight below before starting the current application. Use an empty target before the initial admin is seeded. Existing users can sign in with their existing passwords after their accounts are copied and verification delivery is configured. The application does not copy or delete PEAS records at startup.

## Clinical schema

All application identifiers are UUIDs. An identity uses `user_id` as both its primary key and the foreign key to `users.id`. A user can have one identity. Identity API responses retain `id` and `id_user` as aliases for `user_id`.

- **Allergies** belong to an identity. Use `GET` or `POST /api/identities/:identityId/allergies` and `PUT` or `DELETE /api/identities/:identityId/allergies/:allergyId`. Send `allergen_name`, `severity`, and optional `reaction_notes` on writes. These identity endpoints are owner-scoped. The staff menus use separate role-specific allergy permissions.
- **Appointments** reference a patient account with role `user` and a doctor account with role `doctor`. PostgreSQL enforces both roles. An appointment can have multiple encounters, and an encounter can have multiple problems.
- **ICD-10 codes** standardize how diagnoses and other health conditions are recorded. A problem can reference one code from the `icd10_codes` lookup table and keep its own clinical findings and care plan. Fill the catalog from the ICD-10 edition used by your hospital before assigning codes. A problem can remain uncoded while its assessment is pending. [WHO ICD classification](https://www.who.int/standards/classifications/classification-of-diseases/international-classification-of-diseases)
- **Encounter Diagnoses** maps to `encounter_problems`. Doctors create and update diagnoses for their assigned encounters. Admins maintain the ICD-10 catalog and can review diagnoses.

On startup the PostgreSQL upgrade converts legacy integer keys and re-links readings to the owner UUID. It stops and rolls back if existing identities have duplicate or missing owners, since those records cannot fit a one-to-one relation without a data decision. Existing free-text allergies remain in `legacy_allergy_notes` because they have no recorded severity. Sign in again after the upgrade to obtain a UUID-based session.

## Resolve legacy identity ownership

The preflight command lists conflicting identity IDs and accounts with no identity. It reads the database without changing records. Run from the Hospital Information System directory.

```powershell
npm run db:uuid
```

For each shared owner, decide which identity belongs to that owner and assign the other identities to their correct accounts. For an identity without an owner, assign its correct account. Each identity needs a distinct existing account. Create any missing accounts through your existing administrative process before applying the assignments.

Save only the approved changes in an ownership JSON file. For example, to reassign legacy identity 42 to legacy user 87:

```json
[
  { "identity_id": 42, "user_id": 87 }
]
```

Apply the assignments with:

```powershell
npm run db:uuid -- --apply .\ownership.json
```

PostgreSQL applies the ownership changes and UUID conversion in one transaction. If any identity still has a missing or shared owner, the transaction rolls back. On success, start the API to finish schema setup. The readings follow their original identities through the conversion.

## EMR and pharmacy

Each EMR list displays the newest record per patient for that page. Encounters are ordered by encounter date, and other EMR records are ordered by creation time. Select a patient name to see that patient's paginated history. History tabs show the EMR pages available to the signed-in role. Use **Latest records** to return to the overview.

The history view uses `GET /api/hospital-records/:resource?patient_id=<uuid>&page=1`. The existing role and doctor-assignment scopes apply to both the overview and history, including direct API requests.

Lab orders and prescriptions reference an encounter. Prescription items reference catalog medications. A medication SKU is unique, and a batch number is unique within a medication. Prices use fixed-point decimals with two fractional digits.

New vital sign readings store the signed-in recorder's UUID. Legacy readings keep a null recorder unless an authenticated source can establish who recorded them.

Use `services/dispenseMedication.js` for pharmacy fulfillment. Pass the authenticated pharmacist's UUID and the selected item, batch, and quantity. The service checks the pharmacist role, batch medication, expiry date (UTC), available stock, and remaining prescribed quantity. It updates stock and prescription status in the same transaction as the dispensing log. Direct writes to the log bypass this workflow.

## Hospital record menus and billing

Billing presents encounter references without SOAP notes, diagnoses, or appointment reasons.

API startup creates `service_catalog`, `invoices`, `invoice_items`, and `payments` and applies PostgreSQL billing constraints. Invoice patients reference accounts with the `user` role. An invoice item references exactly one service or medication and stores the unit price at the time of billing. Payment records represent recorded payments.

## Verification

Run `npm test -- --runInBand` to exercise patient record isolation, booking, staff account creation, doctor and admin permissions, audit events, billing, and dispensing against disposable SQLite databases. Run `npm run build:fe` to verify the production frontend build.
