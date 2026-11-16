import type { Money } from '@expense-planner/contracts';
import { CATEGORY_COLORS, categoryLook, type TreeNode } from '@expense-planner/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { Button } from './Button.tsx';
import { Card } from './Card.tsx';
import {
  BudgetProgressCard,
  CategoryIcon,
  SpendingDonutChart,
  TransactionListItem,
} from './premium.tsx';
import { Screen } from './Screen.tsx';
import {
  CategorySelector,
  QuickActions,
  WalletCard,
  WalletSelector,
  type WalletChoice,
} from './selectors.tsx';

const sar = (amountMinor: number): Money => ({ amountMinor, currency: 'SAR' });

interface Sample {
  icon: string | null;
  color: string | null;
  parentColor: string | null;
}

/** Sample figures for review only, never live data; this screen is not built for users. */
export function DesignGallery() {
  const { t, language } = useLanguage();
  const ar = language === 'ar';
  const cat = (en: string, arabic: string) => (ar ? arabic : en);
  const [category, setCategory] = useState<string | null>('fuel');
  const [wallet, setWallet] = useState<string | null>('cash');
  const node = (
    id: string,
    en: string,
    arabic: string,
    icon: string,
    color: string | null,
    children: TreeNode<Sample>[] = [],
  ): TreeNode<Sample> => ({
    id,
    label: cat(en, arabic),
    terms: [en.toLowerCase(), arabic],
    children: children.map((c) => ({ ...c, data: { ...c.data!, parentColor: color } })),
    data: { icon, color, parentColor: null },
  });
  const tree = [
    node('groceries', 'Groceries', 'البقالة', 'basket', '#2E7D32', [
      node('supermarket', 'Supermarket', 'السوبرماركت', 'basket', null),
      node('bakery', 'Bakery', 'المخبز', 'basket', '#E65100'),
    ]),
    node('transport', 'Transport', 'المواصلات', 'bus', '#1565C0', [
      node('fuel', 'Fuel', 'الوقود', 'fuel', null),
    ]),
    node('bills', 'Bills', 'الفواتير', 'bolt', null),
  ];
  const lookOf = (n: TreeNode<Sample>) =>
    categoryLook({
      icon: n.data?.icon ?? null,
      color: n.data?.color ?? null,
      parentColor: n.data?.parentColor ?? null,
    });
  const wallets: WalletChoice[] = [
    { id: 'cash', name: cat('Cash', 'نقد'), type: 'cash', currency: 'SAR', balance: sar(125000) },
    { id: 'bank', name: cat('Main bank', 'البنك'), type: 'bank', currency: 'SAR' },
    { id: 'usd', name: cat('Travel', 'السفر'), type: 'cash', currency: 'USD', disabled: true },
  ];
  const noop = () => undefined;
  return (
    <Screen title={t('ds.gallery.title')} testID="design-gallery">
      <QuickActions
        actions={[
          { id: 'expense', icon: 'expense', label: t('ds.quick.expense'), onPress: noop },
          { id: 'income', icon: 'income', label: t('ds.quick.income'), onPress: noop },
          { id: 'transfer', icon: 'transfer', label: t('ds.quick.transfer'), onPress: noop },
          { id: 'template', icon: 'template', label: t('ds.quick.template'), onPress: noop },
        ]}
      />
      <View style={styles.row}>
        <WalletCard
          name={cat('Cash', 'نقد')}
          type="cash"
          currency="SAR"
          view={{ label: 'balance', amountMinor: 125000, warnNegative: false }}
        />
        <WalletCard
          name={cat('Credit card', 'بطاقة ائتمان')}
          type="credit"
          currency="SAR"
          view={{ label: 'amountOwed', amountMinor: 86000, warnNegative: false }}
        />
      </View>
      <Card title={cat('Pickers', 'المنتقيات')}>
        <WalletSelector
          label={cat('Wallet', 'المحفظة')}
          wallets={wallets}
          value={wallet}
          onChange={setWallet}
          testID="gallery-wallet"
        />
        <CategorySelector
          label={cat('Category', 'الفئة')}
          nodes={tree}
          value={category}
          onChange={setCategory}
          lookOf={lookOf}
          recentIds={['fuel', 'bakery']}
          testID="gallery-category"
        />
        <View style={styles.row}>
          <Button label={t('common.cancel')} kind="secondary" size="compact" onPress={noop} />
          <Button label={t('common.save')} size="compact" onPress={noop} />
        </View>
      </Card>
      <Card title={cat('Category colours (S11)', 'ألوان الفئات')}>
        <View style={styles.row}>
          {CATEGORY_COLORS.map((c) => (
            <CategoryIcon
              key={c.value}
              icon="basket"
              colorKey={categoryLook({ icon: 'basket', color: c.value }).key}
              label={t(c.labelKey)}
            />
          ))}
        </View>
      </Card>
      <Card>
        <TransactionListItem
          icon="fuel"
          colorKey="c5"
          title={cat('Transport › Fuel', 'المواصلات › الوقود')}
          meta={cat('Bank · Yesterday', 'البنك · أمس')}
          money={sar(-12000)}
          kind="expense"
        />
        <BudgetProgressCard
          name={cat('Groceries', 'البقالة')}
          icon="basket"
          colorKey="c3"
          spent={sar(90000)}
          limit={sar(100000)}
          remaining={sar(10000)}
          percent={90}
          state="approaching"
        />
      </Card>
      <Card>
        <SpendingDonutChart
          title={t('ds.chart.spending')}
          total={sar(312000)}
          slices={[
            { key: 'g', label: cat('Groceries', 'البقالة'), money: sar(143440), colorKey: 'c3' },
            { key: 't', label: cat('Transport', 'المواصلات'), money: sar(98560), colorKey: 'c5' },
            { key: 'b', label: cat('Bills', 'الفواتير'), money: sar(70000), colorKey: 't2' },
          ]}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
});
