-- Profile owners can edit their public details. Privileged roles are assigned by the backend.
REVOKE UPDATE ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT UPDATE (display_name, avatar_url, phone) ON public.profiles TO authenticated;
