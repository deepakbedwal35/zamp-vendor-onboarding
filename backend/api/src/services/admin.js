// Admin service: the AI toggle, and read-only views of the two reference registers
// the matcher depends on.
import { formatMinor } from '@ap/rules';
import { insertAuditEvent } from '../repositories/audit.js';
import { listAllPos } from '../repositories/purchase_orders.js';
import { getAiEnabled, setAiEnabled } from '../repositories/settings.js';
import { listVendors } from '../repositories/vendors.js';

/**
 * @typedef {import('../types.js').Db} Db
 */

/**
 * @param {Db} db
 * @returns {Promise<{ aiEnabled: boolean }>}
 */
export async function getSettings(db) {
  return { aiEnabled: await getAiEnabled(db) };
}

/**
 * @param {Db} db
 * @param {string} actorUserId
 * @param {boolean} aiEnabled
 * @returns {Promise<{ aiEnabled: boolean }>}
 */
export async function updateAiSetting(db, actorUserId, aiEnabled) {
  await setAiEnabled(db, aiEnabled);
  await insertAuditEvent(db, actorUserId, 'toggle_ai', 'settings', 'ai_enabled', { aiEnabled });
  return { aiEnabled };
}

/**
 * The approved-vendor master, as the matcher sees it.
 * @param {Db} db
 */
export async function getVendorRegister(db) {
  const vendors = await listVendors(db);
  return vendors.map((v) => ({
    id: v.id,
    name: v.name,
    alsoKnownAs: v.alsoKnownAs ?? [],
    taxId: v.taxId,
    approved: v.approved,
    bankAccountLast4: v.bankAccountLast4,
  }));
}

/**
 * The PO register, with each PO's remaining balance worked out.
 * @param {Db} db
 */
export async function getPoRegister(db) {
  const pos = await listAllPos(db);
  return pos.map((po) => {
    const balanceMinor = Math.max(0, po.amountMinor - po.invoicedMinor);
    return {
      id: po.id,
      poNumber: po.poNumber,
      vendorId: po.vendorId,
      vendorName: po.vendorName,
      currency: po.currency,
      amountMinor: po.amountMinor,
      invoicedMinor: po.invoicedMinor,
      balanceMinor,
      amountFormatted: formatMinor(po.amountMinor, po.currency),
      invoicedFormatted: formatMinor(po.invoicedMinor, po.currency),
      balanceFormatted: formatMinor(balanceMinor, po.currency),
      status: po.status,
      issuedAt: po.issuedAt,
      allowPartial: Boolean(po.allowPartial),
    };
  });
}
