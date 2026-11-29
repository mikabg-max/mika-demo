import { describe, expect, it } from 'vitest';
import {
  AGENT_MAX_CENTS,
  COMPLIANCE_MAX_CENTS,
  decidersFor,
  decisionLimitMessage,
  describeDeciders,
  describeDecisionLimits,
  formatDollars,
  MAX_REFUND_CENTS,
} from '../src/platform/policy.js';
import { SCHEMA_SQL } from '../src/platform/adapters/schema.js';
import { REFUND_CATEGORIES } from '../src/platform/types.js';

describe('policy wording', () => {
  it('names who may decide each amount', () => {
    expect(describeDeciders(decidersFor(AGENT_MAX_CENTS))).toBe('Any role');
    expect(describeDeciders(decidersFor(AGENT_MAX_CENTS + 1))).toBe('Manager or compliance');
    expect(describeDeciders(decidersFor(COMPLIANCE_MAX_CENTS + 1))).toBe('Manager');
  });

  it('describes the limits and storage-guard messages from the constants', () => {
    expect(describeDecisionLimits()).toBe('Agents up to $500, compliance up to $5,000, managers any amount.');
    expect(decisionLimitMessage('agent')).toBe('agents can only decide refunds up to $500');
    expect(decisionLimitMessage('compliance')).toBe('compliance can only decide refunds up to $5,000');
    expect(formatDollars(12_345)).toBe('$123.45');
  });

  it('builds the schema from the policy constants', () => {
    expect(SCHEMA_SQL).toContain(`amount_cents <= ${MAX_REFUND_CENTS})`);
    expect(SCHEMA_SQL).toContain(`amount_cents > ${AGENT_MAX_CENTS}) THEN\n    RAISE EXCEPTION '${decisionLimitMessage('agent')}'`);
    expect(SCHEMA_SQL).toContain(`amount_cents > ${COMPLIANCE_MAX_CENTS}) THEN\n    RAISE EXCEPTION '${decisionLimitMessage('compliance')}'`);
    expect(SCHEMA_SQL).not.toContain("NEW.role = 'manager'");
    for (const c of REFUND_CATEGORIES) expect(SCHEMA_SQL).toContain(`'${c}'`);
  });
});
