import { useLocalSearchParams } from 'expo-router';
import { RuleDetailScreen } from '../src/recurring/RuleDetailScreen.tsx';

/** S20 rule detail, above the tabs. */
export default function RecurringRuleRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <RuleDetailScreen id={id ?? ''} />;
}
