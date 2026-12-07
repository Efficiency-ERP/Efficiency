-- Pin the search path of the updated_at trigger function (Supabase advisor 0011).
alter function private.touch_updated_at() set search_path = '';
