-- Add unified optional residential address and emergency contact columns to public.users
-- so Admin, HR, and Payroll staff profiles share the same canonical account attributes as Riders.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS street_address text,
  ADD COLUMN IF NOT EXISTS barangay text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS province text,
  ADD COLUMN IF NOT EXISTS zip_code text,
  ADD COLUMN IF NOT EXISTS emergency_contact_name text,
  ADD COLUMN IF NOT EXISTS emergency_contact_phone text;

-- Backfill existing Rider-linked users from public.riders where null
UPDATE public.users u
SET street_address = COALESCE(u.street_address, r.street_address),
    barangay = COALESCE(u.barangay, r.barangay),
    city = COALESCE(u.city, r.city),
    province = COALESCE(u.province, r.province),
    zip_code = COALESCE(u.zip_code, r.zip_code),
    emergency_contact_name = COALESCE(u.emergency_contact_name, r.emergency_contact_name),
    emergency_contact_phone = COALESCE(u.emergency_contact_phone, r.emergency_contact_phone)
FROM public.riders r
WHERE u.rider_id = r.id
  AND (
    u.street_address IS NULL
    OR u.barangay IS NULL
    OR u.city IS NULL
    OR u.province IS NULL
    OR u.zip_code IS NULL
    OR u.emergency_contact_name IS NULL
    OR u.emergency_contact_phone IS NULL
  );
