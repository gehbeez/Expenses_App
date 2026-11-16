'use client';

import type { Money } from '@expense-planner/contracts';
import { categoryIconName, type IconName } from '@expense-planner/ui';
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

const sar = (amountMinor: number): Money => ({ amountMinor, currency: 'SAR' });

/** Sample figures for review only (never live data); this page is not built for users. */
export function DesignGallery() {
  const { t, language } = useLanguage();
  const ar = language === 'ar';
  const [amount, setAmount] = useState('245.60');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState(true);
  const [kind, setKind] = useState('expense');
  const cat = (en: string, arabic: string) => (ar ? arabic : en);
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

      <Card>
        <SpendingDonutChart
          title={t('ds.chart.spending')}
          total={sar(341525)}
          slices={[
            { key: 'g', label: cat('Groceries', 'البقالة'), money: sar(143440) },
            { key: 't', label: cat('Transport', 'المواصلات'), money: sar(78550) },
            { key: 'b', label: cat('Bills', 'الفواتير'), money: sar(68305) },
            { key: 'd', label: cat('Dining', 'المطاعم'), money: sar(31000) },
            { key: 'o', label: cat('Other', 'أخرى'), money: sar(20230) },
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
