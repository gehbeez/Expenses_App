'use client';

import { categoryOverview } from '@expense-planner/application';
import { categoryLook, type CategoryLook } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';

/** Icon and colour per category id, from S11's data (ADR-040, point 5). */
export function useCategoryLooks(): ReadonlyMap<string, CategoryLook> {
  const { active } = useServices();
  const overview = useQuery({
    queryKey: ['categories', 'overview'],
    queryFn: () => categoryOverview(active),
  });
  return useMemo(() => {
    const looks = new Map<string, CategoryLook>();
    for (const groups of Object.values(overview.data ?? {})) {
      for (const g of groups) {
        looks.set(g.category.id, categoryLook(g.category));
        for (const c of g.children) {
          looks.set(c.category.id, categoryLook({ ...c.category, parentColor: g.category.color }));
        }
      }
    }
    return looks;
  }, [overview.data]);
}
