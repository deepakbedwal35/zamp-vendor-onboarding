import { describe, expect, it } from 'vitest';
import { checkBankDetails, checkVendorApproved, checkVendorName, findVendor } from './vendors.js';
import { VENDOR, invoice } from './fixtures.js';

/** @param {Partial<import('./types.js').Vendor>} o */
const vendor = (o = {}) => ({ ...VENDOR, ...o });

describe('checkVendorApproved', () => {
  it('passes an approved vendor', () => {
    expect(checkVendorApproved(vendor(), invoice()).result).toBe('pass');
  });

  it('rejects an unknown vendor as critical', () => {
    const c = checkVendorApproved(null, invoice());
    expect(c.severity).toBe('critical');
    expect(c.fraudSignal).toBe(true);
  });

  it('rejects a known but deactivated vendor', () => {
    expect(checkVendorApproved(vendor({ approved: false }), invoice()).severity).toBe('critical');
  });
});

describe('checkVendorName', () => {
  it('settles an exact match in code without asking the model', () => {
    const r = checkVendorName(invoice(), vendor());
    expect(r.check?.result).toBe('pass');
    expect(r.question).toBeNull();
  });

  it('settles a known alias in code', () => {
    const r = checkVendorName(invoice({ vendorName: 'M/s Northwind Supplies' }), vendor());
    expect(r.check?.result).toBe('pass');
  });

  it('asks the model only when normalisation cannot resolve the difference', () => {
    const r = checkVendorName(invoice({ vendorName: 'Northwind Industrial Supply Co' }), vendor());
    expect(r.check).toBeNull();
    expect(r.question?.nameB).toBe(VENDOR.name);
    expect(r.question?.fraudOnMismatch).toBe(true);
  });

  it('fails when no vendor name was read', () => {
    expect(checkVendorName(invoice({ vendorName: null }), vendor()).check?.result).toBe('fail');
  });
});

describe('checkBankDetails', () => {
  it('passes when the account matches the one on file', () => {
    expect(checkBankDetails(invoice(), vendor()).result).toBe('pass');
  });

  it('passes when the invoice does not restate bank details', () => {
    expect(checkBankDetails(invoice({ bankAccountLast4: null }), vendor()).result).toBe('pass');
  });

  it('treats a changed account number as critical and as a fraud signal', () => {
    const c = checkBankDetails(invoice({ bankAccountLast4: '4444' }), vendor());
    expect(c.severity).toBe('critical');
    expect(c.fraudSignal).toBe(true);
    expect(c.action).toContain('Do not pay');
  });

  it('warns when we hold no account to compare against', () => {
    expect(checkBankDetails(invoice(), vendor({ bankAccountLast4: null })).result).toBe('warn');
  });
});

describe('findVendor', () => {
  const all = [vendor(), vendor({ id: 'ven_contoso', name: 'Contoso Trading', taxId: '27AAAAA0000A1Z5', alsoKnownAs: [] })];

  it('prefers the tax id over the name', () => {
    expect(findVendor(invoice({ vendorName: 'Contoso Trading' }), all)?.id).toBe('ven_northwind');
  });

  it('falls back to the name when no tax id was read', () => {
    expect(findVendor(invoice({ vendorTaxId: null, vendorName: 'Contoso Trading' }), all)?.id).toBe('ven_contoso');
  });

  it('returns null rather than a best guess', () => {
    expect(findVendor(invoice({ vendorTaxId: null, vendorName: 'Someone Else Ltd' }), all)).toBeNull();
  });
});
