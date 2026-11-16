# Claude Code Master Prompt — Expense Planner Premium Fintech UI/UX Redesign

## 1. Role and Objective

Act as a **Senior Fintech Product Designer, UI/UX Architect, and Senior Software Engineer**.

Your task is to redesign and implement the user interface of my existing **Expense Planner** application using a modern, premium financial technology design system.

The application already exists and contains implemented features, business logic, database structures, navigation, tests, and reusable components.

**This is a UI/UX modernization project, NOT a new application development project.**

The target design direction is:

**Premium Fintech — Modern Private Banking**

The application should feel elegant, sophisticated, trustworthy, professional, and easy to use, similar in quality to premium digital banking and wealth management applications.

The design must support:

- Android
- iOS
- Web
- Arabic (RTL)
- English (LTR)
- Light theme
- Dark theme
- Responsive layouts
- Accessibility

Use the reference screenshots and approved design concepts provided with this task.

Do not blindly copy the reference images. Translate their visual direction into a consistent, reusable, production-quality design system.

---

## 2. Mandatory First Step — Inspect the Existing Application

Before modifying any code:

1. Inspect the project structure and identify the actual technology stack.
2. Identify the existing design system, themes, styling conventions, and component libraries.
3. Identify all implemented screens, routes, and navigation structures.
4. Inspect existing Arabic/English localization and RTL support.
5. Identify existing reusable components and shared widgets.
6. Review the current automated tests and CI configuration.
7. Identify any ongoing development work or uncommitted changes.
8. Identify dependencies between screens and shared UI components.

Do not assume the application uses Flutter, React, or any specific framework.

Use the existing framework and architecture.

Do not introduce a new UI framework unless there is a demonstrated technical necessity and approval.

### Required deliverable

Create:

`docs/design/PREMIUM_FINTECH_UI_AUDIT.md`

Include:

- Existing UI architecture
- Current design limitations
- Screen inventory
- Reusable component inventory
- Proposed improvements
- Technical dependencies
- Implementation phases
- Risks and compatibility considerations

After completing the audit, proceed with the redesign if no blocking architectural decision is required.

---

## 3. Premium Fintech Design System

Create a centralized design system.

### 3.1 Color Palette

Use the following base palette.

| Token | Light Theme | Dark Theme |
|---|---|---|
| Primary | #0B1730 | #D4AF37 |
| Background | #FAF9F6 | #071221 |
| Surface | #FFFFFF | #101F33 |
| Elevated Surface | #F2F4F7 | #182A40 |
| Primary Text | #101828 | #F8FAFC |
| Secondary Text | #667085 | #A8B4C5 |
| Gold Accent | #D4AF37 | #E5BD60 |
| Income | #159A63 | #35C98A |
| Expense | #DC2626 | #FF6868 |
| Warning | #D97706 | #FBBF24 |
| Border | #E5E7EB | #304157 |

These are initial design tokens. Verify text and interactive-state contrast against WCAG AA requirements and adjust accessible variants where necessary.

### 3.2 Gold Usage Rules

Gold represents premium branding and important actions.

Use gold for:

- Primary action buttons
- Selected navigation elements
- Important highlights
- Selected controls
- Premium dashboard accents
- Key chart highlights

Do not use gold excessively.

Avoid heavy gradients, excessive glow, and unnecessary decorative effects.

### 3.3 Typography

Preferred font family:

**Readex Pro**

Requirements:

- Support Arabic and English.
- Use a consistent typography scale.
- Ensure Arabic text is legible.
- Use tabular numerals for financial amounts where supported.
- Maintain consistent currency formatting.
- Avoid oversized headings and unnecessarily large text.
- Support dynamic text scaling.

Suggested typography:

| Element | Size |
|---|---|
| Screen Title | 24–28 |
| Section Title | 18–20 |
| Card Title | 15–17 |
| Body | 14–16 |
| Secondary Text | 12–14 |
| Financial Hero Amount | 32–40 |
| Button Label | 14–16 |

Use responsive sizing where appropriate.

### 3.4 Layout and Spacing

Use a consistent spacing system:

4 / 8 / 12 / 16 / 24 / 32 pixels.

Recommended:

- Card radius: 16–20px
- Button radius: 12–14px
- Input radius: 12px
- Minimum interactive target: 44×44 logical pixels, or the applicable platform accessibility minimum
- Compact icon buttons with accessible touch targets
- Consistent page margins
- Subtle shadows
- Clear visual hierarchy

**Important:** The existing application uses some large controls and excessive spacing. Improve information density without sacrificing readability or accessibility.

---

## 4. Reusable UI Components

Implement or enhance reusable components using the existing framework.

Required components:

1. PremiumBalanceCard
2. FinancialSummaryCard
3. TransactionListItem
4. CategoryIcon
5. CategorySelector
6. CategoryTreeSelector
7. PremiumButton
8. PremiumTextField
9. CurrencyAmountInput
10. WalletSelector
11. BudgetProgressCard
12. SpendingDonutChart
13. FinancialTrendChart
14. FilterChip
15. SearchBar
16. EmptyState
17. LoadingSkeleton
18. ConfirmationDialog
19. PremiumBottomNavigation
20. ThemeSelector

Do not duplicate existing components unnecessarily.

Extend existing components when practical.

All components must support:

- Light and dark themes
- Arabic and English
- RTL and LTR
- Responsive sizing
- Keyboard navigation where applicable
- Screen readers
- Loading, error, empty, disabled, and selected states

---

## 5. Screen Redesign Requirements

### 5.1 Home Dashboard

Redesign the dashboard to provide a premium financial overview.

Required sections:

**Financial Overview**

- Available cash
- Income
- Expenses
- Net cash flow
- Selected reporting period
- Currency

Use a premium navy balance card with restrained gold accents.

**Spending Analytics**

- Spending by category
- Donut chart
- Category percentages
- Category amounts
- Interactive category details

**Financial Trends**

- Monthly income
- Monthly expenses
- Spending trends
- Period selection

**Recent Transactions**

- Category icon
- Category/subcategory
- Wallet
- Transaction date
- Amount
- Recurring indicator when applicable

**Quick Actions**

- Add expense
- Add income
- Transfer
- Add from template

Ensure all displayed metrics use the application's existing financial calculation logic.

Do not confuse wallet balances, net cash flow, available cash, and total holdings.

### 5.2 Transactions

Redesign the transaction list.

Include:

- Search
- Date filters
- Wallet filters
- Transaction type filters
- Category filters
- Transaction status
- Grouping by date
- Income/expense color indicators
- Transfer indicators
- Recurring transaction indicators
- Voided transaction states

Use compact, professional transaction rows.

Do not use excessively large cards for every transaction.

Preserve existing transaction behavior, including editing, voiding, and financial calculations.

### 5.3 Add/Edit Transaction

Redesign the transaction form.

Required:

- Expense / Income / Transfer selection
- Prominent amount input
- Currency selection
- Wallet selection
- Category selection
- Subcategory selection
- Date and time
- Notes
- Attachments where supported
- Transaction templates
- Recurring transaction options where supported

Category selection must support hierarchical categories.

Use a compact tree selector or expandable category picker.

Example:

Food
  - Groceries
    - Supermarket
    - Bakery
    - Produce
  - Restaurants
    - Fast Food
    - Coffee Shops

Requirements:

- Search across categories and subcategories.
- Expand/collapse tree nodes.
- Clearly indicate the selected category.
- Preserve category IDs and parent-child relationships.
- Support Arabic RTL.
- Allow quick selection of recently used categories.
- Do not alter existing transaction categorization semantics.

### 5.4 Budgets

Redesign the budget overview and creation screens.

Include:

- Total budget
- Spent amount
- Remaining amount
- Utilization percentage
- Budget status
- Category-based budgets
- Budget period
- Warning thresholds
- Rollover settings where supported

Budget progress indicators:

- Normal
- Approaching limit
- Exceeded limit

Use accessible labels alongside colors.

Keep the budget creation form compact and clearly organized.

### 5.5 Wallets

Redesign wallet management.

Support existing wallet types, including:

- Cash
- Bank accounts
- Credit cards
- Currency wallets
- Gold wallets where implemented

Show:

- Wallet name
- Wallet type
- Currency
- Balance
- Amount owed
- Status
- Relevant wallet actions

Separate cash holdings from liabilities.

Do not incorrectly combine currencies without valid conversion rates.

Do not change wallet balance calculation rules.

### 5.6 Reports and Analytics

Apply the premium design system to existing reports.

Include existing supported analytics such as:

- Income versus expenses
- Spending by category
- Monthly trends
- Budget performance
- Wallet distribution
- Recurring financial commitments

Use consistent charts, labels, tooltips, and financial formatting.

### 5.7 Settings

Redesign the settings screen with grouped sections:

General:
- Language
- Theme
- Currency
- Date and number formats

Financial Preferences:
- Start of week
- Budget warning threshold
- Relevant financial settings

Data and Privacy:
- App lock
- Cloud synchronization
- Export and backup
- Data management

Only display settings supported by the application, or clearly identify unsupported options as future work.

### 5.8 Remaining Screens

Apply the same design system to all existing modules, including where implemented:

- Assets
- Asset expenses
- Shared ownership
- Recurring transactions
- Transaction templates
- Gold wallet
- Currency wallet
- Categories and subcategories
- Reminders
- Attachments and receipt capture
- Price comparison

Do not remove or hide existing functionality during the redesign.

---

## 6. Arabic and English Support

Arabic is a first-class language.

Requirements:

- Proper RTL layout mirroring.
- Correct alignment of titles, labels, and values.
- Correct directional icons.
- Correct navigation behavior.
- Proper Arabic text wrapping.
- Consistent currency formatting.
- Correct mixed Arabic/English content.
- Correct display of negative amounts.
- Proper decimal separators and number formatting according to the existing locale settings.

Do not reverse financial digits when switching direction.

Test every redesigned screen in Arabic and English.

---

## 7. Light and Dark Theme Behavior

Implement complete theme coverage.

Supported modes:

1. Light
2. Dark
3. System

Theme selection must persist using the application's existing settings mechanism.

All screens and dialogs must follow the selected theme.

Avoid hardcoded colors inside individual screens.

Use semantic design tokens.

Ensure charts, icons, borders, overlays, and form validation states work in both themes.

---

## 8. Navigation and Responsive Design

Improve the existing navigation while preserving routes and deep links.

Mobile:

- Compact bottom navigation
- Clearly indicated active screen
- Central quick-add action where compatible with the existing navigation
- Appropriate safe-area handling

Tablet and Web:

- Responsive layout
- Sidebar navigation when appropriate
- Wider dashboards
- Multi-column cards
- Appropriate chart sizing
- No mobile-only fixed-width layouts

Do not force the mobile layout onto desktop screens.

---

## 9. Financial Integrity — Critical Requirement

This is a financial application.

The redesign must not modify:

- Database schema
- Transaction calculations
- Wallet balances
- Currency conversion logic
- Recurring transaction generation
- Budget calculation rules
- Transaction IDs
- Category IDs
- Existing synchronization behavior
- Financial reporting logic

Unless a change is strictly necessary and explicitly approved.

UI changes must remain separate from financial business logic.

Maintain existing offline-first functionality and optional cloud synchronization.

Never replace live financial values with hardcoded mock values in production screens.

---

## 10. Implementation Strategy

Implement incrementally.

### Phase 1 — Foundation

- Audit existing UI
- Establish design tokens
- Implement light/dark themes
- Implement typography
- Build shared components
- Validate Arabic/English rendering

### Phase 2 — Core Financial Screens

- Home
- Transactions
- Add/Edit Transaction
- Wallets
- Budgets

### Phase 3 — Supporting Screens

- Reports
- Settings
- Categories
- Recurring transactions
- Templates

### Phase 4 — Remaining Modules

- Assets
- Gold and currency wallets
- Attachments
- Price comparison
- Other existing screens

### Phase 5 — Quality Assurance

- Accessibility
- RTL/LTR
- Responsive layouts
- Performance
- Visual consistency
- Regression testing

Each phase should be implemented through small, reviewable changes.

Do not combine the entire redesign into one enormous pull request.

---

## 11. Testing Requirements

Before considering a phase complete:

1. Run existing unit tests.
2. Run relevant integration tests.
3. Run existing Web E2E tests.
4. Run Android Maestro flows where configured.
5. Verify responsive layouts.
6. Verify Arabic RTL.
7. Verify English LTR.
8. Verify light/dark themes.
9. Verify financial calculations remain unchanged.
10. Verify existing navigation and transaction workflows.

Add visual regression or screenshot tests where practical.

Capture representative screenshots for:

- Light English
- Light Arabic
- Dark English
- Dark Arabic

Test major screens at mobile and desktop sizes.

Report actual test results, including skipped and failed tests.

Never claim tests passed without running them.

---

## 12. Documentation

Create or update:

`docs/design/PREMIUM_FINTECH_DESIGN_SYSTEM.md`

`docs/design/PREMIUM_FINTECH_COMPONENTS.md`

`docs/design/PREMIUM_FINTECH_SCREEN_INVENTORY.md`

`docs/design/PREMIUM_FINTECH_IMPLEMENTATION_PLAN.md`

Document:

- Design tokens
- Typography
- Component specifications
- Layout rules
- Theme behavior
- RTL/LTR behavior
- Screen coverage
- Accessibility standards
- Implementation status

---

## 13. Git and Pull Request Rules

Follow the repository's existing development workflow.

- Do not overwrite uncommitted work.
- Do not modify unrelated features.
- Use small, focused commits.
- Create feature branches when required.
- Preserve existing APIs.
- Keep changes reviewable.
- Run CI before requesting a merge.
- Do not merge pull requests without explicit authorization.
- Do not start unrelated development tasks.

If an architectural or financial decision is required, stop and explain the decision needed.

Otherwise, proceed with implementation according to the approved design.

---

## 14. Definition of Done

The redesign is complete when:

- All existing screens use a consistent premium design system.
- Light and dark modes work correctly.
- Arabic and English layouts are correct.
- Mobile, tablet, and web layouts are responsive.
- Existing features remain operational.
- Financial calculations are unchanged.
- Shared UI components are reusable.
- Accessibility requirements are met.
- Relevant automated tests pass.
- Documentation is complete.
- Screenshots are available for visual review.
- No unrelated functionality is broken.

---

## 15. Final Instructions

**Important priorities, in order:**

1. Financial correctness
2. Preservation of existing functionality
3. UI consistency
4. Usability and accessibility
5. Arabic/English compatibility
6. Responsive behavior
7. Premium visual appearance
8. Maintainable implementation

Start by inspecting the existing codebase.

Produce the UI audit and implementation plan first.

Then begin Phase 1.

Do not rewrite the application from scratch.

Do not introduce unnecessary dependencies.

Do not make unapproved financial or architectural changes.

Do not merge any pull request without my approval.

After each phase, provide:

- Summary of completed work
- Files changed
- Screens updated
- Screenshots
- Tests executed and results
- Open pull requests
- Remaining tasks
- Blockers or decisions required

**Target outcome: A production-quality, premium bilingual financial management application with a cohesive design across Android, iOS, and Web.**