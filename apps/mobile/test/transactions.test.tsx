import * as application from '@expense-planner/application';
import type { Category, Transaction, Wallet } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Alert, type AlertButton } from 'react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { TransactionDetailScreen } from '../src/transactions/TransactionDetailScreen.tsx';
import { TransactionEditorScreen } from '../src/transactions/TransactionEditorScreen.tsx';
import { renderIn } from './helpers.tsx';

// Screens only: the use cases run against real repositories in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  openTransactionEditor: jest.fn(),
  saveTransaction: jest.fn(),
  entryDetail: jest.fn(),
  voidEntry: jest.fn(),
  deletePurchase: jest.fn(),
}));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: mockPush,
    back: mockBack,
    canGoBack: () => true,
  }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const NBSP = ' ';
/** Text without its bidi isolates and marks. */
const plain = (text: unknown) => String(text).replace(/[\u200e\u200f\u2066-\u2069]/g, '');
const meta = {
  ownerId: 'p',
  createdAt: '2026-11-04T09:00:00.000Z',
  updatedAt: '2026-11-04T09:00:00.000Z',
  schemaVersion: 2,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};
const wallet = (id: string, name: string, currency: 'SAR' | 'USD'): Wallet => ({
  ...meta,
  id,
  name,
  currency,
  type: 'cash',
  icon: null,
  sortOrder: 0,
  archivedAt: null,
});
const category = (id: string, kind: 'expense' | 'income', seedKey: string): Category =>
  ({
    ...meta,
    id,
    kind,
    name: null,
    seedKey,
    parentId: null,
    icon: null,
    color: null,
    sortOrder: 0,
    archivedAt: null,
  }) as Category;

function editor(over: Partial<application.TransactionEditor> = {}): application.TransactionEditor {
  return {
    mode: 'create',
    editing: null,
    ids: { transaction: 't1', transfer: 'tr1', fee: 'f1' },
    timeZone: 'Asia/Riyadh',
    wallets: [wallet('w1', 'Cash', 'SAR'), wallet('w2', 'Travel', 'USD')],
    categories: {
      expense: [
        {
          category: category('c1', 'expense', 'groceries'),
          name: 'Groceries',
          mainId: 'c1',
          fullName: 'Groceries',
        },
        {
          category: { ...category('c3', 'expense', 'dining'), name: 'Coffee', parentId: 'c1' },
          name: 'Coffee',
          mainId: 'c1',
          fullName: 'Groceries › Coffee',
        },
      ],
      income: [
        {
          category: category('c2', 'income', 'salary'),
          name: 'Salary',
          mainId: 'c2',
          fullName: 'Salary',
        },
      ],
    },
    feeCategoryId: 'fees',
    prefilledLocalDateTime: '2026-11-04T09:00',
    occurrence: null,
    conflictKey: null,
    template: null,
    form: {
      type: 'expense',
      amount: '',
      walletId: 'w1',
      destinationWalletId: '',
      destinationAmount: '',
      categoryId: '',
      localDateTime: '2026-11-04T09:00',
      priority: null,
      note: '',
      fee: '',
      excludeFromBalance: false,
    },
    ...over,
  };
}

let keys = 0;
const value: AppContextValue = {
  app: { status: 'ready', deviceId: 'd', active: { profile: {} as never, session: {} as never } },
  deps: { ids: { newId: () => `key-${++keys}` } } as never,
  createProfile: jest.fn(),
  createWallet: jest.fn(),
  finishOnboarding: jest.fn(),
  theme: 'system',
  setTheme: jest.fn(),
  profileChanged: jest.fn(),
  resetApp: jest.fn(),
  restoreApp: jest.fn(),
  adoptedApp: jest.fn(),
};

function renderScreen(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return renderIn(
    language,
    <QueryClientProvider client={client}>
      <AppContext value={value}>{element}</AppContext>
    </QueryClientProvider>,
  );
}

/** Phase 2D: S04 picks a category in the tree sheet; a subcategory through the sheet's search. */
async function pickCategory(id: string, search?: string) {
  await fireEvent.press(screen.getByTestId('tx-category'));
  if (search) await fireEvent.changeText(await screen.findByTestId('tree-search'), search);
  await fireEvent.press(await screen.findByTestId(`tree-${id}`));
}

/** Opens S04's "More details" (priority, person, exclude from balance). */
const moreDetails = () => fireEvent.press(screen.getByTestId('tx-more-details'));

const create = { action: 'create' } as const;

describe('S04 editor', () => {
  it.each([
    ['en', 'An entry can’t move'],
    ['ar', 'لا يمكن نقل قيد إلى محفظة بعملة أخرى'],
  ] as const)('explains a rejected currency move in %s', async (language, text) => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    mocked.saveTransaction.mockRejectedValue(
      new application.TransactionError('moveCurrency', 'a move must keep the currency'),
    );
    await renderScreen(<TransactionEditorScreen request={create} />, language);
    await fireEvent.press(await screen.findByTestId('tx-save'));
    expect(await screen.findByText(new RegExp(text.replace('’', "['’]")))).toBeTruthy();
  });

  it('picks a subcategory from the tree picker (ADR-017, Phase 2D)', async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    mocked.saveTransaction.mockResolvedValue({ type: 'transaction', id: 't1' });
    await renderScreen(<TransactionEditorScreen request={create} />);
    await fireEvent.changeText(await screen.findByLabelText('Amount'), '7');
    await pickCategory('c3', 'Coffee');
    expect(screen.getByTestId('category-path').props.children).toBe('Selected: Groceries › Coffee');
    await fireEvent.press(screen.getByTestId('tx-save'));
    await waitFor(() => expect(mocked.saveTransaction).toHaveBeenCalled());
    expect(mocked.saveTransaction.mock.calls[0]?.[3]).toMatchObject({ categoryId: 'c3' });
  });

  it('splits an expense into lines that add up, and hides template and recurring (EP-048)', async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    mocked.saveTransaction.mockResolvedValue({ type: 'transaction', id: 't1' });
    await renderScreen(<TransactionEditorScreen request={create} />);
    await fireEvent.changeText(await screen.findByLabelText('Amount'), '42');
    await pickCategory('c1');
    await fireEvent.press(screen.getByTestId('split-toggle'));
    // The chosen category becomes the first line, with the whole amount.
    expect(screen.queryByTestId('tx-category')).toBeNull();
    // Amount fields show a left-to-right mark; parsing ignores it.
    expect(plain(screen.getByTestId('split-amount-0').props.value)).toBe('42');
    await fireEvent.changeText(screen.getByTestId('split-amount-0'), '30');
    expect(plain(screen.getByTestId('split-left').props.children)).toBe(
      `Left to allocate: SAR${NBSP}12.00`,
    );
    await fireEvent.press(screen.getByTestId('split-category-1'));
    await fireEvent.changeText(await screen.findByTestId('tree-search'), 'Coffee');
    await fireEvent.press(await screen.findByTestId('tree-c3'));
    await fireEvent.press(screen.getByTestId('split-rest-1'));
    expect(plain(screen.getByTestId('split-amount-1').props.value)).toBe('12.00');
    expect(screen.getByTestId('split-left').props.children).toBe('The whole amount is allocated.');
    expect(screen.queryByTestId('tx-make-recurring')).toBeNull();
    expect(screen.getByTestId('split-no-template')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tx-save'));
    await waitFor(() => expect(mocked.saveTransaction).toHaveBeenCalled());
    expect(mocked.saveTransaction.mock.calls[0]?.[3]).toMatchObject({
      categoryId: '',
      split: [
        { categoryId: 'c1', amount: '30', note: '' },
        { categoryId: 'c3', amount: '12.00', note: '' },
      ],
    });
  });

  it('says a refused split next to Save (EP-048)', async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    mocked.saveTransaction.mockRejectedValue(
      new application.TransactionError('split', 'the lines do not add up'),
    );
    await renderScreen(<TransactionEditorScreen request={create} />, 'ar');
    await fireEvent.press(await screen.findByTestId('split-toggle'));
    await fireEvent.press(screen.getByTestId('tx-save'));
    expect(await screen.findByText(/ومجموعها يساوي المبلغ/)).toBeTruthy();
  });

  it('on the Add tab: opens S05 on top, then starts a fresh form with a new key', async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    mocked.saveTransaction.mockResolvedValue({ type: 'transaction', id: 't1' });
    await renderScreen(<TransactionEditorScreen request={create} inTab />);
    await fireEvent.changeText(await screen.findByLabelText('Amount'), '50');
    expect(screen.getByLabelText(`SAR${NBSP}50.00`)).toBeTruthy();
    await pickCategory('c1');
    await moreDetails();
    await fireEvent.press(screen.getByTestId('tx-priority-essential'));
    expect(screen.getByText('Nov 4, 2026, 9:00 AM')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tx-save'));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/transaction',
        params: { type: 'transaction', id: 't1' },
      }),
    );
    expect(mockReplace).not.toHaveBeenCalled();
    const [first] = mocked.saveTransaction.mock.calls;
    expect(first?.[3]).toMatchObject({ amount: '50', categoryId: 'c1', priority: 'essential' });
    // After the save the tab opened a fresh editor: empty amount, a new key for the next entry.
    await waitFor(() => expect(mocked.openTransactionEditor).toHaveBeenCalledTimes(2));
    expect((await screen.findByLabelText('Amount')).props.value).toBe('\u200E');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '7');
    await pickCategory('c1');
    await fireEvent.press(screen.getByTestId('tx-save'));
    await waitFor(() => expect(mocked.saveTransaction).toHaveBeenCalledTimes(2));
    expect(mocked.saveTransaction.mock.calls[1]?.[4]).not.toBe(first?.[4]);
  });

  it('on the Add tab, a link naming a type keeps typed values and changes only the type (EP-097, D8)', async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    let link: (type: 'expense' | 'income' | 'transfer') => void = () => undefined;
    function Host() {
      const [type, setType] = useState<'expense' | 'income' | 'transfer'>('income');
      link = setType;
      return <TransactionEditorScreen request={{ action: 'create', type }} inTab />;
    }
    await renderScreen(<Host />);
    expect(await screen.findByTestId('tx-type-income')).toBeChecked();
    // The type is applied to the form: the editor is opened without it, once.
    expect(mocked.openTransactionEditor.mock.calls[0]?.[2]).toEqual({ action: 'create' });
    await fireEvent.changeText(screen.getByLabelText('Amount'), '42');
    await act(() => link('expense'));
    expect(screen.getByTestId('tx-type-expense')).toBeChecked();
    expect(screen.getByLabelText(`SAR${NBSP}42.00`)).toBeTruthy();
    expect(mocked.openTransactionEditor).toHaveBeenCalledTimes(1);
  });

  it('after an edit, returns to the S05 it came from', async () => {
    mocked.openTransactionEditor.mockResolvedValue(
      editor({
        mode: 'edit',
        editing: {
          ref: { type: 'transaction', id: 't1' },
          version: 0,
          localDateTime: '2026-11-01T12:00',
          occurredAt: '2026-11-01T09:00:00.000Z',
        },
      }),
    );
    mocked.saveTransaction.mockResolvedValue({ type: 'transaction', id: 't1' });
    await renderScreen(
      <TransactionEditorScreen
        request={{ action: 'edit', ref: { type: 'transaction', id: 't1' } }}
      />,
    );
    await fireEvent.changeText(await screen.findByLabelText('Amount'), '5');
    await pickCategory('c1');
    await fireEvent.press(screen.getByTestId('tx-save'));
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("a duplicate replaces its editor with the new entry's S05", async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    mocked.saveTransaction.mockResolvedValue({ type: 'transaction', id: 't1' });
    await renderScreen(<TransactionEditorScreen request={create} />);
    await fireEvent.changeText(await screen.findByLabelText('Amount'), '5');
    await pickCategory('c1');
    await fireEvent.press(screen.getByTestId('tx-save'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledTimes(1));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('shows the exclusion hint and field problems', async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    mocked.saveTransaction.mockRejectedValue(new application.TransactionError('amount', 'x'));
    await renderScreen(<TransactionEditorScreen request={create} />);
    await fireEvent.press(await screen.findByTestId('tx-more-details'));
    await fireEvent(await screen.findByTestId('tx-exclude'), 'valueChange', true);
    expect(screen.getByTestId('tx-exclude-hint').props.children).toBe(
      'The wallet balance does not change. This entry still counts in budgets and reports.',
    );
    await fireEvent.press(screen.getByTestId('tx-save'));
    expect(
      await screen.findByText('Enter an amount above zero, with up to 2 decimal places.'),
    ).toBeTruthy();
  });

  it('asks for the received amount between currencies and shows the rate', async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor());
    await renderScreen(<TransactionEditorScreen request={create} />);
    await fireEvent.press(await screen.findByTestId('tx-type-transfer'));
    expect(screen.queryByText('Category')).toBeNull();
    expect(screen.getByText('Fee (optional)')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '37.5');
    await fireEvent.press(screen.getByTestId('tx-destination'));
    await fireEvent.press(await screen.findByTestId('wallet-choice-w2'));
    await fireEvent.changeText(screen.getByLabelText('Amount received'), '10');
    expect(screen.getByTestId('tx-rate').props.children).toBe('Rate: 1 SAR = 0.266667 USD');
  });

  it('locks the transfer type when editing an expense, in Arabic', async () => {
    mocked.openTransactionEditor.mockResolvedValue(
      editor({
        mode: 'edit',
        editing: {
          ref: { type: 'transaction', id: 't1' },
          version: 0,
          localDateTime: '2026-11-01T12:00',
          occurredAt: '2026-11-01T09:00:00.000Z',
        },
      }),
    );
    await renderScreen(
      <TransactionEditorScreen
        request={{ action: 'edit', ref: { type: 'transaction', id: 't1' } }}
      />,
      'ar',
    );
    expect(await screen.findByText('تعديل القيد')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'تحويل', disabled: true })).toBeTruthy();
  });

  it('a recent category is one tap, and More details opens when it has a value (Phase 2D)', async () => {
    mocked.openTransactionEditor.mockResolvedValue(
      editor({ recentCategoryIds: { expense: ['c3', 'c1'], income: [] } }),
    );
    mocked.saveTransaction.mockResolvedValue({ type: 'transaction', id: 't1' });
    await renderScreen(<TransactionEditorScreen request={create} />);
    await fireEvent.changeText(await screen.findByLabelText('Amount'), '4');
    expect(screen.queryByTestId('tx-priority-essential')).toBeNull();
    await fireEvent.press(screen.getByTestId('recent-category-Coffee'));
    await fireEvent.press(screen.getByTestId('tx-save'));
    await waitFor(() => expect(mocked.saveTransaction).toHaveBeenCalled());
    expect(mocked.saveTransaction.mock.calls[0]?.[3]).toMatchObject({ categoryId: 'c3' });
  });

  it('opens More details for an entry that has a priority', async () => {
    const base = editor();
    mocked.openTransactionEditor.mockResolvedValue(
      editor({ form: { ...base.form, categoryId: 'c1', priority: 'essential' } }),
    );
    await renderScreen(<TransactionEditorScreen request={create} />);
    expect(await screen.findByTestId('tx-priority-essential')).toBeTruthy();
  });

  it('sends the user to add a wallet first when there is none', async () => {
    mocked.openTransactionEditor.mockResolvedValue(editor({ wallets: [] }));
    await renderScreen(<TransactionEditorScreen request={create} />);
    expect(await screen.findByText('Add a wallet before recording entries.')).toBeTruthy();
  });
});

describe('S05 detail', () => {
  const transaction: Transaction = {
    ...meta,
    id: 't1',
    occurredAt: '2026-11-03T21:30:00.000Z',
    occurredTz: 'Asia/Riyadh',
    occurredLocalDate: '2026-11-04',
    kind: 'expense',
    walletId: 'w1',
    categoryId: 'c1',
    amountMinor: 5000,
    currency: 'SAR',
    note: 'market',
    priority: 'essential',
    affectsBalance: false,
    inReports: true,
    status: 'posted',
    transferId: null,
  };
  const detail = (
    over: Partial<application.TransactionDetail> = {},
  ): application.TransactionDetail => ({
    type: 'transaction',
    transaction,
    wallet: wallet('w1', 'Cash', 'SAR'),
    category: {
      category: category('c1', 'expense', 'groceries'),
      name: 'Groceries',
      mainId: 'c1',
      fullName: 'Groceries',
    },
    split: null,
    feeOfTransferId: null,
    refunds: null,
    incomeReturns: null,
    interestOfDebtId: null,
    financedByDebtId: null,
    chargeOfDebtId: null,
    person: null,
    personIsSelf: false,
    tags: [],
    event: null,
    forShares: [],
    forStatus: 'none',
    unallocatedMinor: 0,
    card: null,
    merchant: null,
    asset: null,
    receipt: null,
    purchase: null,
    edited: true,
    voided: false,
    createdAt: transaction.createdAt,
    updatedAt: transaction.updatedAt,
    syncState: 'localOnly',
    ...over,
  });

  it('shows the facts and deletes after a confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mocked.entryDetail.mockResolvedValue(detail());
    mocked.voidEntry.mockResolvedValue();
    await renderScreen(<TransactionDetailScreen entry={{ type: 'transaction', id: 't1' }} />);
    // Batch 2: named under the title and again in the facts.
    expect(await screen.findAllByText('Groceries')).toHaveLength(2);
    for (const text of [
      'Essential',
      'Excluded from balance',
      'market',
      'Edited',
      'Transaction date',
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    // EP-079: audit values wait behind one toggle; the transaction date stays in the facts.
    expect(screen.queryByText('Created')).toBeNull();
    expect(screen.queryByText('Stored on this device only')).toBeNull();
    await fireEvent.press(screen.getByTestId('tx-audit-toggle'));
    for (const text of ['Created', 'Updated', 'Stored on this device only']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByText('Nov 4, 2026, 12:30 AM')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
    await waitFor(() => expect(mocked.voidEntry).toHaveBeenCalledTimes(1));
    alert.mockRestore();
  });

  it('shows the receipt card and opens S18 (EP-017)', async () => {
    mocked.entryDetail.mockResolvedValue(
      detail({
        receipt: { id: 'rc1', merchantName: 'Market', itemCount: 3, state: 'needsReview' },
      }),
    );
    await renderScreen(<TransactionDetailScreen entry={{ type: 'transaction', id: 't1' }} />);
    expect(await screen.findByTestId('receipt-card')).toBeTruthy();
    expect(screen.getByText('Needs review')).toBeTruthy();
    // A receipt already there is opened, not added again.
    expect(screen.queryByTestId('receipt-add')).toBeNull();
    await fireEvent.press(screen.getByTestId('receipt-open'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/receipt', params: { id: 't1' } });
  });

  it('a payment of a purchase: its section, and Delete asks this payment or the whole purchase (EP-017)', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const other = { ...transaction, id: 't2', walletId: 'w2', amountMinor: 3000 };
    const group = {
      ...meta,
      id: 'g1',
      currency: 'SAR',
      status: 'posted' as const,
    } as unknown as application.PurchaseDetail['group'];
    mocked.entryDetail.mockResolvedValue(
      detail({
        purchase: {
          group,
          position: 1,
          payments: [
            { transaction, walletName: 'Cash', refundedMinor: 0 },
            { transaction: other, walletName: 'Bank', refundedMinor: 0 },
          ],
          liveCount: 2,
          originalMinor: 8000,
          refundedMinor: 0,
          netMinor: 8000,
          deleted: false,
          deletedOriginalMinor: 0,
          hasRefunds: false,
        },
      }),
    );
    mocked.deletePurchase.mockResolvedValue();
    await renderScreen(<TransactionDetailScreen entry={{ type: 'transaction', id: 't1' }} />);
    expect(await screen.findByText('Part of a purchase: 1 of 2')).toBeTruthy();
    expect(screen.getAllByTestId('purchase-payment')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull();
    expect(screen.getByTestId('receipt-add')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(alert.mock.calls[0]?.[1]).toBe('Delete this payment only, or the whole purchase?');
    const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
    expect(buttons.map((b) => b.text)).toEqual([
      'Cancel',
      'Delete whole purchase',
      'Delete this payment',
    ]);
    buttons.find((b) => b.text === 'Delete whole purchase')?.onPress?.();
    await waitFor(() => expect(mocked.deletePurchase).toHaveBeenCalledTimes(1));
    expect(mocked.deletePurchase.mock.calls[0]?.[2]).toBe('g1');
    expect(mocked.voidEntry).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it('lists the lines of a split (EP-048)', async () => {
    mocked.entryDetail.mockResolvedValue(
      detail({
        category: null,
        split: [
          {
            category: {
              category: category('c1', 'expense', 'groceries'),
              name: 'Groceries',
              mainId: 'c1',
              fullName: 'Groceries',
            },
            amountMinor: 3000,
            note: 'veg',
          },
          { category: null, amountMinor: 1200, note: null },
        ],
      }),
    );
    await renderScreen(<TransactionDetailScreen entry={{ type: 'transaction', id: 't1' }} />);
    expect(await screen.findByTestId('split-facts')).toBeTruthy();
    expect(screen.getAllByText('Split').length).toBeGreaterThan(0);
    expect(screen.getByText('veg')).toBeTruthy();
    expect(screen.getByText('No category')).toBeTruthy();
    // D6: a split cannot become a recurring rule.
    expect(screen.queryByText('Make recurring')).toBeNull();
  });

  it('offers no edit or delete for a voided entry or a fee, and links a fee to its transfer', async () => {
    mocked.entryDetail.mockResolvedValue(detail({ voided: true, edited: false }));
    await renderScreen(<TransactionDetailScreen entry={{ type: 'transaction', id: 't1' }} />);
    expect(await screen.findByText('Deleted')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Duplicate' })).toBeTruthy();

    mocked.entryDetail.mockResolvedValue(detail({ feeOfTransferId: 'tr1' }));
    await renderScreen(<TransactionDetailScreen entry={{ type: 'transaction', id: 'fee' }} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Open transfer' }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/transaction',
      params: { type: 'transfer', id: 'tr1' },
    });
  });
});
