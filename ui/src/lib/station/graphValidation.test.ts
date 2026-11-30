import { describe, expect, it } from 'vitest';

import { validateNavigationGraph } from './graphValidation';

describe('user skeleton graph validation', () => {
  it('has no reference, geometry, diagonal, duplicate or reuse errors', () => {
    const report = validateNavigationGraph();
    expect(report.issues.filter((issue) => issue.severity === 'ERROR')).toEqual([]);
    expect(report.legacyEdgeReuse).toEqual([]);
  });

  it('reports the disabled 4F stair collision and unverified connectors as warnings', () => {
    const report = validateNavigationGraph();
    const disabled = report.issues.filter((issue) => issue.code === 'DISABLED_EDGE')
      .map((issue) => issue.reference);
    expect(disabled.sort()).toEqual(['4F:4F_EDIT_E_mx2x0ier_xo1yb__S1', '4F:4F_SK_E016']);
    expect(report.enabledConnectorCount).toBe(8);
  });
});
