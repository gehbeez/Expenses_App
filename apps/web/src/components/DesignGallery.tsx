'use client';

import type { Money } from '@expense-planner/contracts';
import {
  CATEGORY_COLORS,
  categoryIconName,
  categoryLook,
  type IconName,
  type TreeNode,
} from '@expense-planner/ui';
import { useState } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { Button } from './Button.tsx';
import { Card } from './Card.tsx';
import {
  BudgetProgressCard,
  CategoryIcon,
  CurrencyAmountInput,
  EmptyState,
  FilterChip,
  FinancialSummaryCard,
  FinancialTrendChart,
  LoadingSkeleton,
  PremiumBalanceCard,
  SearchBar,
  SpendingDonutChart,
  TransactionListItem,
} from './premium.tsx';
import { SegmentedControl } from './SegmentedControl.tsx';
import {
  CategorySelector,
  QuickActions,
  WalletCard,
  WalletSelector,
  type WalletChoice,
} from './selectors.tsx';

/** Sample category tree for the gallery: icon and S11 colour per node (ADR-040, 5). */
interface SampleCategory {
  icon: string | null;
  color: string | null;
  parentColor: string | null;
}

function sampleTree(ar: boolean): TreeNode<SampleCategory>[] {
  const node = (
    id: string,
    en: string,
    arabic: string,
    icon: string | null,
    color: string | null,
    children: TreeNode<SampleCategory>[] = [],
  ): TreeNode<SampleCategory> => ({
    id,
    label: ar ? arabic : en,
    terms: [en.toLowerCase(), arabic],
    children: children.map((c) => ({ ...c, data: { ...c.data!, parentColor: color } })),
    data: { icon, color, parentColor: null },
  });
  return [
    node('groceries', 'Groceries', 'البقالة', 'basket', '#2E7D32', [
      node('supermarket', 'Supermarket', 'السوبرماركت', 'basket', null),
      node('bakery', 'Bakery', 'المخبز', 'basket', '#E65100'),
    ]),
    node('dining', 'Dining out', 'المطاعم', 'restaurant', '#AD1457', [
      node('coffee', 'Coffee shops', 'المقاهي', '☕', null),
    ]),
    node('transport', 'Transport', 'المواصلات', 'bus', '#1565C0', [
      node('fuel', 'Fuel', 'الوقود', 'fuel', null),
      node('parking', 'Parking', 'المواقف', 'bus', null),
    ]),
    node('bills', 'Bills', 'الفواتير', 'bolt', null),
    node('health', 'Health', 'الصحة', 'heart', '#C62828'),
  ];
}

const lookOfSample = (n: TreeNode<SampleCategory>) =>
  categoryLook({
    icon: n.data?.icon ?? null,
    color: n.data?.color ?? null,
    parentColor: n.data?.parentColor ?? null,
  });

const sar = (amountMinor: number): Money => ({ amountMinor, currency: 'SAR' });

/** Sample figures for review only (never live data); this page is not built for users. */
export function DesignGallery() {
  const { t, language } = useLanguage();
  const ar = language === 'ar';
  const cat = (en: string, arabic: string) => (ar ? arabic : en);
  const [amount, setAmount] = useState('245.60');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState(true);
  const [kind, setKind] = useState('expense');
  const [category, setCategory] = useState<string | null>('fuel');
  const [wallet, setWallet] = useState<string | null>('cash');
  const tree = sampleTree(ar);
  const wallets: WalletChoice[] = [
    { id: 'cash', name: cat('Cash', 'نقد'), type: 'cash', currency: 'SAR', balance: sar(125000) },
    {
      id: 'bank',
      name: cat('Main bank', 'البنك'),
      type: 'bank',
      currency: 'SAR',
      balance: sar(1123050),
    },
    { id: 'card', name: cat('Credit card', 'بطاقة ائتمان'), type: 'credit', currency: 'SAR' },
    { id: 'usd', name: cat('Travel', 'السفر'), type: 'cash', currency: 'USD', disabled: true },
  ];
  const icons: IconName[] = [
    'basket',
    'restaurant',
    'bus',
    'bolt',
    'heart',
    'bag',
    'house',
    'briefcase',
  ].map((n) => categoryIconName(n === 'house' ? 'home' : n));
  return (
    <section className="screen" data-screen-id="design-system">
      <h1 className="screen-title">{t('ds.gallery.title')}</h1>
      <p className="meta-line">{t('ds.gallery.note')}</p>

      <PremiumBalanceCard
        label={t('ds.availableCash')}
        money={sar(1248050)}
        period={cat('November 2026', 'نوفمبر 2026')}
      >
        <FinancialSummaryCard label={t('ds.income')} money={sar(920000)} tone="income" />
        <FinancialSummaryCard label={t('ds.expenses')} money={sar(341525)} tone="expense" />
        <FinancialSummaryCard label={t('ds.netCashFlow')} money={sar(578475)} tone="neutral" />
      </PremiumBalanceCard>

      <QuickActions
        actions={[
          { id: 'expense', icon: 'expense', label: t('ds.quick.expense'), href: '#' },
          { id: 'income', icon: 'income', label: t('ds.quick.income'), href: '#' },
          { id: 'transfer', icon: 'transfer', label: t('ds.quick.transfer'), href: '#' },
          { id: 'template', icon: 'template', label: t('ds.quick.template'), href: '#' },
        ]}
      />

      <div className="gallery-grid">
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
        <WalletCard
          name={cat('Travel', 'السفر')}
          type="cash"
          currency="USD"
          archived
          view={{ label: 'balance', amountMinor: 4000, warnNegative: false }}
        />
      </div>

      <Card title={cat('Category colours (S11)', 'ألوان الفئات')}>
        <div className="gallery-row">
          {CATEGORY_COLORS.map((c) => {
            const look = categoryLook({ icon: 'basket', color: c.value });
            return (
              <CategoryIcon key={c.value} icon="basket" colorKey={look.key} label={t(c.labelKey)} />
            );
          })}
        </div>
      </Card>

      <Card title={cat('Pickers', 'المنتقيات')}>
        <div className="gallery-pickers">
          <WalletSelector
            id="gallery-wallet"
            label={cat('Wallet', 'المحفظة')}
            wallets={wallets}
            value={wallet}
            onChange={setWallet}
          />
          <CategorySelector
            id="gallery-category"
            label={cat('Category', 'الفئة')}
            nodes={tree}
            value={category}
            onChange={setCategory}
            lookOf={lookOfSample}
            recentIds={['fuel', 'coffee', 'groceries']}
          />
        </div>
        <div className="actions">
          <Button size="compact">{t('common.cancel')}</Button>
          <Button kind="primary" size="compact">
            {t('common.save')}
          </Button>
        </div>
      </Card>

      <Card>
        <SpendingDonutChart
          title={t('ds.chart.spending')}
          total={sar(341525)}
          slices={[
            { key: 'g', label: cat('Groceries', 'البقالة'), money: sar(143440), colorKey: 'c3' },
            { key: 't', label: cat('Transport', 'المواصلات'), money: sar(78550), colorKey: 'c5' },
            { key: 'b', label: cat('Bills', 'الفواتير'), money: sar(68305), colorKey: 't2' },
            { key: 'd', label: cat('Dining', 'المطاعم'), money: sar(31000), colorKey: 'c7' },
            { key: 'o', label: cat('Other', 'أخرى'), money: sar(20230), colorKey: 't7' },
          ]}
        />
      </Card>

      <Card>
        <FinancialTrendChart
          title={t('ds.chart.trend')}
          points={[
            { key: '6', label: cat('Jun', 'يونيو'), money: sar(198000) },
            { key: '7', label: cat('Jul', 'يوليو'), money: sar(254000) },
            { key: '8', label: cat('Aug', 'أغسطس'), money: sar(231000) },
            { key: '9', label: cat('Sep', 'سبتمبر'), money: sar(276000) },
            { key: '10', label: cat('Oct', 'أكتوبر'), money: sar(301000) },
            { key: '11', label: cat('Nov', 'نوفمبر'), money: sar(341525) },
          ]}
        />
      </Card>

      <Card title={cat('Latest transactions', 'آخر المعاملات')}>
        <TransactionListItem
          icon="basket"
          title={cat('Groceries › Supermarket', 'البقالة › سوبرماركت')}
          meta={cat('Weekly shop · Cash · Today, 14:30', 'تسوق أسبوعي · نقد · اليوم، 14:30')}
          money={sar(-24560)}
          kind="expense"
        />
        <TransactionListItem
          icon="bolt"
          title={cat('Bills › Electricity', 'الفواتير › الكهرباء')}
          meta={cat('Bank · Yesterday', 'البنك · أمس')}
          money={sar(-31000)}
          kind="expense"
          recurring
        />
        <TransactionListItem
          icon="transfer"
          title={t('ds.transfer')}
          meta={cat('Bank → Cash', 'البنك ← نقد')}
          money={sar(50000)}
          transfer
        />
        <TransactionListItem
          icon="briefcase"
          title={cat('Salary', 'الراتب')}
          meta={cat('Bank · 1 Nov', 'البنك · 1 نوفمبر')}
          money={sar(920000)}
          kind="income"
        />
        <TransactionListItem
          icon="basket"
          title={cat('Groceries', 'البقالة')}
          meta={cat('Cash', 'نقد')}
          money={sar(-8000)}
          kind="expense"
          voided
          status={t('tx.voided')}
        />
      </Card>

      <div className="gallery-grid">
        <BudgetProgressCard
          name={cat('Groceries', 'البقالة')}
          icon="basket"
          spent={sar(90000)}
          limit={sar(100000)}
          remaining={sar(10000)}
          percent={90}
          state="approaching"
        />
        <BudgetProgressCard
          name={cat('Transport', 'المواصلات')}
          icon="bus"
          spent={sar(32000)}
          limit={sar(50000)}
          remaining={sar(18000)}
          percent={64}
          state="onTrack"
        />
        <BudgetProgressCard
          name={cat('Bills', 'الفواتير')}
          icon="bolt"
          spent={sar(52000)}
          limit={sar(50000)}
          remaining={sar(-2000)}
          percent={104}
          state="exceeded"
        />
      </div>

      <Card title={cat('Form controls', 'عناصر النموذج')}>
        <SegmentedControl
          label={cat('Type', 'النوع')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'expense', label: cat('Expense', 'مصروف') },
            { value: 'income', label: cat('Income', 'دخل') },
            { value: 'transfer', label: cat('Transfer', 'تحويل') },
          ]}
        />
        <CurrencyAmountInput
          id="gallery-amount"
          label={t('ds.amount')}
          value={amount}
          currency="SAR"
          onChange={setAmount}
        />
        <div className="gallery-row">
          <SearchBar id="gallery-search" value={query} onChange={setQuery} />
        </div>
        <div className="gallery-row">
          <FilterChip selected={chip} onToggle={() => setChip(!chip)}>
            {cat('This month', 'هذا الشهر')}
          </FilterChip>
          <FilterChip selected={false} onToggle={() => undefined}>
            {cat('Cash', 'نقد')}
          </FilterChip>
          <FilterChip selected={false} onToggle={() => undefined} disabled>
            {cat('Archived', 'مؤرشف')}
          </FilterChip>
        </div>
        <div className="gallery-row">
          {icons.map((icon) => (
            <CategoryIcon key={icon} icon={icon} />
          ))}
        </div>
        <div className="actions">
          <Button>{t('common.cancel')}</Button>
          <Button kind="primary">{t('common.save')}</Button>
          <Button kind="primary" disabled>
            {t('common.save')}
          </Button>
        </div>
      </Card>

      <Card>
        <EmptyState
          icon="budgets"
          title={cat('No budgets yet', 'لا توجد ميزانيات بعد')}
          action={<Button kind="primary">{cat('Create a budget', 'إنشاء ميزانية')}</Button>}
        >
          {t('bud.empty')}
        </EmptyState>
      </Card>

      <Card>
        <LoadingSkeleton lines={4} />
      </Card>
    </section>
  );
}
