import * as application from '@expense-planner/application';
import type { Template } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { TemplateEditorScreen } from '../src/templates/TemplateEditorScreen.tsx';
import { TemplatesScreen } from '../src/templates/TemplatesScreen.tsx';
import { renderIn } from './helpers.tsx';

jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  templateList: jest.fn(),
  duplicateTemplate: jest.fn(),
  openTemplateEditor: jest.fn(),
  saveTemplate: jest.fn(),
}));
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const template: Template = {
  id: 't1',
  ownerId: 'p',
  createdAt: '2026-11-04T09:00:00.000Z',
  updatedAt: '2026-11-04T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
  title: 'Weekly groceries',
  type: 'expense',
  amountMinor: 25000,
  walletId: 'w1',
  destinationWalletId: null,
  destinationAmountMinor: null,
  categoryId: 'c1',
  priority: 'essential',
  note: null,
  excludeFromBalance: false,
  feeMinor: null,
  lastUsedAt: null,
  useCount: 0,
};

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: { profile: { timeZone: 'Asia/Riyadh' } as never, session: {} as never },
  },
  deps: { ids: { newId: () => 'key' } } as never,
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

describe('S12 templates (EP-015)', () => {
  it('lists templates; Use opens S04 above the tabs without posting', async () => {
    mocked.templateList.mockResolvedValue([
      { template, walletName: 'Cash', categoryName: 'Groceries', currency: 'SAR' },
    ]);
    await renderScreen(<TemplatesScreen />);
    expect(await screen.findByText('Weekly groceries')).toBeTruthy();
    expect(screen.getByText('Expense · Cash · Groceries')).toBeTruthy();
    expect(screen.getByText('Not used yet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tpl-use-Weekly groceries'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/entry',
      params: { action: 'template', id: 't1' },
    });
  });

  it('searches, filters by type and sorts through the use case; shows the empty state', async () => {
    mocked.templateList.mockResolvedValue([]);
    await renderScreen(<TemplatesScreen />);
    expect(await screen.findByText(/No templates yet/)).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('tpl-search'), 'rent');
    await fireEvent.press(screen.getByTestId('tpl-type-income'));
    await fireEvent.press(screen.getByTestId('tpl-sort-name'));
    await waitFor(() =>
      expect(mocked.templateList).toHaveBeenLastCalledWith(expect.anything(), {
        text: 'rent',
        sort: 'name',
        type: 'income',
      }),
    );
    expect(await screen.findByText('No templates match.')).toBeTruthy();
  });

  it('duplicates with a copy title', async () => {
    mocked.templateList.mockResolvedValue([
      { template, walletName: null, categoryName: null, currency: null },
    ]);
    mocked.duplicateTemplate.mockResolvedValue({ ...template, id: 't2' });
    await renderScreen(<TemplatesScreen />);
    await fireEvent.press(await screen.findByTestId('tpl-duplicate-Weekly groceries'));
    expect(mocked.duplicateTemplate).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      template,
      'Weekly groceries (copy)',
    );
  });
});

describe('S13 template editor (EP-015)', () => {
  const editor = (): application.TemplateEditor => ({
    template: null,
    wallets: [],
    categories: { expense: [], income: [] },
    form: { ...application.EMPTY_TEMPLATE_FORM },
  });

  it('shows a title error from the use case and saves a valid form', async () => {
    mocked.openTemplateEditor.mockResolvedValue(editor());
    mocked.saveTemplate.mockRejectedValueOnce(new application.TemplateError('title', 'bad'));
    mocked.saveTemplate.mockResolvedValueOnce(template);
    await renderScreen(<TemplateEditorScreen id={null} />);
    await fireEvent.press(await screen.findByTestId('tpl-save'));
    expect(await screen.findByText('Enter a title of 1 to 80 characters.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('tpl-title'), 'Rent');
    await fireEvent.press(screen.getByTestId('tpl-save'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mocked.saveTemplate.mock.calls[1]?.[3]).toMatchObject({
      title: 'Rent',
      type: 'expense',
    });
  });

  it('works in Arabic', async () => {
    mocked.openTemplateEditor.mockResolvedValue(editor());
    await renderScreen(<TemplateEditorScreen id={null} />, 'ar');
    expect(await screen.findByText('إضافة قالب')).toBeTruthy();
  });
});
