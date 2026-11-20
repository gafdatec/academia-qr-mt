-- B5 sites checks
ALTER TABLE public.sites ADD CONSTRAINT sites_code_format_chk CHECK (code ~ '^[A-Z]{2,5}-[0-9]{2,3}$');
ALTER TABLE public.sites ADD CONSTRAINT sites_coordinates_pair_chk CHECK ((latitude IS NULL) = (longitude IS NULL));
ALTER TABLE public.sites ADD CONSTRAINT sites_coordinates_range_chk CHECK ((latitude IS NULL OR latitude BETWEEN -90 AND 90) AND (longitude IS NULL OR longitude BETWEEN -180 AND 180));
ALTER TABLE public.sites ADD CONSTRAINT sites_settings_range_chk CHECK (check_in_opens_minutes_before >= 0 AND check_in_opens_minutes_before <= 180 AND late_tolerance_minutes >= 0 AND late_tolerance_minutes <= 120 AND payment_grace_days >= 0 AND payment_grace_days <= 60 AND due_soon_reminder_days >= 0 AND due_soon_reminder_days <= 30);
