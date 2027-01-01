-- Tenant isolation, enforced by PostgreSQL.
--
-- withTenant() in src/lib/db.ts switches each transaction to the role app_tenant
-- and sets app.organisation_id. The policies below then hide every row that
-- belongs to another organisation, even if a query forgets its WHERE clause.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_tenant') THEN
    CREATE ROLE app_tenant NOLOGIN;
  END IF;
  -- Lets the user in DATABASE_URL switch to app_tenant.
  EXECUTE format('GRANT app_tenant TO %I', current_user);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO app_tenant', current_schema());
END $$;

-- The current organisation, or NULL when none is set. NULL matches no row.
CREATE FUNCTION current_organisation_id() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.organisation_id', true), '') $$;

-- 1. What the tenant role may do at all. Tables not listed here (WebhookEvent)
--    and columns not listed (User.passwordHash) can't be touched.
GRANT SELECT ON "Organisation" TO app_tenant;
GRANT UPDATE ("name", "deletedAt") ON "Organisation" TO app_tenant;
GRANT SELECT ("id", "name", "email") ON "User" TO app_tenant;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Membership", "Feedback" TO app_tenant;
GRANT SELECT, INSERT, UPDATE ON "Invite", "Subscription", "UsageCounter" TO app_tenant;
GRANT SELECT, INSERT ON "AuditLog", "Email" TO app_tenant; -- append-only
GRANT SELECT ON "Payment" TO app_tenant; -- only webhooks record payments

-- 2. Which rows it may do it to.
ALTER TABLE "Organisation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Organisation" TO app_tenant
  USING ("id" = current_organisation_id());

ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "User" FOR SELECT TO app_tenant
  USING (EXISTS (
    SELECT 1 FROM "Membership" m
    WHERE m."userId" = "User"."id" AND m."organisationId" = current_organisation_id()
  ));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'Membership', 'Invite', 'Subscription', 'Payment',
    'UsageCounter', 'Feedback', 'AuditLog', 'Email'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO app_tenant
         USING ("organisationId" = current_organisation_id())
         WITH CHECK ("organisationId" = current_organisation_id())', t);
  END LOOP;
END $$;
