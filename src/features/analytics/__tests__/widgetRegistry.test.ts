import { describe, expect, it } from 'vitest';
import {
  ALL_ANALYTICS_WIDGETS,
  DASHBOARD_WIDGETS,
  REPORTS_WIDGETS,
  RESULT_ANALYTICS_WIDGETS,
  getWidgetsForScope,
  validateWidgetRegistry,
  type WidgetManifestItem,
} from '../widgetRegistry';

describe('analytics widgetRegistry', () => {
  it('has zero measure+dimension clashes across Dashboard, Result Analytics tabs, and Reports in both Super Admin and single-course scopes', () => {
    for (const isMultiCourse of [true, false]) {
      const scoped = getWidgetsForScope(ALL_ANALYTICS_WIDGETS, isMultiCourse);
      const result = validateWidgetRegistry(scoped);
      expect(result.clashes).toEqual([]);
      expect(result.valid).toBe(true);
    }
  });

  it('FAILS when two widgets on the same page share the same measure and dimension', () => {
    const duplicateSamePage: WidgetManifestItem[] = [
      ...DASHBOARD_WIDGETS,
      {
        id: 'dup-passpct-subject',
        page: 'dashboard',
        title: 'Duplicate Subject Pass %',
        measure: 'passPct',
        dimension: 'subject',
        component: 'PeriodBarCard',
      },
    ];
    const result = validateWidgetRegistry(duplicateSamePage);
    expect(result.valid).toBe(false);
    expect(result.clashes.length).toBe(1);
    expect(result.clashes[0]).toContain('passPct, subject');
  });

  it('FAILS when two widgets on the same Result Analytics tab share the same measure and dimension', () => {
    const duplicateSameTab: WidgetManifestItem[] = [
      ...RESULT_ANALYTICS_WIDGETS,
      {
        id: 'dup-course-pass',
        page: 'results',
        tab: 'course',
        title: 'Duplicate Course Pass %',
        measure: 'passPct',
        dimension: 'course',
        component: 'PeriodBarCard',
      },
    ];
    const result = validateWidgetRegistry(duplicateSameTab);
    expect(result.valid).toBe(false);
    expect(result.clashes.length).toBe(1);
    expect(result.clashes[0]).toContain('results::course');
  });

  it('hides multi-course comparison widgets for single-course portals (BCA, MCA, BBA, MBA)', () => {
    const singleCourseDash = getWidgetsForScope(DASHBOARD_WIDGETS, false);
    expect(
      singleCourseDash.some((w) => w.id === 'courses-at-a-glance')
    ).toBe(false);

    const singleCourseResults = getWidgetsForScope(
      RESULT_ANALYTICS_WIDGETS,
      false
    );
    expect(
      singleCourseResults.some((w) => w.id === 'res-course-pass')
    ).toBe(false);
    expect(
      singleCourseResults.some((w) => w.id === 'res-top-performers')
    ).toBe(true);

    const multiCourseDash = getWidgetsForScope(DASHBOARD_WIDGETS, true);
    expect(
      multiCourseDash.some((w) => w.id === 'courses-at-a-glance')
    ).toBe(true);
  });

  it('declares every required widget on Result Analytics and Reports exactly once', () => {
    const subjectTab = RESULT_ANALYTICS_WIDGETS.filter((w) => w.tab === 'subject');
    expect(
      subjectTab.filter(
        (w) => w.measure === 'outcomeShare' && w.dimension === 'overall'
      )
    ).toHaveLength(1);

    const backlogTab = RESULT_ANALYTICS_WIDGETS.filter((w) => w.tab === 'backlog');
    expect(
      backlogTab.filter((w) => w.measure === 'backlog' && w.dimension === 'student')
    ).toHaveLength(1);

    const courseTab = RESULT_ANALYTICS_WIDGETS.filter((w) => w.tab === 'course');
    expect(
      courseTab.filter((w) => w.measure === 'passPct' && w.dimension === 'course')
    ).toHaveLength(1);

    const topPerformersTab = RESULT_ANALYTICS_WIDGETS.filter(
      (w) => w.tab === 'top-performers'
    );
    expect(
      topPerformersTab.filter(
        (w) => w.measure === 'ranking' && w.dimension === 'student'
      )
    ).toHaveLength(1);

    const trendsTab = RESULT_ANALYTICS_WIDGETS.filter((w) => w.tab === 'trends');
    expect(
      trendsTab.filter((w) => w.measure === 'passPct' && w.dimension === 'year')
    ).toHaveLength(1);

    const facultyTab = REPORTS_WIDGETS.filter((w) => w.tab === 'faculty');
    expect(
      facultyTab.filter(
        (w) => w.measure === 'entryCompletion' && w.dimension === 'faculty'
      )
    ).toHaveLength(1);
  });
});
