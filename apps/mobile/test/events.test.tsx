import * as application from '@expense-planner/application';
import type { Event, Tag } from '@expense-planner/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { AppContext, type AppContextValue } from '../src/app-state/AppProvider.tsx';
import { EventDetailScreen, EventEditorScreen, EventsScreen } from '../src/events/EventScreens.tsx';
import { EventSelector, TagSelector } from '../src/tags/LabelFields.tsx';
import { TagsScreen } from '../src/tags/TagsScreen.tsx';
import { renderIn } from './helpers.tsx';

// EP-039 PR B: the S29 and S30 screens and the S04 tag and event fields on Android. The use
// cases are tested in packages/application.
jest.mock('@expense-planner/application', () => ({
  ...jest.requireActual<typeof application>('@expense-planner/application'),
  eventList: jest.fn(),
  eventDetail: jest.fn(),
  openEventEditor: jest.fn(),
  saveEvent: jest.fn(),
  historyFilterOptions: jest.fn(),
  tagList: jest.fn(),
  createTag: jest.fn(),
  renameTag: jest.fn(),
}));
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
}));

const mocked = jest.mocked(application);
afterEach(() => jest.clearAllMocks());

const meta = {
  ownerId: 'p',
  createdAt: '2026-12-02T09:00:00.000Z',
  updatedAt: '2026-12-02T09:00:00.000Z',
  schemaVersion: 1,
  version: 0,
  deletedAt: null,
  deviceId: 'd',
};
const event = (changes: Partial<Event> = {}): Event =>
  ({
    ...meta,
    id: 'e1',
    name: 'Trip',
    startDate: '2026-12-01',
    endDate: '2026-12-05',
    note: null,
    budgetMinor: 10000,
    budgetCurrency: 'SAR',
    participantIds: [],
    archivedAt: null,
    ...changes,
  }) as unknown as Event;
const tag = (id: string, name: string): Tag => ({ ...meta, id, name });
const summary = (netMinor: number, refundsMinor = 0): application.EventRow['summary'] => ({
  currencies: [
    {
      currency: 'SAR',
      grossMinor: netMinor + refundsMinor,
      refundsMinor,
      netMinor,
      incomeMinor: 0,
      byCategory: [{ categoryId: 'c1', netMinor }],
    },
  ],
  budget: {
    currency: 'SAR',
    limitMinor: 10000,
    spentMinor: netMinor,
    leftMinor: 10000 - netMinor,
    utilizationBp: netMinor,
  },
  transactionCount: 2,
});

const value: AppContextValue = {
  app: {
    status: 'ready',
    deviceId: 'd',
    active: { profile: { timeZone: 'Asia/Riyadh' } as never, session: {} as never },
  },
  deps: { ids: { newId: () => 'k' } } as never,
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

function renderWith(element: React.ReactElement, language: 'en' | 'ar' = 'en') {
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

describe('EP-039: S29 events on Android', () => {
  it('shows one action while there is no event', async () => {
    mocked.eventList.mockResolvedValue({ active: [], past: [], archived: [] });
    await renderWith(<EventsScreen />);
    expect(await screen.findByTestId('events-empty')).toBeTruthy();
    expect(screen.getAllByTestId('event-add')).toHaveLength(1);
  });

  it('lists an event with its net spending and budget use', async () => {
    mocked.eventList.mockResolvedValue({
      active: [{ event: event(), timing: 'current', summary: summary(7500) }],
      past: [],
      archived: [],
    });
    await renderWith(<EventsScreen />);
    expect(await screen.findByText('Trip')).toBeTruthy();
    expect(screen.getByTestId('event-net')).toHaveTextContent(/75\.00/);
    expect(screen.getByTestId('event-percent')).toHaveTextContent('75%');
    expect(screen.getByTestId('event-left')).toHaveTextContent(/25\.00/);
  });

  it('the detail shows Gross and Refunds only with refunds, and opens S03 filtered', async () => {
    mocked.historyFilterOptions.mockResolvedValue({
      wallets: [],
      categories: { expense: [{ id: 'c1', name: 'Hotels' }], income: [] },
      people: [],
      tags: [],
      events: [],
    } as never);
    mocked.eventDetail.mockResolvedValue({
      event: event(),
      timing: 'current',
      summary: summary(6500, 1000),
      participants: [],
      byPerson: [],
      transactions: [],
    });
    await renderWith(<EventDetailScreen id="e1" />);
    expect(await screen.findByTestId('event-gross')).toHaveTextContent(/75\.00/);
    expect(screen.getByTestId('event-refunds')).toHaveTextContent(/10\.00/);
    expect(await screen.findByText('Hotels')).toBeTruthy();
    expect(screen.getByTestId('event-transactions')).toHaveTextContent(/No transactions/);
  });

  it('the form saves and opens the event', async () => {
    mocked.openEventEditor.mockResolvedValue({
      event: null,
      people: [],
      currencies: ['SAR'],
      form: {
        name: '',
        startDate: '2026-12-02',
        endDate: '',
        note: '',
        budget: '',
        budgetCurrency: 'SAR',
        participantIds: [],
      },
    });
    mocked.saveEvent.mockResolvedValue(event());
    await renderWith(<EventEditorScreen id={null} />);
    await fireEvent.changeText(await screen.findByTestId('event-name'), 'Trip');
    await fireEvent.changeText(screen.getByTestId('event-budget'), '100');
    await fireEvent.press(screen.getByTestId('event-save'));
    await waitFor(() => expect(mocked.saveEvent).toHaveBeenCalled());
    expect(mocked.saveEvent.mock.calls[0]![3]).toMatchObject({ name: 'Trip', budget: '100' });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/event', params: { id: 'e1' } });
  });

  it('Arabic labels', async () => {
    mocked.eventList.mockResolvedValue({ active: [], past: [], archived: [] });
    await renderWith(<EventsScreen />, 'ar');
    expect(await screen.findByText('المناسبات')).toBeTruthy();
  });
});

describe('EP-039: S30 tags on Android', () => {
  it('lists tags with their counts and refuses a rename onto a name in use', async () => {
    mocked.tagList.mockResolvedValue([
      { tag: tag('t1', 'Travel'), transactionCount: 3 },
      { tag: tag('t2', 'Work'), transactionCount: 0 },
    ]);
    mocked.renameTag.mockRejectedValue({ existingId: 't2' });
    await renderWith(<TagsScreen />);
    expect(await screen.findByText('Transactions: 3')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tag-rename-Travel'));
    await fireEvent.changeText(screen.getByTestId('tag-rename-name'), 'work');
    await fireEvent.press(screen.getByTestId('tag-rename-save'));
    expect(await screen.findByText('Another tag already has this name.')).toBeTruthy();
  });

  it('a tap opens S03 filtered to the tag', async () => {
    mocked.tagList.mockResolvedValue([{ tag: tag('t1', 'Travel'), transactionCount: 1 }]);
    await renderWith(<TagsScreen />);
    await fireEvent.press(await screen.findByText('Travel'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/transactions', params: { tag: 't1' } });
  });
});

describe('EP-039: S04 tag and event fields on Android', () => {
  function Tags({ onCreate }: { onCreate: (name: string) => Promise<Pick<Tag, 'id' | 'name'>> }) {
    const [ids, setIds] = useState<string[]>([]);
    const [tags, setTags] = useState([{ id: 't1', name: 'Travel' }]);
    return (
      <TagSelector
        tags={tags}
        value={ids}
        onChange={setIds}
        onCreate={async (name) => {
          const made = await onCreate(name);
          setTags((list) => [...list, made]);
          return made;
        }}
      />
    );
  }

  it('ticks a tag, adds one from the search, and shows both as removable chips', async () => {
    const onCreate = jest.fn().mockResolvedValue({ id: 't9', name: 'Gifts' });
    await renderWith(<Tags onCreate={onCreate} />);
    await fireEvent.press(screen.getByTestId('tx-tags'));
    await fireEvent.press(screen.getByTestId('tag-choice-Travel'));
    await fireEvent.changeText(screen.getByTestId('tag-search'), 'Gifts');
    await fireEvent.press(screen.getByTestId('tag-add'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Gifts'));
    expect(await screen.findByLabelText('Remove tag Gifts')).toBeTruthy();
    expect(screen.getByLabelText('Remove tag Travel')).toBeTruthy();
  });

  it('lists events on the date first and picks none by itself (D11)', async () => {
    const onChange = jest.fn();
    await renderWith(
      <EventSelector
        events={[
          event(),
          event({ id: 'e2', name: 'Later', startDate: '2027-01-10', endDate: null }),
        ]}
        date="2026-12-02"
        value=""
        onChange={onChange}
      />,
    );
    await fireEvent.press(screen.getByTestId('tx-event'));
    expect(screen.getByText('On this date')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('event-choice-Trip'));
    expect(onChange).toHaveBeenCalledWith('e1');
  });
});
