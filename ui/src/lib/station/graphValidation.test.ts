import { describe, expect, it } from 'vitest';

import { validateNavigationGraph } from './graphValidation';

describe('user skeleton graph validation', () => {
  it('has no reference, geometry, diagonal, duplicate or reuse errors', () => {
    const report = validateNavigationGraph();
    expect(report.issues.filter((issue) => issue.severity === 'ERROR')).toEqual([]);
    expect(report.legacyEdgeReuse).toEqual([]);
  });

  it('has no disabled 4F stair edges after the approved node move', () => {
    const report = validateNavigationGraph();
    const disabled = report.issues.filter((issue) => issue.code === 'DISABLED_EDGE')
      .map((issue) => issue.reference);
    expect(disabled).toEqual([]);
    expect(report.enabledConnectorCount).toBe(11);
  });
});
