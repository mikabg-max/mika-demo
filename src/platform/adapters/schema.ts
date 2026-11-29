import { DECISION_LIMIT_CENTS, MAX_REFUND_CENTS, decisionLimitMessage } from '../policy.js';
import { REFUND_CATEGORIES, type Role } from '../types.js';

const sqlList = (values: readonly string[]) => values.map((v) => `'${v.replaceAll("'", "''")}'`).join(', ');

const decisionLimitGuards = (Object.keys(DECISION_LIMIT_CENTS) as Role[])
  .filter((role) => Number.isFinite(DECISION_LIMIT_CENTS[role]))
  .map(
    (role) => `  IF NEW.role = '${role}' AND EXISTS (SELECT 1 FROM refunds WHERE id = NEW.refund_id AND amount_cents > ${DECISION_LIMIT_CENTS[role]}) THEN
    RAISE EXCEPTION '${decisionLimitMessage(role)}';
  END IF;
`,
  )
  .join('');

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS platform_meta (
  key text PRIMARY KEY,
  value text NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  ssn text NOT NULL CHECK (ssn ~ '^[0-9]{3}-[0-9]{2}-[0-9]{4}$')
);

CREATE TABLE IF NOT EXISTS team_memberships (
  email text PRIMARY KEY CHECK (email = lower(email)),
  team text NOT NULL
);

CREATE TABLE IF NOT EXISTS refunds (
  id bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
  team text NOT NULL,
  customer_id text NOT NULL REFERENCES customers(id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0 AND amount_cents <= ${MAX_REFUND_CENTS}),
  category text NOT NULL CHECK (category IN (${sqlList(REFUND_CATEGORIES)})),
  reason text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  created_by text NOT NULL CHECK (created_by = lower(created_by)),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS decisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  refund_id bigint NOT NULL REFERENCES refunds(id),
  decided_by text NOT NULL,
  role text NOT NULL CHECK (role IN ('agent', 'manager', 'compliance')),
  decision text NOT NULL CHECK (decision IN ('approve', 'reject')),
  comment text NOT NULL DEFAULT '',
  decided_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (refund_id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_email text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  target text NOT NULL DEFAULT '',
  result text NOT NULL CHECK (result IN ('success', 'denied')),
  reason text NOT NULL DEFAULT ''
);

CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only: % is not allowed', TG_OP;
END $$;

DROP TRIGGER IF EXISTS audit_log_no_update_delete ON audit_log;
CREATE TRIGGER audit_log_no_update_delete BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log;
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_append_only();

CREATE OR REPLACE FUNCTION refunds_decided_is_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'refunds cannot be deleted';
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'refund % is already % and cannot change', OLD.id, OLD.status;
  END IF;
  IF NEW.amount_cents <> OLD.amount_cents OR NEW.created_by <> OLD.created_by
     OR NEW.team <> OLD.team OR NEW.customer_id <> OLD.customer_id
     OR NEW.category <> OLD.category OR NEW.reason <> OLD.reason THEN
    RAISE EXCEPTION 'only the status of a refund can change';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS refunds_final ON refunds;
CREATE TRIGGER refunds_final BEFORE UPDATE OR DELETE ON refunds
  FOR EACH ROW EXECUTE FUNCTION refunds_decided_is_final();

CREATE OR REPLACE FUNCTION decisions_no_self_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM refunds WHERE id = NEW.refund_id AND created_by = NEW.decided_by) THEN
    RAISE EXCEPTION 'self-approval is not allowed';
  END IF;
  IF EXISTS (SELECT 1 FROM refunds WHERE id = NEW.refund_id AND status <> 'pending') THEN
    RAISE EXCEPTION 'refund is already decided';
  END IF;
${decisionLimitGuards}  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS decisions_guard ON decisions;
CREATE TRIGGER decisions_guard BEFORE INSERT ON decisions
  FOR EACH ROW EXECUTE FUNCTION decisions_no_self_approval();

CREATE OR REPLACE FUNCTION decisions_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'decisions are immutable';
END $$;

DROP TRIGGER IF EXISTS decisions_no_update_delete ON decisions;
CREATE TRIGGER decisions_no_update_delete BEFORE UPDATE OR DELETE ON decisions
  FOR EACH ROW EXECUTE FUNCTION decisions_immutable();
`;
