import { describe, it, expect } from 'vitest';
import { addGTIdentifierToSyntaxTree } from '../addGTIdentifierToSyntaxTree.js';
import type { MultipliedTreeNode } from '../types.js';

describe('addGTIdentifierToSyntaxTree', () => {
  describe('Select data-* attribute filtering', () => {
    it('should filter out data-* attributes from Select props', () => {
      const tree: MultipliedTreeNode = {
        nodeType: 'element',
        type: 'Select',
        branching: 'Select',
        props: {
          children: 'fallback',
          value: 'status',
          active: 'Active content',
          inactive: 'Inactive content',
          'data-testid': 'branch-test',
        },
      } as unknown;

      const result = addGTIdentifierToSyntaxTree(tree);

      // The result should be a JsxElement with a 'd' (GTProp) field
      expect(result).toBeDefined();
      const element = result as unknown;
      expect(element.d).toBeDefined();
      expect(element.d.t).toBe('s');
      expect(element.d.b).toBeDefined();

      // Select props should include 'active' and 'inactive'
      expect(element.d.b).toHaveProperty('active');
      expect(element.d.b).toHaveProperty('inactive');

      // data-testid should NOT be in the branches
      expect(element.d.b).not.toHaveProperty('data-testid');
    });

    it('should preserve Select props when no data-* attributes are present', () => {
      const tree: MultipliedTreeNode = {
        nodeType: 'element',
        type: 'Select',
        branching: 'Select',
        props: {
          children: 'fallback',
          value: 'status',
          active: 'Active content',
          inactive: 'Inactive content',
        },
      } as unknown;

      const result = addGTIdentifierToSyntaxTree(tree);

      const element = result as unknown;
      expect(element.d).toBeDefined();
      expect(element.d.t).toBe('s');
      expect(element.d.b).toHaveProperty('active');
      expect(element.d.b).toHaveProperty('inactive');
    });
  });

  it('does not store an other prop of a Select with no children', () => {
    const tree: MultipliedTreeNode = {
      nodeType: 'element',
      type: 'Select',
      branching: 'Select',
      props: { value: 'status', other: 'Prop' },
    } as unknown;

    expect(addGTIdentifierToSyntaxTree(tree)).toEqual({ t: 'Select', i: 1 });
  });
});
