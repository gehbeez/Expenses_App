// EP-117 (ADR-054, ADR-021): assets bought with a loan or in installments. The asset, its down
// payment (`ASSET_BUY`), a payable debt for the rest with no cash, and any charges are one command;
// the price is never an expense. A price correction changes only the financed principal, with no
// cash, and keeps its history on the debt. The forms come with the screens (Batch 14, PR 14-4).
import type { Asset, LedgerCommand, Uuid } from '@expense-planner/contracts';
import { localDateOf, settledOf, uuidV5 } from '@expense-planner/domain';
import { AssetError, runAssetWrite } from './assets.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

type AssetPayload<T extends LedgerCommand['type']> = Extract<LedgerCommand, { type: T }>['payload'];

/** EP-117: the asset, its debt, down payment and charges, in one command. */
export function buyAssetFinanced(
  deps: AppDeps,
  { session }: OpenProfile,
  input: AssetPayload<'asset.acquireFinanced'>,
  idempotencyKey: Uuid,
): Promise<Asset> {
  return runAssetWrite(deps, () => session.assets.acquireFinanced(input, idempotencyKey));
}

/**
 * EP-117 (ADR-054): corrects a financed asset's full price. It carries the principal repaid as this
 * device sees it, so a payment from another device sends the correction to review (ADR-021).
 */
export async function correctFinancedAssetPrice(
  deps: AppDeps,
  open: OpenProfile,
  asset: Pick<Asset, 'id' | 'version' | 'financing'>,
  priceMinor: number,
  idempotencyKey: Uuid,
): Promise<Asset> {
  const debt = asset.financing ? await open.session.debts.get(asset.financing.debtId) : null;
  if (!debt) throw new AssetError('notFinanced', 'not a financed asset');
  const expectedRepaidMinor = settledOf(debt, await open.session.debts.settlementsOf(debt.id));
  const at = deps.clock.now();
  const tz = open.profile.timeZone;
  return runAssetWrite(deps, () =>
    open.session.assets.correctFinanced(
      {
        assetId: asset.id,
        // Derived from the action's key, so a retry sends the same command.
        correctionId: uuidV5(idempotencyKey, 'correction'),
        priceMinor,
        expectedRepaidMinor,
        occurredAt: at,
        occurredTz: tz,
        occurredLocalDate: localDateOf(at, tz),
      },
      asset.version,
      idempotencyKey,
    ),
  );
}
