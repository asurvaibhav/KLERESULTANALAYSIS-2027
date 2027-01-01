import { useFilterStore } from '@/src/store/filterStore';

export function useReadOnly() {
  const isReadOnlyYear = useFilterStore((s) => s.isReadOnlyYear);
  const selectedYear = useFilterStore((s) => s.selectedYear);
  const availableYears = useFilterStore((s) => s.availableYears);
  const setAcademicYear = useFilterStore((s) => s.setAcademicYear);

  const currentYear = availableYears.find((y) => y.isCurrent) ?? selectedYear;

  return {
    isReadOnly: isReadOnlyYear,
    selectedYear,
    currentYear,
    returnToCurrentYear: () => setAcademicYear(currentYear.id),
  };
}
