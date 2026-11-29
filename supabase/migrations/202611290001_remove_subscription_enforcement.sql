-- Subscription screens and APIs are removed from the product. Keep the
-- historical subscription records and migration dependencies, but make sure
-- those records cannot limit batch creation or staff provisioning.
update public.subscription_enforcement_config
set enabled = false
where singleton;

revoke update on public.subscription_enforcement_config from service_role;

