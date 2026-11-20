import { EnrollmentCreateSchema, EnrollmentEndSchema, EnrollmentUpdateSchema } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { enrollment, feePlan, group } from '@/test/catalog-fixtures';
import { STUDENT_ID } from '@/test/fixtures';
import {
  enrollmentCreateFormSchema,
  enrollmentEndFormSchema,
  enrollmentPlanFormSchema,
  enrollmentPlanValues,
  laterDate,
  newEnrollmentValues,
  toEnrollmentCreatePayload,
  toEnrollmentEndPayload,
  toEnrollmentPlanPayload,
} from './enrollment-form';

const TODAY = '2026-11-09';
const price = (id: string) => (id === feePlan().id ? '120.00' : null);
const errorPaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  (result.error?.issues ?? []).map((i) => i.path.join('.'));

describe('enrollment forms', () => {
  const schema = enrollmentCreateFormSchema({
    minStart: '2026-02-01',
    today: TODAY,
    planAmountOf: price,
  });
  const base = { ...newEnrollmentValues(TODAY, '2026-02-01'), groupId: group().id };

  it('creates with a percent discount and a billing anchor the API accepts', () => {
    const data = schema.parse({
      ...base,
      feePlanId: feePlan().id,
      discountKind: 'PERCENT',
      discountPercent: '20',
      discountAmount: '15',
      discountReason: ' hermano  inscrito ',
      useAnchor: true,
      billingAnchorDate: '2026-11-20',
    });
    const payload = toEnrollmentCreatePayload(STUDENT_ID, data);
    expect(payload).toMatchObject({
      discountPercent: 20,
      discountAmount: '0.00',
      discountReason: 'hermano inscrito',
      billingAnchorDate: '2026-11-20',
      startDate: TODAY,
    });
    expect(EnrollmentCreateSchema.safeParse(payload).success).toBe(true);
  });

  it('without plan or discount omits the optional fields', () => {
    const payload = toEnrollmentCreatePayload(STUDENT_ID, schema.parse(base));
    expect(payload).toMatchObject({ feePlanId: null, discountPercent: 0, discountAmount: '0.00' });
    expect(payload).not.toHaveProperty('discountReason');
    expect(payload).not.toHaveProperty('billingAnchorDate');
    expect(EnrollmentCreateSchema.safeParse(payload).success).toBe(true);
  });

  it('applies the B7/B10 limits', () => {
    const paths = (over: Record<string, unknown>) =>
      errorPaths(schema.safeParse({ ...base, ...over }));
    expect(paths({ groupId: '' })).toContain('groupId');
    expect(paths({ startDate: '2026-01-31' })).toEqual(['startDate']);
    expect(paths({ startDate: '2027-01-09' })).toEqual(['startDate']);
    expect(paths({ useAnchor: true, billingAnchorDate: '2026-11-01' })).toEqual([
      'billingAnchorDate',
    ]);
    expect(paths({ useAnchor: true, billingAnchorDate: '2027-11-11' })).toEqual([
      'billingAnchorDate',
    ]);
    expect(
      paths({ discountKind: 'PERCENT', discountPercent: '20', discountReason: 'beca' }),
    ).toEqual(['discountKind']);
    const withPlan = { feePlanId: feePlan().id, discountReason: 'beca' };
    expect(paths({ ...withPlan, discountKind: 'PERCENT', discountPercent: '0' })).toEqual([
      'discountPercent',
    ]);
    expect(paths({ ...withPlan, discountKind: 'AMOUNT', discountAmount: '130' })).toEqual([
      'discountAmount',
    ]);
    expect(
      paths({ ...withPlan, discountKind: 'AMOUNT', discountAmount: '30', discountReason: 'x' }),
    ).toEqual(['discountReason']);
  });

  it('plan changes send only what changed; a discount change sends both kinds and the reason', () => {
    const e = enrollment({ discountPercent: 20, discountReason: 'hermano' });
    const planSchema = enrollmentPlanFormSchema(price);
    expect(toEnrollmentPlanPayload(e, planSchema.parse(enrollmentPlanValues(e)))).toEqual({});
    const patch = toEnrollmentPlanPayload(
      e,
      planSchema.parse({
        ...enrollmentPlanValues(e),
        discountKind: 'AMOUNT',
        discountAmount: '30',
      }),
    );
    expect(patch).toEqual({ discountAmount: '30', discountPercent: 0, discountReason: 'hermano' });
    expect(EnrollmentUpdateSchema.safeParse(patch).success).toBe(true);
    const none = toEnrollmentPlanPayload(
      e,
      planSchema.parse({ ...enrollmentPlanValues(e), feePlanId: '', discountKind: 'NONE' }),
    );
    expect(none).toEqual({
      feePlanId: null,
      discountAmount: '0.00',
      discountPercent: 0,
      discountReason: null,
    });
    expect(EnrollmentUpdateSchema.safeParse(none).success).toBe(true);
  });

  it('ends between the start and today', () => {
    const end = enrollmentEndFormSchema('2026-03-15', TODAY);
    expect(errorPaths(end.safeParse({ endDate: '2026-03-14', reason: '' }))).toEqual(['endDate']);
    expect(errorPaths(end.safeParse({ endDate: '2026-11-10', reason: '' }))).toEqual(['endDate']);
    const payload = toEnrollmentEndPayload(
      end.parse({ endDate: TODAY, reason: ' cambio de grupo ' }),
    );
    expect(payload).toEqual({ endDate: TODAY, reason: 'cambio de grupo' });
    expect(EnrollmentEndSchema.safeParse(payload).success).toBe(true);
    expect(laterDate('2026-12-01', TODAY)).toBe('2026-12-01');
  });
});
