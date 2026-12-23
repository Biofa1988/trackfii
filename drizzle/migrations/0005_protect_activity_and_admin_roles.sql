CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND auth.uid() IS DISTINCT FROM _user_id THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = _user_id AND role = _role
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.protect_activity_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'user_settings' THEN
    NEW.updated_at := now();
  ELSIF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_assets_activity_timestamp
BEFORE INSERT OR UPDATE ON public.assets
FOR EACH ROW EXECUTE FUNCTION public.protect_activity_timestamps();

CREATE TRIGGER protect_transactions_activity_timestamp
BEFORE INSERT OR UPDATE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.protect_activity_timestamps();

CREATE TRIGGER protect_dividends_activity_timestamp
BEFORE INSERT OR UPDATE ON public.dividends
FOR EACH ROW EXECUTE FUNCTION public.protect_activity_timestamps();

CREATE TRIGGER protect_price_alerts_activity_timestamp
BEFORE INSERT OR UPDATE ON public.price_alerts
FOR EACH ROW EXECUTE FUNCTION public.protect_activity_timestamps();

CREATE TRIGGER protect_user_settings_activity_timestamp
BEFORE INSERT OR UPDATE ON public.user_settings
FOR EACH ROW EXECUTE FUNCTION public.protect_activity_timestamps();