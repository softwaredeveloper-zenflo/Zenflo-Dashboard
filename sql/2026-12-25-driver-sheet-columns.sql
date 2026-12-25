-- Driver onboarding details from the driver sheet ("Rental Pro" tab).
-- Additive only: new optional columns, nothing changed or removed.
alter table drivers
  add column if not exists father_name text,
  add column if not exists marital_status text,
  add column if not exists children text,
  add column if not exists aadhaar_no text,
  add column if not exists pan_no text,
  add column if not exists home_city text,
  add column if not exists reference text,
  add column if not exists loan text,
  add column if not exists joined_on date,
  add column if not exists documents_url text,
  add column if not exists from_sheet boolean not null default false;
